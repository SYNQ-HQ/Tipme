import { createHash, randomBytes } from 'node:crypto';
import {
  ACCOUNT_RESET_REFUSALS,
  type AccountResetConfirmResult,
  type AccountResetDeclineResult,
  type AccountResetPreview,
  type AccountResetRefusal,
  type OpsAccountResetCard,
} from '@tipme/contracts';
import { and, desc, eq, gt, isNotNull, isNull, sql } from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import type { PhotoStore } from '../photo-store.js';
import {
  accountResets,
  emailRecoveries,
  issueNotes,
  issues,
  paymentAccountArchive,
  paymentAccounts,
  payoutDestinations,
  phoneRecoveries,
  profiles,
  tipQuotes,
  users,
} from '../schema.js';
import { replacedBankRow } from './bank-rows.js';
import { mailOwner } from './account-mail.js';
import { supersedeBankNameReviewIn } from './bank-name-reviews.js';
import { recordAudit } from './audit.js';
import { maskEmail, normaliseEmail } from './email-address.js';
import { guarded, OperationError, type OperationErrorCode } from './errors.js';
import { newId } from './ids.js';
import { markResolved } from './issues.js';
import type { MailSealing } from './mail-queue.js';
import { erasePageContent, refuseWhileMoneyIsTheirs } from './page-erase.js';
import { removeObjects } from './page-images.js';
import {
  checkedReason,
  readStaffAccess,
  readStaffAccessOf,
  withAuditChange,
} from './staff.js';
import type { StaffAccessTrigger } from './username-handovers.js';

// Account reset (spec 2026-11-27): staff start it, the person confirms it, and the page starts again.

/** What a reset does with the page's payment setup: archive it (never used) or keep it as it is. */
export type ResetPaymentSetup = 'clear' | 'keep';

/**
 * Each current person account of the page (`payment_accounts.profile_id`), by id: true when it has
 * received money (spec §4.1, plus ruling T3-I1's unmatched provider events). Each signal is a fact recorded against the account's reference, never
 * inferred; an account without a reference (a FAILED creation) has received nothing. Each account is
 * judged on its own, so one used provider doesn't keep another's never-used account. A business's
 * accounts (`business_id`) are never the person's.
 *
 * The charge match is `starts_with(reference || ':')`, not LIKE, so `_` and `%` in a reference are
 * literal. Every direct Bachs attempt stores the scoped `<account>:<checkout>` form (re-checked for
 * plan Task 3), so no bare-id fallback is needed.
 */
export function paymentSetupUsed(
  db: Database | Tx,
  profileId: string,
): Promise<Map<string, boolean>> {
  return guarded(async () => {
    const result = await db.execute<{ id: string; used: boolean }>(sql`
      SELECT a.id,
             a.provider_account_reference IS NOT NULL AND (
               -- 1. A tip charged on it (failed and expired charges took nothing).
               EXISTS (SELECT 1 FROM payment_attempts t
                        WHERE starts_with(t.provider_reference, a.provider_account_reference || ':')
                          AND t.status NOT IN ('VERIFIED_FAILED', 'EXPIRED'))
               -- 2. A withdrawal from it, in any status: a failed one still had money to send.
               OR EXISTS (SELECT 1 FROM payouts p
                           WHERE p.account_reference = a.provider_account_reference)
               -- 3. A You collect transfer to it that left.
               OR EXISTS (SELECT 1 FROM collect_transfers c
                           WHERE c.account_reference = a.provider_account_reference
                             AND (c.sent_at IS NOT NULL OR c.status = 'paid'))
               -- 4. A fee top-up to it.
               OR EXISTS (SELECT 1 FROM provider_fee_credits f
                           WHERE f.account_reference = a.provider_account_reference)
               -- 5. A Pro month paid from it.
               OR EXISTS (SELECT 1 FROM pro_purchases u
                           WHERE u.account_reference = a.provider_account_reference)
               -- 6. A business-share transfer from it: these rows carry no account reference, so any
               --    row of the page at this provider counts.
               OR EXISTS (SELECT 1 FROM share_transfers s
                           WHERE s.profile_id = a.profile_id AND s.provider = a.provider)
               -- 7. A provider event about it that matched nothing of TipMe's (ruling T3-I1): the
               --    webhook stores only the normalised event, naming the account in its accountReference
               --    or only in a scoped providerReference. Account events move no money.
               OR EXISTS (SELECT 1 FROM unmatched_provider_events e
                           WHERE e.provider = a.provider
                             AND e.payload->>'kind' IS DISTINCT FROM 'account'
                             AND (e.payload->>'accountReference' = a.provider_account_reference
                                  OR starts_with(e.payload->>'providerReference',
                                                 a.provider_account_reference || ':')))
             ) AS used
        FROM payment_accounts a
       WHERE a.profile_id = ${profileId}
       ORDER BY a.created_at, a.id`);
    return new Map(result.rows.map((row) => [row.id, row.used === true]));
  });
}

/** 'keep' when any account is used, otherwise 'clear', including no accounts at all (plan R3). */
export function paymentSetupSummary(
  used: Map<string, boolean>,
): ResetPaymentSetup {
  for (const isUsed of used.values()) if (isUsed) return 'keep';
  return 'clear';
}

/**
 * How long after a bank-change code is spent the change counts as still under way (plan R10): a
 * bank change makes a handful of partner calls, each capped at 10 s.
 */
export const BANK_CHANGE_WINDOW_MS = 30 * 60 * 1000;

