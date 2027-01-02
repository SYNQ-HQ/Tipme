import { createHash, createHmac, hkdfSync } from 'node:crypto';
import {
  COLLECT_NAME_RECHECK_NOTICE,
  collectLegalNameSchema,
  recordedProviderName,
  type CollectBankState,
  type CollectBankView,
  type CollectLegalName,
} from '@tipme/contracts';
import { COLLECT_COPY } from '@tipme/contracts/copy';
import { and, eq, sql } from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import {
  issueNotes,
  issues,
  notifications,
  paymentAccounts,
  payoutDestinations,
  profiles,
} from '../schema.js';
import { mailOwner } from './account-mail.js';
import { recordAudit } from './audit.js';
import { payoutAccountNameOf } from './bank-account-names.js';
import { idFromKey } from './collect-guards.js';
import { tellCollectMoveDone } from './collect-moves.js';
import { releaseWaitingTransfers } from './collect-transfers.js';
import type { CollectionMode } from './collection-mode.js';
import { guarded, OperationError } from './errors.js';
import { newId } from './ids.js';
import { openIssue } from './issues.js';
import type { MailSealing } from './mail-queue.js';
import { holdWithdrawals } from './payouts.js';
import { alertAccountProblem } from './phone-alerts.js';
import {
  getPayoutDestination,
  refreshPendingDestination,
  type PayoutDestinationStatus,
  type PayoutSetupLog,
} from './payout-destinations.js';

/*
 * You collect: adding bank details (plan Task 13; spec §2.1 steps 4–5, §8; rulings R7, R8, P12, P13,
 * P32). The recipient gives their legal name and a bank account in that name; our payment partner
 * compares the bank's name with theirs. Verified means a `usable` bank and the account's `transfers`
 * (and `payouts`) capability active: `collect_verified_at` is set then, exactly once, which locks the
 * legal name (support changes it, `collect_name.change`), lifts the holding cap and releases the held
 * shares. A bank account already used by another recipient opens `collect_same_bank`, and that
 * recipient's shares wait for review. The account number is never stored: only its last four digits
 * and a keyed hash of bank and number (`payout_destinations.account_hash`).
 */

/** What the bank-details routes need to know about a recipient. Never returned as it is. */
export interface CollectBankFacts {
  mode: CollectionMode;
  verifiedAt: Date | null;
  /** The legal name TipMe holds: the one its current bank was checked against, or null. */
  legalName: CollectLegalName | null;
  /** The digest of the name our payment partner last confirmed holding, or null. */
  partnerNameDigest: string | null;
  /**
   * Task 15: support changed the locked name, and our payment partner hasn't checked the current
   * bank against it yet. Nothing more is transferred meanwhile.
   */
  nameRecheckAt: Date | null;
}

