import { and, eq, isNull, sql } from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import {
  issueNotes,
  issues,
  paymentAccountArchive,
  paymentAccounts,
  payoutDestinations,
} from '../schema.js';
import { guarded, OperationError, type OperationErrorCode } from './errors.js';
import { newId } from './ids.js';
import { markResolved } from './issues.js';
import { refuseWhileMoneyIsTheirs } from './page-erase.js';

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
 * What stops a reset (spec §5.3): deletion's money guard, then anything still moving through the
 * person's payment setup, in the table's order. Throws the first code that applies. `email` is the
 * person's normalised address (bank-change codes are stored lowercased, as it is).
 *
 * The start and the confirm run it after the profile's row lock (§5.6), which conflicts with a new
 * intent's `FOR KEY SHARE`. Rows that are final (a `gap`, `done` or `cancelled` share transfer, a
 * released hold) or another page's never block, and a negative balance (a debt) doesn't either.
 */
export async function refuseWhileResetBlocked(
  tx: Tx,
  input: { profileId: string; email: string; now: Date },
): Promise<void> {
  const { profileId, email, now } = input;
  await refuseWhileMoneyIsTheirs(tx, profileId);
  const bankChangeSince = new Date(now.getTime() - BANK_CHANGE_WINDOW_MS);
  const result = await tx.execute<{ code: OperationErrorCode | null }>(sql`
    SELECT CASE
      WHEN EXISTS (SELECT 1 FROM payment_attempts a JOIN payment_intents i ON i.id = a.intent_id
                    WHERE i.profile_id = ${profileId}
                      AND a.status IN ('CREATED', 'STARTING', 'INITIATED', 'PENDING', 'UNKNOWN'))
        THEN 'PAYMENT_IN_PROGRESS'
      WHEN EXISTS (SELECT 1 FROM payouts p
                    WHERE p.profile_id = ${profileId} AND p.status IN ('REQUESTED', 'PROCESSING'))
        THEN 'PAYOUT_IN_PROGRESS'
      -- gap, done and cancelled are final; review may still hold money on the account.
      WHEN EXISTS (SELECT 1 FROM share_transfers s
                    WHERE s.profile_id = ${profileId}
                      AND s.status IN ('waiting', 'out_sent', 'out_paid', 'in_sent', 'review'))
        THEN 'SHARE_IN_PROGRESS'
      WHEN EXISTS (SELECT 1 FROM pro_purchases u
                    WHERE u.profile_id = ${profileId}
                      AND u.status IN ('PENDING', 'COLLECTING', 'UNKNOWN', 'REVIEW'))
        THEN 'PRO_PAYMENT_IN_PROGRESS'
      WHEN EXISTS (SELECT 1 FROM collect_transfers c
                    WHERE c.profile_id = ${profileId} AND c.status IN ('sent', 'unknown', 'review'))
        THEN 'HAS_BALANCE'
      WHEN EXISTS (SELECT 1 FROM tip_refunds r JOIN tips t ON t.id = r.tip_id
                    WHERE t.profile_id = ${profileId}
                      AND r.status IN ('REQUESTED', 'PROCESSING', 'UNKNOWN'))
        THEN 'HAS_BALANCE'
      WHEN EXISTS (SELECT 1 FROM withdrawal_holds h
                    WHERE h.profile_id = ${profileId} AND h.released_at IS NULL)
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
  if (code) throw new OperationError(code);
}

/** The note on a closed setup issue (plan R9): no new outcome word, so no new check value. */
const ARCHIVED_SETUP_NOTE =
  'Account reset: this account was never used and is archived.';

/**
 * Spec §4.3 steps 1–3 for every account `used` marks false, in the caller's transaction (after the
 * profile lock, with `used` read after it): each row is locked, copied to the archive and deleted, so
 * the unique key frees up and the next setup gets a new id and fresh partner keys. The page's active
 * bank at that provider is replaced, not deleted (bank-sharing checks still see its hash and name
 * digest), once no account at that provider remains, so a kept account's bank is never touched. The
 * account's open setup issue is closed by the system. Step 4 (the partner-quote cache) is the
 * caller's, after commit. Nothing references `payment_accounts.id`, and a used account is never
 * touched.
 */
export async function archiveUnusedPaymentSetup(
  tx: Tx,
  input: {
    profileId: string;
    resetId: string;
    now: Date;
    used: Map<string, boolean>;
  },
): Promise<{ archivedAccountIds: string[]; replacedDestinationIds: string[] }> {
  const { profileId, resetId, now } = input;
  const archivedAccountIds: string[] = [];
  const replacedDestinationIds: string[] = [];
  for (const [accountId, used] of input.used) {
    if (used) continue;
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
      resetId,
    });
    await tx.delete(paymentAccounts).where(eq(paymentAccounts.id, account.id));
    archivedAccountIds.push(account.id);

    // A bank has no environment: one active bank per page and provider. While another account at
    // this provider remains (a kept one, or one archived later in this loop) the bank stays its
    // own (ruling T5-I1); the last account to leave the provider takes the bank with it.
    const replaced = await tx
      .update(payoutDestinations)
      .set({ replacedAt: now })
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
      .returning({ id: payoutDestinations.id });
    for (const row of replaced) replacedDestinationIds.push(row.id);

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
        reason: ARCHIVED_SETUP_NOTE,
        now,
      }))
    )
      await tx.insert(issueNotes).values({
        id: newId(),
        issueId: setupIssue.id,
        staffUserId: null,
        text: ARCHIVED_SETUP_NOTE,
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