/**
 * What stops a reset (spec §5.3): deletion's money guard (their money, then money still moving), then
 * anything still under way in the person's payment setup, in the table's order. Throws the first
 * code that applies. `email` is the person's normalised address (bank-change codes are stored
 * lowercased, as it is).
 *
 * The start and the confirm run it after the profile's row lock (§5.6), which conflicts with a new
 * intent's `FOR KEY SHARE`. Rows that are final (a `gap`, `done` or `cancelled` share transfer, a
 * released hold) or another page's never block, and a negative balance (a debt) doesn't either. Nor
 * does a `bank_name` hold: the reset replaces that bank and closes its review, and the guard already
 * refuses while any money is theirs or in flight (bank-name check, ruling R8).
 */
export async function refuseWhileResetBlocked(
  tx: Tx,
  input: {
    profileId: string;
    email: string;
    now: Date;
    /** A move to You collect is itself a bank change, so the code just spent on it doesn't refuse it. */
    allowBankChange?: boolean;
    /** A move to You collect that takes their money with it (`refuseWhileMoneyIsTheirs`). */
    moneyFollows?: boolean;
  },
): Promise<void> {
  const { profileId, email, now } = input;
  await refuseWhileMoneyIsTheirs(tx, profileId, {
    moneyFollows: input.moneyFollows ?? false,
  });
  const bankChangeSince = new Date(now.getTime() - BANK_CHANGE_WINDOW_MS);
  const result = await tx.execute<{ code: OperationErrorCode | null }>(sql`
    SELECT CASE
      -- A bank-name hold never blocks: the reset replaces that bank and closes its review. (When a
      -- used account keeps the bank, the review and its hold stay as they are.)
      WHEN EXISTS (SELECT 1 FROM withdrawal_holds h
                    WHERE (h.profile_id = ${profileId} OR h.user_id = (
                            SELECT hp.user_id FROM profiles hp WHERE hp.id = ${profileId}))
                      AND h.released_at IS NULL
                      AND h.reason <> 'bank_name')
        THEN 'WITHDRAWAL_HOLD'
      -- It may exist at the partner with no reference here yet.
      WHEN EXISTS (SELECT 1 FROM payment_accounts pa
                    WHERE pa.profile_id = ${profileId} AND pa.status IN ('CREATING', 'UNKNOWN'))
        THEN 'PAYMENT_SETUP_IN_PROGRESS'
      -- A spent code buys one bank change; until a bank is saved after it, the change is under way.
      WHEN EXISTS (SELECT 1 FROM email_codes e
                    WHERE e.email = ${email} AND e.purpose = 'payout_destination'
                      AND e.consumed_at > ${bankChangeSince.toISOString()}::timestamptz
                      AND NOT EXISTS (SELECT 1 FROM payout_destinations d
                                       WHERE d.profile_id = ${profileId}
                                         AND d.created_at >= e.consumed_at))
        THEN 'BANK_CHANGE_IN_PROGRESS'
    END AS code`);
  const code = result.rows[0]?.code;
  if (code && !(input.allowBankChange && code === 'BANK_CHANGE_IN_PROGRESS'))
    throw new OperationError(code);
}

/** The note on a closed setup issue (plan R9): no new outcome word, so no new check value. */
const archivedSetupNote = (by: string) =>
  `${by}: this account was never used and is archived.`;

/**
 * Spec §4.3 steps 1–3 for every account `used` marks false, in the caller's transaction (after the
 * profile lock, with `used` read after it): each row is locked, copied to the archive and deleted, so
 * the unique key frees up and the next setup gets a new id and fresh partner keys. The page's active
 * bank at that provider is replaced, not deleted (bank-sharing checks still see its hash and name
 * digest), once no account at that provider remains, so a kept account's bank is never touched. The
 * account's open setup issue is closed by the system. Step 4 (the partner-quote cache) is the
 * caller's, after commit. Nothing references `payment_accounts.id`, and a used account is never
 * touched, unless a move to You collect takes its money too (`sweepFrom`): then it is retired the same
 * way, and asked what it holds from that time on (`next_sweep_at`).
 */
export async function archiveUnusedPaymentSetup(
  tx: Tx,
  input: {
    profileId: string;
    now: Date;
    used: Map<string, boolean>;
    /** What retires it: the reset, or the move to You collect. */
  } & ({ resetId: string } | { moveId: string; sweepFrom?: Date }),
): Promise<{ archivedAccountIds: string[]; replacedDestinationIds: string[] }> {
  const { profileId, now } = input;
  const reset = 'resetId' in input;
  const sweepFrom = reset ? undefined : input.sweepFrom;
  const archivedAccountIds: string[] = [];
  const replacedDestinationIds: string[] = [];
  for (const [accountId, used] of input.used) {
    if (used && !sweepFrom) continue;
    const note = used
      ? 'Moved to You collect: this account is retired, and what is on it goes to their new one.'
      : archivedSetupNote(reset ? 'Account reset' : 'Moved to You collect');
    const [account] = await tx
      .select()
      .from(paymentAccounts)
      .where(
        and(
          eq(paymentAccounts.id, accountId),
          eq(paymentAccounts.profileId, profileId),
        ),
      )
      .for('update');
    // `used` was read under the same profile lock, so its rows are still there.
    if (!account) throw new OperationError('INVALID_INPUT');
    await tx.insert(paymentAccountArchive).values({
      id: account.id,
      profileId,
      provider: account.provider,
      environment: account.environment,
      providerAccountReference: account.providerAccountReference,
      status: account.status,
      manualPayoutsAt: account.manualPayoutsAt,
      createdAt: account.createdAt,
      archivedAt: now,
      ...(reset ? { resetId: input.resetId } : { moveId: input.moveId }),
      ...(used && sweepFrom ? { nextSweepAt: sweepFrom } : {}),
    });
    await tx.delete(paymentAccounts).where(eq(paymentAccounts.id, account.id));
    archivedAccountIds.push(account.id);

    // A bank has no environment: one active bank per page and provider. While another account at
    // this provider remains (a kept one, or one archived later in this loop) the bank stays its
    // own (ruling T5-I1); the last account to leave the provider takes the bank with it.
    const replaced = await tx
      .update(payoutDestinations)
      .set(replacedBankRow(now))
      .where(
        and(
          eq(payoutDestinations.profileId, profileId),
          eq(payoutDestinations.provider, account.provider),
          isNull(payoutDestinations.replacedAt),
          sql`NOT EXISTS (SELECT 1 FROM payment_accounts a
                           WHERE a.profile_id = ${profileId}
                             AND a.provider = ${account.provider})`,
        ),
      )
      .returning({
        id: payoutDestinations.id,
        reference: payoutDestinations.destinationReference,
      });
    for (const row of replaced) replacedDestinationIds.push(row.id);
    // The bank an open name review was about is gone: close the review, its issue and its hold. Only
    // when it is one of the banks just replaced: another provider's bank going leaves it alone.
    if (replaced.length > 0)
      await supersedeBankNameReviewIn(tx, {
        profileId,
        now,
        replacedReferences: replaced.map((row) => row.reference),
        reason: `${reset ? 'An account reset' : 'A move to You collect'} replaced the bank this review was about.`,
      });

    const [setupIssue] = await tx
      .select({ id: issues.id })
      .from(issues)
      .where(
        and(
          eq(issues.dedupeKey, `payment_account_setup.${account.id}`),
          eq(issues.status, 'open'),
        ),
      );
    if (
      setupIssue &&
      (await markResolved(tx, {
        issueId: setupIssue.id,
        resolvedBy: 'system',
        staffUserId: null,
        reason: note,
        now,
      }))
    )
      await tx.insert(issueNotes).values({
        id: newId(),
        issueId: setupIssue.id,
        staffUserId: null,
        text: note,
        createdAt: now,
      });
  }
  return { archivedAccountIds, replacedDestinationIds };
}