/** The stored name (JSON `{ first, last }`), or null when absent or unreadable. */
export function parseLegalName(stored: string | null): CollectLegalName | null {
  if (!stored) return null;
  try {
    const parsed = collectLegalNameSchema.safeParse(JSON.parse(stored));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

const storedName = (name: CollectLegalName) =>
  JSON.stringify({ first: name.first.trim(), last: name.last.trim() });

/** One way of writing a name: trimmed, single spaces, case folded. */
const folded = (part: string) =>
  part.trim().replace(/\s+/g, ' ').toLocaleLowerCase('en');

/** Whether two legal names are the same person's name as typed (case and spacing aside). */
export function sameLegalName(
  a: CollectLegalName | null,
  b: CollectLegalName,
): boolean {
  return (
    a !== null &&
    folded(a.first) === folded(b.first) &&
    folded(a.last) === folded(b.last)
  );
}

/**
 * On You collect's bank path: on collect, or undecided with a You collect legal name kept, which
 * only a bank added on You collect's path records (owner, 18 Dec 2026: during the sign-ups pause an
 * undecided recipient adds their bank as usual, and nothing assigns collect until the pause lifts).
 */
export function onCollectPath(
  mode: string | null,
  legalName: string | null,
): boolean {
  return mode === 'collect' || (mode === null && legalName !== null);
}

export function collectBankFacts(
  db: Database | Tx,
  profileId: string,
): Promise<CollectBankFacts> {
  return guarded(async () => {
    const [row] = await db
      .select({
        mode: profiles.collectionMode,
        verifiedAt: profiles.collectVerifiedAt,
        legalName: profiles.collectLegalName,
        partnerNameDigest: profiles.collectPartnerNameDigest,
        nameRecheckAt: profiles.collectNameRecheckAt,
      })
      .from(profiles)
      .where(eq(profiles.id, profileId));
    if (!row) throw new OperationError('PROFILE_NOT_FOUND');
    return {
      mode: onCollectPath(row.mode, row.legalName) ? 'collect' : 'direct',
      verifiedAt: row.verifiedAt,
      legalName: parseLegalName(row.legalName),
      partnerNameDigest: row.partnerNameDigest,
      nameRecheckAt: row.nameRecheckAt,
    };
  });
}

const keyOf = (sealing: MailSealing, purpose: string) =>
  Buffer.from(hkdfSync('sha256', sealing.key, '', purpose, 32));

/**
 * The keyed hash of a bank account (P13): HMAC-SHA256 of bank code and number under a key derived
 * from the sealing key, as the secret-box pattern derives its keys. Ten digits alone could be found
 * by trying them all, so it is never a plain hash. Equal for the same account on any profile.
 */
export function bankAccountHash(
  sealing: MailSealing,
  bankCode: string,
  accountNumber: string,
): string {
  return createHmac('sha256', keyOf(sealing, 'collect-bank-account'))
    .update(`${bankCode.trim()}|${accountNumber.trim()}`)
    .digest('hex');
}

/**
 * A legal name's digest (case and spacing aside), to bind a name to the check our payment partner
 * made (fix C1) and to know whether the partner already holds it (fix I1). Unkeyed: the name it
 * stands for sits beside it in the same row set, so a key would hide nothing.
 */
export function legalNameDigest(name: CollectLegalName): string {
  return createHash('sha256')
    .update(`${folded(name.first)}\n${folded(name.last)}`)
    .digest('hex');
}

/** Records what the partner now holds for this person (null: unknown, so the next add sends it). */
export function recordPartnerName(
  db: Database,
  input: { profileId: string; legalName: CollectLegalName | null },
): Promise<void> {
  return guarded(async () => {
    await db
      .update(profiles)
      .set({
        collectPartnerNameDigest: input.legalName
          ? legalNameDigest(input.legalName)
          : null,
      })
      .where(eq(profiles.id, input.profileId));
  });
}

/**
 * Keeps the legal name just given to our payment partner. Before verification it may change (a
 * typo, a different spelling) or be cleared (null: a name the partner refused is not kept); once
 * verified it is locked, and only the same name passes.
 */
export function recordCollectLegalName(
  db: Database,
  input: { profileId: string; legalName: CollectLegalName | null },
): Promise<void> {
  const parsed =
    input.legalName === null
      ? null
      : collectLegalNameSchema.safeParse(input.legalName);
  if (parsed && !parsed.success)
    return Promise.reject(new OperationError('INVALID_INPUT'));
  const name = parsed?.data ?? null;
  return guarded(() =>
    db.transaction(async (tx) => {
      const [row] = await tx
        .select({
          verifiedAt: profiles.collectVerifiedAt,
          legalName: profiles.collectLegalName,
        })
        .from(profiles)
        .where(eq(profiles.id, input.profileId))
        .for('update');
      if (!row) throw new OperationError('PROFILE_NOT_FOUND');
      if (row.verifiedAt) {
        if (!name || !sameLegalName(parseLegalName(row.legalName), name))
          throw new OperationError('NAME_LOCKED');
        return;
      }
      await tx
        .update(profiles)
        .set({ collectLegalName: name ? storedName(name) : null })
        .where(eq(profiles.id, input.profileId));
    }),
  );
}

/**
 * The recipient's partner account for collect transfers and bank checks: their payment account in
 * this environment, or, for the pretend provider (no accounts), their profile id.
 */
export function collectAccountReference(
  db: Database | Tx,
  input: {
    profileId: string;
    provider: string;
    environment: 'sandbox' | 'live' | null;
  },
): Promise<string | null> {
  if (input.provider === 'mock') return Promise.resolve(input.profileId);
  const environment = input.environment;
  if (!environment) return Promise.resolve(null);
  return guarded(async () => {
    const [row] = await db
      .select({ reference: paymentAccounts.providerAccountReference })
      .from(paymentAccounts)
      .where(
        and(
          eq(paymentAccounts.profileId, input.profileId),
          eq(paymentAccounts.provider, recordedProviderName(input.provider)),
          eq(paymentAccounts.environment, environment),
        ),
      );
    return row?.reference ?? null;
  });
}

const SAME_BANK_PREFIX = 'collect_same_bank.';

/**
 * P13 and Review Focus 2, widened to direct pages (spec 2026-12-05 §4.5, D8, D10): a bank account (by
 * its keyed hash) that another page has used. The page SAVING NOW is held, for every match and
 * whatever the pages' ages (D10, owner, 5 Dec, revised): a page that copies another's bank holds only
 * itself, so no page can freeze another by saving its account. The other pages are untouched, and a
 * page re-saving an account it had before the others added it is not held for them. The saving page
 * gets one `collect_same_bank` issue for this account, naming every page it shares it with. A held
 * You collect page has its shares not yet sent wait in `review` (`same_bank`), and while the issue is
 * open nothing more is released to it (`canReceive`), so a tip that arrives later waits too; a share
 * that may have been sent is left alone (P26), its read-back settles it. A held direct page gets a
 * `same_bank` withdrawal hold. Only the two-person staff clear (`clearSameBankHold`) ends either. An
 * issue staff have already closed for this page and account is their decision and is not reopened:
 * a page that adds the account later is the page saving then, and is held itself. Returns whether
 * the account is shared.
 */
export function flagSharedBank(
  db: Database,
  input: { profileId: string; accountHash: string; now: Date },
): Promise<boolean> {
  return guarded(() => db.transaction((tx) => flagSharedBankIn(tx, input)));
}

/**
 * `flagSharedBank` in the caller's transaction. Final review M5: `setPayoutDestination` runs it in
 * the transaction that saves a page's bank (under that page's lock), so the bank is never usable
 * while waiting shares can still be released to it; the caller saves its row in that transaction,
 * after this, so the account lock below covers it. Only the saving page is held, so no other page's
 * row, shares or withdrawals are touched here.
 */
export async function flagSharedBankIn(
  tx: Tx,
  input: { profileId: string; accountHash: string; now: Date },
): Promise<boolean> {
  // Two pages saving one account at once each hold only their own page's lock, and neither would see
  // the other's row before it commits: both would pass unheld. One lock per account makes the second
  // save wait for the first to commit, and then see its row. Released with the transaction.
  await tx.execute(
    sql`SELECT pg_advisory_xact_lock(hashtext(${`tipme.same_bank:${input.accountHash}`}::text))`,
  );
  // A business's bank is never hashed, and a business row (no profile) never matches. Replaced rows
  // still do. Each page's first use of the account (replaced rows count) is compared in the
  // database, to the microsecond: a page re-saving an account it had before another page added it is
  // not held for that page (that page was the one adding it, and was held then). A page with no row
  // for the account yet is always the later one: its `now` was read before the lock above, so it
  // can be earlier than a row another save committed while this one waited.
  const others = await tx.execute<{
    profile_id: string;
    saver_first: boolean;
  }>(sql`
    WITH firsts AS (
      SELECT d.profile_id, min(d.created_at) AS first_at FROM payout_destinations d
       WHERE d.account_hash = ${input.accountHash} AND d.profile_id IS NOT NULL
       GROUP BY d.profile_id)
    SELECT o.profile_id,
           COALESCE((SELECT f.first_at FROM firsts f WHERE f.profile_id = ${input.profileId}),
                    'infinity'::timestamptz) < o.first_at AS saver_first
      FROM firsts o
     WHERE o.profile_id <> ${input.profileId}
     ORDER BY o.profile_id`);
  if (others.rows.length === 0) return false;
  // The saver had the account first: not held for these pages. Staff hear of each one that never
  // reached them over this account (owner, 7 Dec 2026), with nothing held.
  for (const row of others.rows)
    if (row.saver_first)
      await noticeSharedBank(tx, {
        laterId: row.profile_id,
        saverId: input.profileId,
        accountHash: input.accountHash,
        now: input.now,
      });
  const otherIds = others.rows
    .filter((row) => !row.saver_first)
    .map((row) => row.profile_id);
  if (otherIds.length === 0) return true;
  const [saving] = await tx
    .select({ mode: profiles.collectionMode })
    .from(profiles)
    .where(eq(profiles.id, input.profileId));
  await holdForSharedBank(tx, {
    heldId: input.profileId,
    collect: saving?.mode === 'collect',
    otherIds,
    accountHash: input.accountHash,
    now: input.now,
  });
  return true;
}

const SAME_BANK_NOTICE_PREFIX = 'same_bank_notice.';

/**
 * Owner, 7 Dec 2026 ("keep the re-save exception, add the staff notice"; spec 2026-12-05 §4.5,
 * threat Y4): the saver re-saves an account it had before `laterId` added it, so it is not held for
 * that page. If `laterId` was never held over this account (it copied a row saved before hashing,
 * which nothing matched), the pair would never reach staff. It gets one `same_bank_notice`, once
 * per pair and account, and never reopened once staff closed it (its dedupe key). It holds nothing:
 * no withdrawal hold, no transfer moved to review, and it is not a bad event for trust. Runs under
 * the account's advisory lock, in the saving transaction.
 */
async function noticeSharedBank(
  tx: Tx,
  input: { laterId: string; saverId: string; accountHash: string; now: Date },
): Promise<void> {
  const hash = input.accountHash.slice(0, 24);
  // Any `collect_same_bank` issue, open or closed, for that page and account: it reached staff.
  const [held] = await tx
    .select({ id: issues.id })
    .from(issues)
    .where(eq(issues.dedupeKey, `${SAME_BANK_PREFIX}${input.laterId}.${hash}`));
  if (held) return;
  await openIssue(tx, {
    dedupeKey: `${SAME_BANK_NOTICE_PREFIX}${input.laterId}.${hash}.${input.saverId}`,
    kind: 'same_bank_notice',
    subject: { profileId: input.laterId, otherProfileId: input.saverId },
    now: input.now,
  });
}

const sameBankNote = (otherIds: string[], collect: boolean) =>
  `It added a bank account that is also on ${otherIds.length === 1 ? 'page' : 'pages'} ${otherIds.join(', ')}. ${
    collect
      ? 'Its You collect transfers wait until staff clear this.'
      : 'Its withdrawals are held until staff clear this.'
  }`;

/** One held page: its issue for this account, then what holds it. */
async function holdForSharedBank(
  tx: Tx,
  input: {
    heldId: string;
    collect: boolean;
    otherIds: string[];
    accountHash: string;
    now: Date;
  },
): Promise<void> {
  const key = `${SAME_BANK_PREFIX}${input.heldId}.${input.accountHash.slice(0, 24)}`;
  const open = new Set<string>();
  for (const otherId of input.otherIds) {
    const issue = await openIssue(tx, {
      dedupeKey: key,
      kind: 'collect_same_bank',
      subject: { profileId: input.heldId, otherProfileId: otherId },
      note: sameBankNote(input.otherIds, input.collect),
      now: input.now,
    });
    if (await issueOpen(tx, issue.id)) {
      open.add(issue.id);
      // Fix round 1 (M1): a page that joins while the issue is open is named on it too, so staff
      // see every page sharing the account with the held one, not only the first.
      if (!issue.opened)
        await nameCounterpart(tx, {
          issueId: issue.id,
          otherId,
          now: input.now,
        });
    }
    // Closed by staff: their decision stands for this page and account. A page that adds the account
    // later is the page saving then, and is held itself (`flagSharedBankIn`).
  }
  if (open.size === 0) return;
  if (input.collect) {
    await tx.execute(sql`
      UPDATE collect_transfers
         SET status = 'review', review_reason = 'same_bank', updated_at = ${input.now.toISOString()}::timestamptz
       WHERE profile_id = ${input.heldId} AND kind IN ('share', 'moved') AND sent_at IS NULL
         AND status IN ('waiting', 'ready')`);
    return;
  }
  // A direct page: its withdrawals wait, once per issue (`holdWithdrawals` dedupes by issue).
  for (const issueId of [...open].sort())
    await holdWithdrawals(tx, {
      profileId: input.heldId,
      reason: 'same_bank',
      issueId,
    });
}

/** Adds a note naming `otherId` to the issue, once: unless its summary or a note names it already. */
async function nameCounterpart(
  tx: Tx,
  input: { issueId: string; otherId: string; now: Date },
): Promise<void> {
  const named = await tx.execute<{ named: boolean }>(sql`
    SELECT EXISTS (SELECT 1 FROM issues i WHERE i.id = ${input.issueId}
                     AND strpos(i.summary, ${input.otherId}) > 0)
        OR EXISTS (SELECT 1 FROM issue_notes n WHERE n.issue_id = ${input.issueId}
                     AND strpos(n.text, ${input.otherId}) > 0) AS named`);
  if (named.rows[0]?.named) return;
  await tx.insert(issueNotes).values({
    id: newId(),
    issueId: input.issueId,
    staffUserId: null,
    text: `The bank account is also on page ${input.otherId}, which added it while this issue was open.`,
    createdAt: input.now,
  });
}

async function issueOpen(tx: Tx, issueId: string): Promise<boolean> {
  const [state] = await tx
    .select({ status: issues.status })
    .from(issues)
    .where(eq(issues.id, issueId));
  return state?.status === 'open';
}

/**
 * C1b: whether our payment partner's answer for this destination is proven for another name. A
 * destination is checked against the name it was first saved under: any row of this profile with
 * the same reference (current or replaced) under another digest, or none, means this answer may be a
 * replay decided against that name, and proves nothing about this one.
 */
export function bankCheckedForAnotherName(
  db: Database | Tx,
  input: {
    profileId: string;
    provider: string;
    destinationRef: string;
    nameDigest: string;
  },
): Promise<boolean> {
  return guarded(async () => {
    const result = await db.execute<{ n: number }>(sql`
      SELECT count(*)::int AS n FROM payout_destinations
       WHERE profile_id = ${input.profileId}
         AND provider = ${recordedProviderName(input.provider)}
         AND destination_reference = ${input.destinationRef}
         AND name_digest IS DISTINCT FROM ${input.nameDigest}`);
    return (result.rows[0]?.n ?? 0) > 0;
  });
}

/** What the verification check asks of our payment partner (Task 4's adapter and the mock). */
export interface CollectVerificationProvider {
  name: string;
  payoutCapability(
    accountRef: string,
  ): Promise<{ status: 'active' | 'restricted' | 'missing' }>;
  payoutDestinationStatus(
    accountRef: string,
    destinationRef: string,
  ): Promise<PayoutDestinationStatus>;
}

const stateOf = (
  status: PayoutDestinationStatus,
  verified: boolean,
): CollectBankState | null =>
  status === 'pending_review'
    ? 'manual_review'
    : status === 'usable'
      ? verified
        ? 'verified'
        : 'checking'
      : null;

/** The recipient's bank as they see it, from what is recorded (no partner call). */
export async function collectBankView(
  db: Database,
  input: {
    profileId: string;
    provider: string;
    sealing: MailSealing;
    log?: (entry: { event: 'payout_account_name.unreadable' }) => void;
  },
): Promise<CollectBankView | null> {
  const facts = await collectBankFacts(db, input.profileId);
  if (facts.mode !== 'collect') return null;
  const current = await getPayoutDestination(db, {
    profileId: input.profileId,
    provider: recordedProviderName(input.provider),
  });
  if (!current) return null;
  // Task 15: a name support changed is checked again with the bank details, so until then the bank
  // is being checked, not verified.
  const state = stateOf(
    current.status,
    facts.verifiedAt !== null && facts.nameRecheckAt === null,
  );
  return state
    ? {
        state,
        last4: current.last4,
        bankName: current.bankName,
        // The person's own read (GET /v1/me/collect): the holder name is theirs to see.
        accountName: await payoutAccountNameOf(db, {
          profileId: input.profileId,
          provider: input.provider,
          sealing: input.sealing,
          log: input.log,
        }),
        nameCheckPassed: nameChecked(current.nameCheck),
      }
    : null;
}

/**
 * TipMe's own bank-name check (spec 2026-12-09) passed: the bank's name matched the legal name, or
 * staff approved it. An unchecked bank (`null`) or one under review never verifies anyone.
 */
/**
 * S4: whether a You collect recipient has a bank on file, as `GET /v1/me/collect` reads it (the
 * web's collectBankSaved: verified, or a bank collectBankView would show, even one being checked),
 * without the holder's name. False for anyone not on collect. For the payment-account read every
 * dashboard page makes, so the add-bank to-do needs no rate-limited collect read.
 */
export async function collectBankOnFile(
  db: Database,
  input: { profileId: string; provider: string },
): Promise<boolean> {
  const facts = await collectBankFacts(db, input.profileId);
  if (facts.mode !== 'collect') return false;
  if (facts.verifiedAt !== null) return true;
  const current = await getPayoutDestination(db, {
    profileId: input.profileId,
    provider: recordedProviderName(input.provider),
  });
  return current !== null && stateOf(current.status, false) !== null;
}

function nameChecked(nameCheck: string | null): boolean {
  return nameCheck === 'matched' || nameCheck === 'approved';
}

/**
 * Sets `collect_verified_at`, once, in one transaction with its notice: only for a `collect`
 * recipient not yet verified, with a legal name, whose current bank is `usable`, was checked
 * against that very name and passed TipMe's name check (the capability was read active just
 * before). Returns whether this call verified them.
 */
async function markVerified(
  db: Database,
  input: {
    profileId: string;
    provider: string;
    sealing?: MailSealing | undefined;
    now: Date;
  },
): Promise<boolean> {
  return guarded(() =>
    db.transaction(async (tx) => {
      const [row] = await tx
        .select({
          userId: profiles.userId,
          displayName: profiles.displayName,
          mode: profiles.collectionMode,
          verifiedAt: profiles.collectVerifiedAt,
          legalName: profiles.collectLegalName,
        })
        .from(profiles)
        .where(eq(profiles.id, input.profileId))
        .for('update');
      const legalName = parseLegalName(row?.legalName ?? null);
      if (
        !row ||
        !onCollectPath(row.mode, row.legalName) ||
        row.verifiedAt !== null ||
        !legalName
      )
        return false;
      const [bank] = await tx
        .select({
          status: payoutDestinations.status,
          nameDigest: payoutDestinations.nameDigest,
          nameCheck: payoutDestinations.nameCheck,
          destinationRef: payoutDestinations.destinationReference,
        })
        .from(payoutDestinations)
        .where(
          and(
            eq(payoutDestinations.profileId, input.profileId),
            eq(
              payoutDestinations.provider,
              recordedProviderName(input.provider),
            ),
            sql`${payoutDestinations.replacedAt} IS NULL`,
          ),
        )
        .for('share');
      // C1: only the name our payment partner checked this bank against is ever verified.
      const digest = legalNameDigest(legalName);
      if (
        bank?.status !== 'usable' ||
        bank.nameDigest !== digest ||
        !nameChecked(bank.nameCheck) ||
        // C1b: never on a destination first checked under another name.
        (await bankCheckedForAnotherName(tx, {
          profileId: input.profileId,
          provider: input.provider,
          destinationRef: bank.destinationRef,
          nameDigest: digest,
        }))
      )
        return false;
      await tx
        .update(profiles)
        // S4: verified, the holding cap no longer applies, and its clock goes with it.
        .set({ collectVerifiedAt: input.now, collectWaitingSince: null })
        .where(eq(profiles.id, input.profileId));
      // Task 13 M3 (fixed in Task 15): while a shared bank account holds their transfers, "on their
      // way" isn't true yet. The notice goes when staff clear the hold (clearSameBankHold).
      if (!(await sameBankHoldOpen(tx, input.profileId)))
        await tellVerified(tx, {
          profileId: input.profileId,
          sealing: input.sealing,
          now: input.now,
        });
      return true;
    }),
  );
}

/** Whether an open `collect_same_bank` issue holds this recipient's transfers (`canReceive`). */
export async function sameBankHoldOpen(
  tx: Database | Tx,
  profileId: string,
): Promise<boolean> {
  const [open] = await tx
    .select({ id: issues.id })
    .from(issues)
    .where(
      and(
        eq(issues.kind, 'collect_same_bank'),
        eq(issues.status, 'open'),
        sql`${issues.subject}->>'profileId' = ${profileId}`,
      ),
    )
    .limit(1);
  return Boolean(open);
}

/**
 * The "Verified" notice (spec §10): in the app, and by email when the sealing key is at hand. Once
 * per recipient (its dedupe key), however often it is called.
 */
export async function tellVerified(
  tx: Tx,
  input: { profileId: string; sealing?: MailSealing | undefined; now: Date },
): Promise<void> {
  const [row] = await tx
    .select({ userId: profiles.userId, displayName: profiles.displayName })
    .from(profiles)
    .where(eq(profiles.id, input.profileId));
  if (!row?.userId) return;
  const dedupeKey = `collect_verified.${input.profileId}`;
  await tx
    .insert(notifications)
    .values({
      id: idFromKey(dedupeKey),
      userId: row.userId,
      kind: 'collect_verified',
      title: 'You’re all set',
      // The dashboard's own words (flow fixes #10, fix round 1 I5): never "on their way to you".
      body: COLLECT_COPY.verified,
      createdAt: input.now,
    })
    .onConflictDoNothing();
  if (
    input.sealing &&
    // Someone who moved from an older account is told that instead, whenever they were first verified.
    !(await tellCollectMoveDone(tx, {
      profileId: input.profileId,
      userId: row.userId,
      sealing: input.sealing,
      now: input.now,
    }))
  )
    await mailOwner(tx, input.sealing, {
      profileId: input.profileId,
      type: 'collect_verified',
      data: {
        firstName:
          row.displayName.split(/\s+/)[0] || row.displayName || 'there',
      },
      dedupeKey,
      now: input.now,
    });
}

/**
 * Where a recipient's bank check stands now, finishing it when it can (P12): a bank under review is
 * read again; a `usable` one with the account's capability active verifies them (once) and releases
 * their held shares. Usable without the capability active is `checking`, never `verified`. Called
 * after an add, on `GET /v1/me/collect`, and on the account's events. A failed read changes nothing.
 * Null when they are not on You collect or have no bank under check.
 */
export async function settleCollectVerification(
  db: Database,
  input: {
    profileId: string;
    provider: CollectVerificationProvider;
    accountReference: string | null;
    sealing?: MailSealing | undefined;
    now: Date;
    log?: PayoutSetupLog | undefined;
  },
): Promise<CollectBankState | null> {
  const facts = await collectBankFacts(db, input.profileId);
  if (facts.mode !== 'collect') return null;
  const stored = recordedProviderName(input.provider.name);
  let current = await getPayoutDestination(db, {
    profileId: input.profileId,
    provider: stored,
  });
  if (!current || !input.accountReference)
    return current ? stateOf(current.status, facts.verifiedAt !== null) : null;
  if (current.status === 'pending_review') {
    await refreshPendingDestination(db, input.provider, {
      profileId: input.profileId,
      accountReference: input.accountReference,
      log: input.log,
    });
    current = await getPayoutDestination(db, {
      profileId: input.profileId,
      provider: stored,
    });
    if (!current) return null;
  }
  const rechecking = facts.nameRecheckAt !== null;
  if (current.status !== 'usable')
    return stateOf(current.status, facts.verifiedAt !== null && !rechecking);
  const verified = facts.verifiedAt !== null;
  if (!verified && !facts.legalName) return 'checking';
  // Read now, and that answer decides: shares are only released to an account that can take them.
  let capability: 'active' | 'restricted' | 'missing' | null = null;
  try {
    ({ status: capability } = await input.provider.payoutCapability(
      input.accountReference,
    ));
  } catch (error) {
    input.log?.({
      event: 'collect_bank.capability_read_failed',
      provider: 'bachs',
      error: error instanceof Error ? error.name : typeof error,
    });
  }
  if (capability !== 'active')
    return verified && !rechecking ? 'verified' : 'checking';
  if (
    rechecking &&
    !(await finishNameRecheck(db, input.profileId, input.provider.name))
  )
    return 'checking';
  if (!verified) {
    await markVerified(db, {
      profileId: input.profileId,
      provider: input.provider.name,
      sealing: input.sealing,
      now: input.now,
    });
    if (!(await collectBankFacts(db, input.profileId)).verifiedAt)
      return 'checking';
  }
  // Verified, a usable bank, the account able to receive: whatever waits for them can move now.
  await releaseWaitingTransfers(db, {
    profileId: input.profileId,
    now: input.now,
  });
  return 'verified';
}

/**
 * Task 15 fix round 2: whether the recipient must add their bank details again. Support changed
 * their verified name, and no current bank has been checked by our payment partner under it (the
 * bank's `name_digest` is the old name's). Once one has, the check under way decides (checking,
 * manual review or verified), not this.
 */
export async function collectBankNeedsReadding(
  db: Database,
  input: { profileId: string; provider: string },
): Promise<boolean> {
  const facts = await collectBankFacts(db, input.profileId);
  if (facts.mode !== 'collect' || !facts.nameRecheckAt || !facts.legalName)
    return false;
  const current = await guarded(() =>
    db
      .select({ nameDigest: payoutDestinations.nameDigest })
      .from(payoutDestinations)
      .where(
        and(
          eq(payoutDestinations.profileId, input.profileId),
          eq(payoutDestinations.provider, recordedProviderName(input.provider)),
          sql`${payoutDestinations.replacedAt} IS NULL`,
        ),
      ),
  );
  const digest = legalNameDigest(facts.legalName);
  return !current.some((row) => row.nameDigest === digest);
}

/**
 * Task 15: after support changed a locked name, the recipient's current bank must have been checked
 * by our payment partner against that very name (the bank's `name_digest`, never first checked
 * under another name), and passed TipMe's name check, before anything more is transferred. Clears
 * the recheck once that holds, in one conditional update; returns whether it is clear now.
 */
async function finishNameRecheck(
  db: Database,
  profileId: string,
  provider: string,
): Promise<boolean> {
  return guarded(() =>
    db.transaction(async (tx) => {
      const [row] = await tx
        .select({
          legalName: profiles.collectLegalName,
          recheckAt: profiles.collectNameRecheckAt,
        })
        .from(profiles)
        .where(eq(profiles.id, profileId))
        .for('update');
      if (!row) return false;
      if (row.recheckAt === null) return true;
      const legalName = parseLegalName(row.legalName);
      if (!legalName) return false;
      const [bank] = await tx
        .select({
          status: payoutDestinations.status,
          nameDigest: payoutDestinations.nameDigest,
          nameCheck: payoutDestinations.nameCheck,
          destinationRef: payoutDestinations.destinationReference,
        })
        .from(payoutDestinations)
        .where(
          and(
            eq(payoutDestinations.profileId, profileId),
            eq(payoutDestinations.provider, recordedProviderName(provider)),
            sql`${payoutDestinations.replacedAt} IS NULL`,
          ),
        );
      const digest = legalNameDigest(legalName);
      if (
        bank?.status !== 'usable' ||
        bank.nameDigest !== digest ||
        !nameChecked(bank.nameCheck) ||
        (await bankCheckedForAnotherName(tx, {
          profileId,
          provider,
          destinationRef: bank.destinationRef,
          nameDigest: digest,
        }))
      )
        return false;
      await tx
        .update(profiles)
        .set({ collectNameRecheckAt: null })
        .where(eq(profiles.id, profileId));
      return true;
    }),
  );
}

/**
 * Fix round 1 (I3): after support changes their name, the recipient's tips wait for a new check, so
 * they are told to add their bank details again: in the app and by email, once per change.
 */
async function tellNameRecheck(
  tx: Tx,
  input: { profileId: string; sealing?: MailSealing | undefined; now: Date },
): Promise<void> {
  const [row] = await tx
    .select({ userId: profiles.userId, displayName: profiles.displayName })
    .from(profiles)
    .where(eq(profiles.id, input.profileId));
  if (!row?.userId) return;
  const dedupeKey = `collect_name_recheck.${input.profileId}.${input.now.getTime()}`;
  await tx
    .insert(notifications)
    .values({
      id: idFromKey(dedupeKey),
      userId: row.userId,
      kind: 'collect_name_recheck',
      title: COLLECT_NAME_RECHECK_NOTICE.title,
      body: COLLECT_NAME_RECHECK_NOTICE.body,
      createdAt: input.now,
    })
    .onConflictDoNothing();
  await alertAccountProblem(tx, {
    userId: row.userId,
    key: dedupeKey,
    notice: COLLECT_NAME_RECHECK_NOTICE,
    href: '/dashboard/withdraw',
  });
  if (input.sealing)
    await mailOwner(tx, input.sealing, {
      profileId: input.profileId,
      type: 'collect_name_recheck',
      data: {
        firstName:
          row.displayName.split(/\s+/)[0] || row.displayName || 'there',
      },
      dedupeKey,
      now: input.now,
    });
}

/** The `current` a pending name change is pinned on: changes if the name moved, never spells it. */
export async function collectNameStamp(
  db: Database | Tx,
  profileId: string,
): Promise<string | null> {
  const [row] = await db
    .select({ legalName: profiles.collectLegalName })
    .from(profiles)
    .where(eq(profiles.id, profileId));
  return row?.legalName
    ? createHash('sha256').update(row.legalName).digest('hex').slice(0, 16)
    : null;
}

/**
 * Support's change of a verified legal name (`collect_name.change`, a second person): only for a
 * `collect` recipient whose name is locked. The audit row says it changed; neither name goes in it.
 * The new name reaches our payment partner with the recipient's next bank details.
 */
export async function changeCollectLegalName(
  tx: Tx,
  input: {
    profileId: string;
    legalName: CollectLegalName;
    staffUserId: string;
    reason: string;
    now: Date;
    /** To email the recipient (fix round 1, I3); the in-app notice goes either way. */
    sealing?: MailSealing | undefined;
  },
): Promise<{ changed: true }> {
  const parsed = collectLegalNameSchema.safeParse(input.legalName);
  if (!parsed.success) throw new OperationError('INVALID_INPUT');
  const [row] = await tx
    .select({
      mode: profiles.collectionMode,
      verifiedAt: profiles.collectVerifiedAt,
      legalName: profiles.collectLegalName,
    })
    .from(profiles)
    .where(eq(profiles.id, input.profileId))
    .for('update');
  if (!row) throw new OperationError('PROFILE_NOT_FOUND');
  if (row.mode !== 'collect' || !row.verifiedAt || !row.legalName)
    throw new OperationError('NAME_NOT_LOCKED');
  // The name lock stays (verified, so only support changes it again), and our payment partner checks
  // the new name with the recipient's next bank details before anything more is transferred.
  await tx
    .update(profiles)
    .set({
      collectLegalName: storedName(parsed.data),
      collectNameRecheckAt: input.now,
    })
    .where(eq(profiles.id, input.profileId));
  await tellNameRecheck(tx, input);
  await recordAudit(tx, {
    staffUserId: input.staffUserId,
    action: 'collect_name.changed',
    permission: 'recoveries.manage',
    subjectType: 'profile',
    subjectId: input.profileId,
    reason: input.reason,
    now: input.now,
  });
  return { changed: true };
}