/** Whether a reset archived this partner account (spec §4.3): it is never matched or bound again. */
export function isArchivedAccountReference(
  db: Database | Tx,
  input: {
    provider: string;
    environment: 'sandbox' | 'live';
    reference: string;
  },
): Promise<boolean> {
  return guarded(async () => {
    const [row] = await db
      .select({ id: paymentAccountArchive.id })
      .from(paymentAccountArchive)
      .where(
        and(
          eq(paymentAccountArchive.provider, input.provider),
          eq(paymentAccountArchive.environment, input.environment),
          eq(paymentAccountArchive.providerAccountReference, input.reference),
        ),
      )
      .limit(1);
    return row !== undefined;
  });
}

/** How long a reset link works (spec §5.2): the same as the email-verification link. */
export const ACCOUNT_RESET_TTL_MS = 24 * 60 * 60 * 1000;

const PERMISSION = 'accounts.reset';
const REPLACED_REASON = 'Replaced by a new reset link';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const sha256 = (value: string) =>
  createHash('sha256').update(value).digest('hex');

const openRecovery = (table: typeof emailRecoveries | typeof phoneRecoveries) =>
  and(isNull(table.cancelledAt), isNull(table.completedAt));

/**
 * §5.6 steps 1–2 for a page: the owner's open recovery rows (phone, then email, as `deleteAccount`
 * takes them), then the profile row, both `FOR UPDATE`. The owner is read unlocked first, to know
 * whose recoveries to lock, and again under the lock: a page that is gone or changed hands is
 * `PROFILE_NOT_FOUND`. No staff-admin lock: no staff row is touched.
 */
export async function lockResetSubject(
  tx: Tx,
  profileId: string,
): Promise<{ userId: string }> {
  const [seen] = await tx
    .select({ userId: profiles.userId })
    .from(profiles)
    .where(eq(profiles.id, profileId));
  const userId = seen?.userId;
  if (!userId) throw new OperationError('PROFILE_NOT_FOUND');
  await tx
    .select({ id: phoneRecoveries.id })
    .from(phoneRecoveries)
    .where(
      and(eq(phoneRecoveries.userId, userId), openRecovery(phoneRecoveries)),
    )
    .for('update');
  await tx
    .select({ id: emailRecoveries.id })
    .from(emailRecoveries)
    .where(
      and(eq(emailRecoveries.userId, userId), openRecovery(emailRecoveries)),
    )
    .for('update');
  const [locked] = await tx
    .select({ userId: profiles.userId })
    .from(profiles)
    .where(eq(profiles.id, profileId))
    .for('update');
  if (locked?.userId !== userId) throw new OperationError('PROFILE_NOT_FOUND');
  return { userId };
}

/**
 * Whether the page may be reset now: §5.1 step 2 in order, then the guard (§5.3). Shared by the start
 * and the confirm, which call it holding the locks of `lockResetSubject`, and by a move to You collect.
 * Throws the first code that applies; otherwise answers the normalised address a link goes to and the
 * page's handle.
 */
export async function refuseReset(
  tx: Tx,
  input: {
    profileId: string;
    userId: string;
    /** Null for a move to You collect, where `collect.move` already refuses a person's own page. */
    staffUserId: string | null;
    now: Date;
    allowBankChange?: boolean;
    moneyFollows?: boolean;
  },
): Promise<{ email: string; handle: string }> {
  const { profileId, userId } = input;
  const [page] = await tx
    .select({
      handle: profiles.handle,
      pageState: profiles.pageState,
      status: profiles.status,
      rehearsalRunId: profiles.rehearsalRunId,
      email: users.email,
      emailVerifiedAt: users.emailVerifiedAt,
      deletedAt: users.deletedAt,
    })
    .from(profiles)
    .innerJoin(users, eq(users.id, profiles.userId))
    .where(and(eq(profiles.id, profileId), eq(profiles.userId, userId)));
  if (!page || page.pageState === 'deleted' || page.deletedAt)
    throw new OperationError('PROFILE_NOT_FOUND');
  if (page.rehearsalRunId) throw new OperationError('INVALID_INPUT');
  if (page.status === 'suspended') throw new OperationError('PAGE_SUSPENDED');
  const email =
    page.email && page.emailVerifiedAt ? normaliseEmail(page.email) : null;
  if (!email) throw new OperationError('EMAIL_VERIFICATION_REQUIRED');
  if (input.staffUserId === userId)
    throw new OperationError('CANNOT_RESET_SELF');
  const [phone] = await tx
    .select({ id: phoneRecoveries.id })
    .from(phoneRecoveries)
    .where(
      and(eq(phoneRecoveries.userId, userId), openRecovery(phoneRecoveries)),
    )
    .limit(1);
  const [mailbox] = await tx
    .select({ id: emailRecoveries.id })
    .from(emailRecoveries)
    .where(
      and(eq(emailRecoveries.userId, userId), openRecovery(emailRecoveries)),
    )
    .limit(1);
  if (phone || mailbox) throw new OperationError('RECOVERY_OPEN');
  await refuseWhileResetBlocked(tx, {
    profileId,
    email,
    now: input.now,
    allowBankChange: input.allowBankChange ?? false,
    moneyFollows: input.moneyFollows ?? false,
  });
  return { email, handle: page.handle };
}

/** Neither confirmed nor cancelled: the rows `account_resets_open` allows one of per page. */
const unfinished = and(
  isNull(accountResets.confirmedAt),
  isNull(accountResets.cancelledAt),
);

/** Staff cancel one reset row the caller has locked. Audited as `account_reset.cancelled`. */
async function cancelReset(
  tx: Tx,
  input: {
    resetId: string;
    profileId: string;
    staffUserId: string;
    reason: string;
    now: Date;
  },
): Promise<void> {
  await tx
    .update(accountResets)
    .set({
      cancelledAt: input.now,
      cancelledBy: input.staffUserId,
      cancelReason: input.reason,
    })
    .where(and(eq(accountResets.id, input.resetId), unfinished));
  await recordAudit(tx, {
    staffUserId: input.staffUserId,
    action: 'account_reset.cancelled',
    permission: PERMISSION,
    subjectType: 'profile',
    subjectId: input.profileId,
    reason: withAuditChange(input.reason, { resetId: input.resetId }),
    now: input.now,
  });
}

/**
 * Staff start a reset (spec §5.1): one transaction, locks in §5.6's order. A page's unfinished reset
 * (even a lapsed one) is cancelled as replaced; the new link's token goes only into the sealed
 * confirm email, and only its sha256 is stored. Audited as `account_reset.requested`, never with the
 * token.
 */
export function startAccountReset(
  db: Database,
  input: {
    profileId: string;
    staffUserId: string;
    reason: string;
    sealing: MailSealing;
    now?: Date;
  },
): Promise<{
  resetId: string;
  expiresAt: Date;
  maskedEmail: string;
  paymentSetup: ResetPaymentSetup;
}> {
  const now = input.now ?? new Date();
  return guarded(async () => {
    const reason = checkedReason(input.reason);
    if (!UUID.test(input.profileId))
      throw new OperationError('PROFILE_NOT_FOUND');
    const { profileId, staffUserId } = input;
    return db.transaction(async (tx) => {
      const { userId } = await lockResetSubject(tx, profileId);
      const { email, handle } = await refuseReset(tx, {
        profileId,
        userId,
        staffUserId,
        now,
      });
      const replaced = await tx
        .select({ id: accountResets.id })
        .from(accountResets)
        .where(and(eq(accountResets.profileId, profileId), unfinished))
        .for('update');
      for (const old of replaced)
        await cancelReset(tx, {
          resetId: old.id,
          profileId,
          staffUserId,
          reason: REPLACED_REASON,
          now,
        });

      const paymentSetup = paymentSetupSummary(
        await paymentSetupUsed(tx, profileId),
      );
      const token = randomBytes(32).toString('base64url');
      const resetId = newId();
      const expiresAt = new Date(now.getTime() + ACCOUNT_RESET_TTL_MS);
      await tx.insert(accountResets).values({
        id: resetId,
        profileId,
        userId,
        requestedBy: staffUserId,
        reason,
        email,
        tokenSha256: sha256(token),
        createdAt: now,
        expiresAt,
      });
      await mailOwner(tx, input.sealing, {
        userId,
        type: 'account_reset_confirm',
        data: { token, handle, paymentSetup },
        dedupeKey: `account_reset_confirm.${resetId}`,
        now,
        expiresAt,
      });
      await recordAudit(tx, {
        staffUserId,
        action: 'account_reset.requested',
        permission: PERMISSION,
        subjectType: 'profile',
        subjectId: profileId,
        reason: withAuditChange(reason, {
          resetId,
          expiresAt: expiresAt.toISOString(),
          paymentSetup,
        }),
        now,
      });
      return {
        resetId,
        expiresAt,
        maskedEmail: maskEmail(email),
        paymentSetup,
      };
    });
  });
}

/**
 * Staff cancel an open reset (spec §5.8), with their reason. Locks in §5.6's order: the reset is
 * found unlocked to learn its page, then locked last. `INVALID_INPUT` unless it is open: unconfirmed,
 * uncancelled and unexpired. With `profileId` (the page the staff route names), a reset of any other
 * page gets that same answer: a reset's page never changes, so the unlocked read is enough.
 */
export function cancelAccountReset(
  db: Database,
  input: {
    resetId: string;
    profileId?: string;
    staffUserId: string;
    reason: string;
    now?: Date;
  },
): Promise<void> {
  const now = input.now ?? new Date();
  return guarded(async () => {
    const reason = checkedReason(input.reason);
    if (!UUID.test(input.resetId)) throw new OperationError('INVALID_INPUT');
    await db.transaction(async (tx) => {
      const [seen] = await tx
        .select({ profileId: accountResets.profileId })
        .from(accountResets)
        .where(eq(accountResets.id, input.resetId));
      if (
        !seen ||
        (input.profileId !== undefined && seen.profileId !== input.profileId)
      )
        throw new OperationError('INVALID_INPUT');
      await lockResetSubject(tx, seen.profileId);
      const [reset] = await tx
        .select({ id: accountResets.id })
        .from(accountResets)
        .where(
          and(
            eq(accountResets.id, input.resetId),
            unfinished,
            gt(accountResets.expiresAt, now),
          ),
        )
        .for('update');
      if (!reset) throw new OperationError('INVALID_INPUT');
      await cancelReset(tx, {
        resetId: reset.id,
        profileId: seen.profileId,
        staffUserId: input.staffUserId,
        reason,
        now,
      });
    });
  });
}

/** Why the system cancels an open reset (spec §5.8): each has its reason, in the row and the audit. */
export type AccountResetCancelTrigger =
  'staff_access' | 'email_changed' | 'account_deleted' | 'page_suspended';

const SYSTEM_CANCEL_REASONS: Record<AccountResetCancelTrigger, string> = {
  staff_access: 'Staff access changed',
  email_changed: "The account's email changed",
  account_deleted: 'The account was deleted',
  page_suspended: 'The page was paused',
};

/** Open: neither confirmed nor cancelled, and not lapsed (a lapsed link can't be used anyway). */
const openAt = (now: Date) => and(unfinished, gt(accountResets.expiresAt, now));

/**
 * Cancels one locked open reset by the system: `cancelled_by` null, audited as
 * `account_reset.cancelled` with no staff member. The update repeats the open condition, so a reset
 * confirmed meanwhile is left alone and not audited. Answers whether it cancelled.
 */
async function cancelBySystem(
  tx: Tx,
  reset: { id: string; profileId: string },
  input: { reason: string; now: Date; change: Record<string, unknown> },
): Promise<boolean> {
  const [cancelled] = await tx
    .update(accountResets)
    .set({
      cancelledAt: input.now,
      cancelledBy: null,
      cancelReason: input.reason,
    })
    .where(and(eq(accountResets.id, reset.id), unfinished))
    .returning({ id: accountResets.id });
  if (!cancelled) return false;
  await recordAudit(tx, {
    staffUserId: null,
    action: 'account_reset.cancelled',
    permission: PERMISSION,
    subjectType: 'profile',
    subjectId: reset.profileId,
    reason: withAuditChange(input.reason, {
      resetId: reset.id,
      ...input.change,
    }),
    now: input.now,
  });
  return true;
}

/**
 * Cancels the open reset(s) of a profile or user, by the system: cancelled_by null, audited
 * account_reset.cancelled with no staff member and { trigger }. skipLocked for callers not holding
 * the profile lock (R12): a row a confirm holds is skipped, and the confirm re-checks under its own
 * locks. Callers holding the profile lock (deletion, suspension) wait for the row, in §5.6's order.
 */
export async function cancelOpenResets(
  tx: Tx,
  input: {
    profileId?: string;
    userId?: string;
    reason: string;
    trigger: AccountResetCancelTrigger;
    skipLocked: boolean;
    now: Date;
  },
): Promise<number> {
  if (!input.profileId && !input.userId) return 0;
  const open = await tx
    .select({ id: accountResets.id, profileId: accountResets.profileId })
    .from(accountResets)
    .where(
      and(
        input.profileId
          ? eq(accountResets.profileId, input.profileId)
          : undefined,
        input.userId ? eq(accountResets.userId, input.userId) : undefined,
        openAt(input.now),
      ),
    )
    .for('update', input.skipLocked ? { skipLocked: true } : undefined);
  let cancelled = 0;
  for (const reset of open)
    if (
      await cancelBySystem(tx, reset, {
        reason: input.reason,
        now: input.now,
        change: { trigger: input.trigger },
      })
    )
      cancelled += 1;
  return cancelled;
}

/**
 * The automatic cancels' callers, each with its reason (spec §5.8). Email changes don't hold the
 * profile lock, so they skip a row a confirm holds (R12); deletion and suspension hold it, so they
 * wait for the row.
 */
export const cancelResetsOnEmailChange = (
  tx: Tx,
  input: { userId: string; from: string | null; to: string; now: Date },
): Promise<number> =>
  // Only a real change: the same address in another case or spacing moves nothing.
  normaliseEmail(input.from ?? '') === normaliseEmail(input.to)
    ? Promise.resolve(0)
    : cancelOpenResets(tx, {
        userId: input.userId,
        reason: SYSTEM_CANCEL_REASONS.email_changed,
        trigger: 'email_changed',
        skipLocked: true,
        now: input.now,
      });

/** Deletion, right after it locks the profile. */
export const cancelResetsOnDeletion = (
  tx: Tx,
  input: { userId: string; now: Date },
): Promise<number> =>
  cancelOpenResets(tx, {
    userId: input.userId,
    reason: SYSTEM_CANCEL_REASONS.account_deleted,
    trigger: 'account_deleted',
    skipLocked: false,
    now: input.now,
  });

/** Pausing a page, holding its profile lock. */
export const cancelResetsOnSuspension = (
  tx: Tx,
  input: { profileId: string; now: Date },
): Promise<number> =>
  cancelOpenResets(tx, {
    profileId: input.profileId,
    reason: SYSTEM_CANCEL_REASONS.page_suspended,
    trigger: 'page_suspended',
    skipLocked: false,
    now: input.now,
  });

/**
 * As endLinksOfStaffWithoutAccess: open resets whose requester no longer holds accounts.reset,
 * after a staff change, in its transaction (spec §5.6). The staff change holds the staff-admin lock
 * and must not wait on profile locks, so rows are locked with skipLocked and the update repeats the
 * open condition. A skipped row is one a confirm holds; the confirm checks the requester's access
 * under its own locks (R6), so it can't slip through.
 */
export async function endResetsOfStaffWithoutAccess(
  tx: Tx,
  input: { actorId: string; trigger: StaffAccessTrigger; now: Date },
): Promise<number> {
  const open = await tx
    .select({
      id: accountResets.id,
      profileId: accountResets.profileId,
      requestedBy: accountResets.requestedBy,
    })
    .from(accountResets)
    .where(openAt(input.now))
    .for('update', { skipLocked: true });
  if (open.length === 0) return 0;
  const access = await readStaffAccessOf(tx, [
    ...new Set(open.map((reset) => reset.requestedBy)),
  ]);
  let ended = 0;
  for (const reset of open) {
    if (access.get(reset.requestedBy)?.permissions.has(PERMISSION)) continue;
    if (
      await cancelBySystem(tx, reset, {
        reason: SYSTEM_CANCEL_REASONS.staff_access,
        now: input.now,
        change: {
          trigger: 'staff_access',
          staffChange: input.trigger,
          requestedBy: reset.requestedBy,
          triggeredBy: input.actorId,
        },
      })
    )
      ended += 1;
  }
  return ended;
}

const isRefusal = (code: string | null): code is AccountResetRefusal =>
  (ACCOUNT_RESET_REFUSALS as readonly string[]).includes(code ?? '');

/**
 * The ops Pages screen's Reset card (spec §5.8): what a reset would do with the payment setup now,
 * and the page's open (unexpired) reset, if any, with who sent it masked as the approvals list
 * shows staff.
 */
export function openAccountResetFor(
  db: Database,
  profileId: string,
  now: Date = new Date(),
): Promise<OpsAccountResetCard> {
  return guarded(async () => {
    if (!UUID.test(profileId)) throw new OperationError('PROFILE_NOT_FOUND');
    const paymentSetup = paymentSetupSummary(
      await paymentSetupUsed(db, profileId),
    );
    const [row] = await db
      .select({
        id: accountResets.id,
        email: accountResets.email,
        createdAt: accountResets.createdAt,
        expiresAt: accountResets.expiresAt,
        lastRefusal: accountResets.lastRefusal,
        requesterEmail: users.email,
      })
      .from(accountResets)
      .leftJoin(users, eq(users.id, accountResets.requestedBy))
      .where(
        and(
          eq(accountResets.profileId, profileId),
          unfinished,
          gt(accountResets.expiresAt, now),
        ),
      );
    return {
      paymentSetup,
      open: row
        ? {
            resetId: row.id,
            maskedEmail: maskEmail(row.email),
            requestedBy: row.requesterEmail
              ? maskEmail(row.requesterEmail)
              : 'A staff member',
            createdAt: row.createdAt.toISOString(),
            expiresAt: row.expiresAt.toISOString(),
            lastRefusal: isRefusal(row.lastRefusal) ? row.lastRefusal : null,
          }
        : null,
    };
  });
}

const CONFIRMED_REASON = 'Confirmed by the account owner';
const DECLINED_REASON = 'Declined by the account owner';

/** A link the person may act on: open, theirs, and still going to their address. */
interface OpenLink {
  id: string;
  profileId: string;
  userId: string;
  requestedBy: string;
  expiresAt: Date;
}

type LinkCheck =
  | { open: true; reset: OpenLink }
  | { open: false; state: 'expired' | 'cancelled' | 'invalid' };

/**
 * Spec §5.5 steps 1–3 up to the refusals: the reset is found by its token's sha256 without a lock;
 * then, with `lock`, the locks are taken in §5.6's order (the owner's recovery rows, the profile, then
 * the reset row) and the reset read again under them. `invalid` is one neutral answer for an unknown
 * token, another account's link, a used link, a page that changed hands and an address that no
 * longer matches; past `expires_at` (open means now is before it) is `expired`. The address is read
 * without a lock (plan R12): an email change racing this is ordered after it. Both sides are
 * normalised, so case and spacing in the stored address don't matter.
 */
async function checkLink(
  tx: Tx,
  input: { token: string; userId: string; now: Date; lock: boolean },
): Promise<LinkCheck> {
  const invalid = { open: false, state: 'invalid' } as const;
  if (typeof input.token !== 'string' || input.token.length === 0)
    return invalid;
  const [seen] = await tx
    .select({
      id: accountResets.id,
      profileId: accountResets.profileId,
      userId: accountResets.userId,
    })
    .from(accountResets)
    .where(eq(accountResets.tokenSha256, sha256(input.token)));
  if (!seen || seen.userId !== input.userId) return invalid;
  if (input.lock) {
    try {
      const { userId } = await lockResetSubject(tx, seen.profileId);
      if (userId !== seen.userId) return invalid;
    } catch (error) {
      if (error instanceof OperationError && error.code === 'PROFILE_NOT_FOUND')
        return invalid;
      throw error;
    }
  } else {
    const [page] = await tx
      .select({ userId: profiles.userId })
      .from(profiles)
      .where(eq(profiles.id, seen.profileId));
    if (page?.userId !== seen.userId) return invalid;
  }
  const read = tx
    .select()
    .from(accountResets)
    .where(eq(accountResets.id, seen.id));
  const [reset] = input.lock ? await read.for('update') : await read;
  if (!reset || reset.confirmedAt) return invalid;
  if (reset.cancelledAt) return { open: false, state: 'cancelled' };
  if (input.now.getTime() >= reset.expiresAt.getTime())
    return { open: false, state: 'expired' };
  const [owner] = await tx
    .select({ email: users.email })
    .from(users)
    .where(eq(users.id, reset.userId));
  const current = owner?.email ? normaliseEmail(owner.email) : null;
  if (!current || current !== normaliseEmail(reset.email)) return invalid;
  return {
    open: true,
    reset: {
      id: reset.id,
      profileId: reset.profileId,
      userId: reset.userId,
      requestedBy: reset.requestedBy,
      expiresAt: reset.expiresAt,
    },
  };
}

/**
 * Spec §5.5 step 3's refusals for an open link: the requester still holds `accounts.reset` (else
 * `FORBIDDEN`, plan R6), then everything the start checks, the whole guard included. Reads only.
 * Answers the refusal code, or the page's handle when nothing refuses.
 */
async function confirmRefusal(
  tx: Tx,
  reset: OpenLink,
  now: Date,
): Promise<{ refusal: AccountResetRefusal } | { handle: string }> {
  const access = await readStaffAccess(tx, reset.requestedBy);
  if (!access?.permissions.has(PERMISSION)) return { refusal: 'FORBIDDEN' };
  try {
    const { handle } = await refuseReset(tx, {
      profileId: reset.profileId,
      userId: reset.userId,
      staffUserId: reset.requestedBy,
      now,
    });
    return { handle };
  } catch (error) {
    if (error instanceof OperationError && isRefusal(error.code))
      return { refusal: error.code };
    throw error;
  }
}

/**
 * What the person's link shows (spec §5.4): its state and, while open, the page's handle, when it
 * lapses, what happens to the payment setup and why a confirm would be refused now. A read-only
 * transaction: it never writes `last_refusal` or anything else.
 */
export function previewAccountReset(
  db: Database,
  input: { token: string; userId: string; now?: Date },
): Promise<AccountResetPreview> {
  const now = input.now ?? new Date();
  return guarded(() =>
    db.transaction(
      async (tx) => {
        const link = await checkLink(tx, { ...input, now, lock: false });
        if (!link.open) return { state: link.state };
        const { reset } = link;
        const [page] = await tx
          .select({ handle: profiles.handle })
          .from(profiles)
          .where(eq(profiles.id, reset.profileId));
        const checked = await confirmRefusal(tx, reset, now);
        const paymentSetup = paymentSetupSummary(
          await paymentSetupUsed(tx, reset.profileId),
        );
        return {
          state: 'open',
          handle: page?.handle ?? '',
          expiresAt: reset.expiresAt.toISOString(),
          paymentSetup,
          ...('refusal' in checked ? { refusal: checked.refusal } : {}),
        };
      },
      { accessMode: 'read only' },
    ),
  );
}

/**
 * The person confirms (spec §5.5), in one transaction with the locks in §5.6's order. A refusal
 * records `last_refusal` for staff, commits only that and leaves the link open (plan R5: answered,
 * never thrown). Otherwise: whether each payment account was used is decided now, under the locks;
 * the page content goes by the erase deletion uses, and the reset clears its own fields too (§3.2);
 * never-used accounts are archived, with the collection mode and You collect columns per plan R7;
 * the link is used up, the page's open quotes expire (R8), the done email is queued and the
 * completion audited under the staff member who started it. After the commit the page's photos
 * leave the store (R14). The partner-quote cache is the caller's to clear after the commit when
 * `archived` (spec §4.3 step 4): this package doesn't hold it.
 */
export function confirmAccountReset(
  db: Database,
  input: {
    token: string;
    userId: string;
    sealing: MailSealing;
    photos?: PhotoStore;
    now?: Date;
  },
): Promise<
  AccountResetConfirmResult & {
    photoKeys: string[];
    archived: boolean;
    paymentSetup?: ResetPaymentSetup;
    /** The page reset, when done: the caller clears its partner-quote cache by it. */
    profileId?: string;
  }
> {
  const now = input.now ?? new Date();
  return guarded(async () => {
    const result = await db.transaction(async (tx) => {
      const link = await checkLink(tx, { ...input, now, lock: true });
      if (!link.open)
        return { state: link.state, photoKeys: [], archived: false };
      const { reset } = link;
      const checked = await confirmRefusal(tx, reset, now);
      if ('refusal' in checked) {
        await tx
          .update(accountResets)
          .set({ lastRefusal: checked.refusal })
          .where(and(eq(accountResets.id, reset.id), unfinished));
        return {
          state: 'refused' as const,
          refusal: checked.refusal,
          photoKeys: [],
          archived: false,
        };
      }
      const { handle } = checked;
      const { profileId } = reset;

      const used = await paymentSetupUsed(tx, profileId);
      const paymentSetup = paymentSetupSummary(used);
      const photoKeys = await erasePageContent(tx, { profileId, now });
      // The reset's own fields (§3.2): the name is NOT NULL, so the handle holds its place.
      await tx
        .update(profiles)
        .set({
          displayName: handle,
          tipPresetsMinor: null,
          minTipMinor: null,
          tipStartMinor: null,
          bioPublic: true,
          socialsPublic: true,
          phonePublic: false,
          emailPublic: false,
          qrStyle: 'purple',
          qrCodeColour: null,
          qrCardColour: null,
          qrShowHandle: true,
          pageState: 'not_live',
        })
        .where(eq(profiles.id, profileId));

      const { archivedAccountIds, replacedDestinationIds } = [
        ...used.values(),
      ].some((isUsed) => !isUsed)
        ? await archiveUnusedPaymentSetup(tx, {
            profileId,
            resetId: reset.id,
            now,
            used,
          })
        : { archivedAccountIds: [], replacedDestinationIds: [] };
      // R7: an archived account's partner doesn't hold the name; a verified one is checked again
      // before anything more is transferred. Nobody leaves collect; otherwise, with no account
      // kept, the mode is decided again as for a new sign-up.
      const at = now.toISOString();
      await tx
        .update(profiles)
        .set({
          ...(archivedAccountIds.length > 0
            ? {
                collectPartnerNameDigest: null,
                collectNameRecheckAt: sql`CASE WHEN ${profiles.collectVerifiedAt} IS NULL
                  THEN ${profiles.collectNameRecheckAt} ELSE ${at}::timestamptz END`,
              }
            : {}),
          collectionMode:
            paymentSetup === 'clear'
              ? sql`CASE WHEN ${profiles.collectionMode} = 'collect' THEN 'collect' END`
              : sql`${profiles.collectionMode}`,
        })
        .where(eq(profiles.id, profileId));

      await tx
        .update(accountResets)
        .set({ confirmedAt: now })
        .where(and(eq(accountResets.id, reset.id), unfinished));
      // R8: a quote taken before the reset can't start a payment after it.
      await tx
        .update(tipQuotes)
        .set({ expiresAt: now })
        .where(
          and(eq(tipQuotes.profileId, profileId), gt(tipQuotes.expiresAt, now)),
        );
      await mailOwner(tx, input.sealing, {
        userId: reset.userId,
        type: 'account_reset_done',
        data: { handle },
        dedupeKey: `account_reset_done.${reset.id}`,
        now,
      });
      await recordAudit(tx, {
        staffUserId: reset.requestedBy,
        action: 'account_reset.completed',
        permission: PERMISSION,
        subjectType: 'profile',
        subjectId: profileId,
        reason: withAuditChange(CONFIRMED_REASON, {
          resetId: reset.id,
          paymentSetup,
          archivedAccountIds,
          replacedDestinationIds,
        }),
        now,
      });
      return {
        state: 'done' as const,
        handle,
        photoKeys,
        archived: archivedAccountIds.length > 0,
        paymentSetup,
        profileId,
      };
    });
    // After the commit, as deletion does: the page's photos must not outlive it in the bucket.
    await removeObjects(input.photos, result.photoKeys);
    return result;
  });
}

/**
 * The person declines (spec §5.4): the open link is cancelled by nobody on staff, reason "Declined by
 * the account owner", and audited as `account_reset.declined` with no staff member. Same checks and
 * locks as the confirm, without the refusals: declining is always allowed.
 */
export function declineAccountReset(
  db: Database,
  input: { token: string; userId: string; now?: Date },
): Promise<AccountResetDeclineResult> {
  const now = input.now ?? new Date();
  return guarded(() =>
    db.transaction(async (tx) => {
      const link = await checkLink(tx, { ...input, now, lock: true });
      if (!link.open) return { state: link.state };
      const { reset } = link;
      await tx
        .update(accountResets)
        .set({
          cancelledAt: now,
          cancelledBy: null,
          cancelReason: DECLINED_REASON,
        })
        .where(and(eq(accountResets.id, reset.id), unfinished));
      await recordAudit(tx, {
        staffUserId: null,
        action: 'account_reset.declined',
        permission: PERMISSION,
        subjectType: 'profile',
        subjectId: reset.profileId,
        reason: withAuditChange(DECLINED_REASON, { resetId: reset.id }),
        now,
      });
      return { state: 'declined' };
    }),
  );
}

// ---------------------------------------------------------------------------------------------
// After a reset (spec §3.3, plan R4): the page's latest confirmed reset, until the page first goes
// live again, offers one free username change. Callers hold the profile lock before the reset row,
// the order the confirm takes them in.

/** The page's latest confirmed reset: the only one "after a reset" is about. */
const latestConfirmedReset = (db: Database | Tx, profileId: string) =>
  db
    .select({
      id: accountResets.id,
      freeRenameUsedAt: accountResets.freeRenameUsedAt,
      liveAgainAt: accountResets.liveAgainAt,
    })
    .from(accountResets)
    .where(
      and(
        eq(accountResets.profileId, profileId),
        isNotNull(accountResets.confirmedAt),
      ),
    )
    .orderBy(desc(accountResets.confirmedAt), desc(accountResets.id))
    .limit(1);

/** While the page hasn't gone live since its latest reset: whether the free change is still unused. */
export async function myAfterReset(
  db: Database | Tx,
  profileId: string,
): Promise<{ freeRename: boolean } | null> {
  const [reset] = await latestConfirmedReset(db, profileId);
  if (!reset || reset.liveAgainAt) return null;
  return { freeRename: reset.freeRenameUsedAt === null };
}

/**
 * For `renameHandle`, under its profile lock: locks the latest confirmed reset and answers its id
 * while its free change is on offer (unused, and the page not live since), else null.
 */
export async function lockFreeRenameAfterReset(
  tx: Tx,
  profileId: string,
): Promise<string | null> {
  const [reset] = await latestConfirmedReset(tx, profileId).for('update');
  return reset && !reset.freeRenameUsedAt && !reset.liveAgainAt
    ? reset.id
    : null;
}

/** Marks a locked reset's free change used; audited as `username.free_change_used`. */
export async function useFreeRenameAfterReset(
  tx: Tx,
  input: {
    resetId: string;
    profileId: string;
    userId: string;
    from: string;
    to: string;
    now: Date;
  },
): Promise<void> {
  const { resetId, now } = input;
  await tx
    .update(accountResets)
    .set({ freeRenameUsedAt: now })
    .where(eq(accountResets.id, resetId));
  await recordAudit(tx, {
    staffUserId: input.userId,
    action: 'username.free_change_used',
    subjectType: 'profile',
    subjectId: input.profileId,
    reason: withAuditChange('The free change after a reset', {
      resetId,
      from: input.from,
      to: input.to,
    }),
    now,
  });
}

/**
 * For `setPageState('live')`, after the profile is written: the first time the page goes live
 * after its latest reset ends "after a reset". Later times keep the first.
 */
export async function markLiveAgainAfterReset(
  tx: Tx,
  profileId: string,
  now: Date,
): Promise<void> {
  const [reset] = await latestConfirmedReset(tx, profileId).for('update');
  if (!reset || reset.liveAgainAt) return;
  await tx
    .update(accountResets)
    .set({ liveAgainAt: now })
    .where(eq(accountResets.id, reset.id));
}
