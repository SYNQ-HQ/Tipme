import { hkdfSync } from 'node:crypto';
import { bachsEnvironment, recordedProviderName } from '@tipme/contracts';
import { and, asc, eq, isNotNull, isNull, lt, ne, sql } from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import { payoutDestinations, profiles } from '../schema.js';
import type { BankNameBackfillProvider } from './bank-name-reviews.js';
import { collectAccountReference } from './collect-verification.js';
import { guarded } from './errors.js';
import type { MailSealing } from './mail-queue.js';
import {
  errorName,
  isRateLimited,
  PAYOUT_SWEEP_MAX_RATE_LIMITED_IN_A_ROW,
} from './payout-destinations.js';
import { openSecret, sealSecret } from './secret-box.js';

// The bank account holder's name (owner, 13 Dec 2026): "Chidi Okeke · GTBank •••• 4821" on the
// person's own Withdraw and Settings screens. Kept sealed on the person's current bank row, opened
// only for that person's own reads, never logged, never in a staff, business or public read. The
// bank-name check (nameDigest, the sealed review) is separate and unchanged.

const accountNameKey = (sealing: MailSealing) =>
  Buffer.from(hkdfSync('sha256', sealing.key, '', 'payout-account-name', 32));

/** The longest holder name kept; a bank's names are far shorter. */
export const ACCOUNT_NAME_MAX_LENGTH = 200;

/**
 * A holder name as kept: trimmed, inner spaces collapsed. Null when it is blank or longer than
 * ACCOUNT_NAME_MAX_LENGTH, which a save refuses (`INVALID_INPUT`).
 */
export function cleanAccountName(name: string): string | null {
  const clean = name.replace(/\s+/g, ' ').trim();
  return clean === '' || clean.length > ACCOUNT_NAME_MAX_LENGTH ? null : clean;
}

/** Seals a holder name under its own key, derived from the sealing key. */
export function sealAccountName(sealing: MailSealing, name: string): string {
  return sealSecret(accountNameKey(sealing), name);
}

/** Opens a sealed holder name. Throws if the key is wrong or the text was altered. */
export function openAccountName(sealing: MailSealing, sealed: string): string {
  return openSecret(accountNameKey(sealing), sealed);
}

/**
 * The holder name of the person's current bank at this provider, for that person's own reads only
 * (the `me` bank routes). Null when none is kept, or when it can't be opened (a changed key): the
 * screen then shows the bank alone.
 */
export function payoutAccountNameOf(
  db: Database,
  input: {
    profileId: string;
    provider: string;
    sealing: MailSealing;
    /** Told when a kept name can't be opened (a wrong or rotated key): never the name or the seal. */
    log?: (entry: { event: 'payout_account_name.unreadable' }) => void;
  },
): Promise<string | null> {
  return guarded(async () => {
    const [row] = await db
      .select({ sealed: payoutDestinations.accountNameSealed })
      .from(payoutDestinations)
      .where(
        and(
          eq(payoutDestinations.profileId, input.profileId),
          eq(payoutDestinations.provider, recordedProviderName(input.provider)),
          isNull(payoutDestinations.replacedAt),
        ),
      );
    if (!row?.sealed) return null;
    try {
      return openAccountName(input.sealing, row.sealed);
    } catch {
      input.log?.({ event: 'payout_account_name.unreadable' });
      return null;
    }
  });
}

/** Account deletion: every holder name the page's banks keep goes with the account. */
export async function wipeAccountNamesIn(
  tx: Tx,
  profileId: string,
): Promise<void> {
  await tx
    .update(payoutDestinations)
    .set({ accountNameSealed: null })
    .where(
      and(
        eq(payoutDestinations.profileId, profileId),
        isNotNull(payoutDestinations.accountNameSealed),
      ),
    );
}

/** Partner reads per run of the holder-name backfill, unless the caller sets fewer or more. */
export const ACCOUNT_NAME_FILL_MAX_READS = 50;
/** Failed reads of one bank, over as many runs, before the backfill leaves it alone. */
export const ACCOUNT_NAME_FILL_MAX_TRIES = 5;

/** Counts and error types only: never a name, a number, its last four or a profile id. */
export type AccountNameFillLog = (entry: {
  event: string;
  dryRun: boolean;
  reason?: string;
  error?: string;
  checked?: number;
  filled?: number;
  failed?: number;
  left?: number;
}) => void;

/**
 * A person's current bank at this provider with no holder name yet, not refused, and not given up
 * on. Direct and You collect pages alike; a business's or an organisation's bank never keeps one.
 * A bank whose page has no partner account at this provider has nothing to read it by and is not
 * one (the pretend provider reads by profile id).
 */
const fillCandidates = (
  provider: string,
  environment: 'sandbox' | 'live' | null,
) =>
  and(
    eq(payoutDestinations.provider, provider),
    isNotNull(payoutDestinations.profileId),
    isNull(payoutDestinations.replacedAt),
    isNull(payoutDestinations.accountNameSealed),
    ne(payoutDestinations.status, 'rejected'),
    lt(payoutDestinations.accountNameTries, ACCOUNT_NAME_FILL_MAX_TRIES),
    // A deleted account's bank rows stay for its payouts, but its name went with it (review I1).
    sql`NOT EXISTS (SELECT 1 FROM profiles p
                     WHERE p.id = ${payoutDestinations.profileId}
                       AND p.page_state = 'deleted')`,
    provider === 'mock' || !environment
      ? undefined
      : sql`EXISTS (SELECT 1 FROM payment_accounts pa
                     WHERE pa.profile_id = ${payoutDestinations.profileId}
                       AND pa.provider = ${provider}
                       AND pa.environment = ${environment}
                       AND pa.provider_account_reference IS NOT NULL)`,
  );

/**
 * Fills the holder name of banks saved before it was kept (owner, 13 Dec 2026). Only a bank
 * account lookup's answer is ever stored (review I2): the partner's record of the destination is
 * read for its full account number, which must end in this row's last four, and that number is
 * resolved in memory. The record's own account_name is never stored: it may echo the name TipMe
 * sent. A record with no full number of this bank is `unresolvable`. Reads only: nothing here moves
 * money. Run by hand (the worker's `fill-bank-account-names` script), never on a schedule.
 *
 * - Batches: up to `maxReads` banks per run, those tried least first, then oldest; `pauseMs`
 *   comes before every partner call but the first (a bank costs up to two).
 * - Deleted accounts are never read or written: checked when picking, and again under the page's
 *   row lock (the lock deletion takes) at the write.
 * - Idempotent and resumable: only a current bank with no name is read, and the write lands only
 *   while that is still so, so a re-add or a name saved meanwhile wins. Run again to continue.
 * - Failures never block: a failed or empty read adds one to that bank's tries and the run goes
 *   on; at ACCOUNT_NAME_FILL_MAX_TRIES it is left alone. A 429 is the key's limit, not the bank's:
 *   it counts no try, and three together end the run.
 * - `dryRun` reads and counts what it would fill, and writes nothing (no names, no tries).
 */
export async function fillBankAccountNames(
  db: Database,
  input: {
    provider: Pick<
      BankNameBackfillProvider,
      'name' | 'payoutDestinationDetails' | 'resolveBankAccount'
    >;
    sealing: MailSealing;
    log: AccountNameFillLog;
    maxReads?: number;
    dryRun?: boolean;
    pauseMs?: number;
    /** Replaced in tests. */
    sleep?: (ms: number) => Promise<void>;
  },
): Promise<{
  dryRun: boolean;
  checked: number;
  filled: number;
  failed: number;
  /** Of `failed`: the record held no full number of this bank, so nothing could be looked up. */
  unresolvable: number;
  left: number;
  /** Why the run ended early: the key at its limit. Null when it read its whole batch. */
  stopped: 'rate_limited' | null;
}> {
  const dryRun = input.dryRun === true;
  const stored = recordedProviderName(input.provider.name);
  const environment = bachsEnvironment(input.provider.name);
  const sleep =
    input.sleep ??
    ((ms: number) => new Promise<void>((done) => setTimeout(done, ms)));
  const totals = { checked: 0, filled: 0, failed: 0, unresolvable: 0 };
  let calls = 0;
  const call = async <T>(work: () => Promise<T>): Promise<T> => {
    if (calls > 0 && input.pauseMs) await sleep(input.pauseMs);
    calls += 1;
    return work();
  };
  const rows = await guarded(() =>
    db
      .select({
        id: payoutDestinations.id,
        profileId: payoutDestinations.profileId,
        destinationRef: payoutDestinations.destinationReference,
        bankCode: payoutDestinations.bankCode,
        last4: payoutDestinations.accountLast4,
      })
      .from(payoutDestinations)
      .where(fillCandidates(stored, environment))
      .orderBy(
        asc(payoutDestinations.accountNameTries),
        asc(payoutDestinations.createdAt),
        asc(payoutDestinations.id),
      )
      .limit(input.maxReads ?? ACCOUNT_NAME_FILL_MAX_READS),
  );
  let limitedInARow = 0;
  let stopped: 'rate_limited' | null = null;
  for (const row of rows) {
    if (!row.profileId) continue;
    const accountRef = await collectAccountReference(db, {
      profileId: row.profileId,
      provider: stored,
      environment,
    });
    if (!accountRef) continue;
    totals.checked += 1;
    let name: string | null = null;
    let limited = false;
    try {
      const details = await call(() =>
        input.provider.payoutDestinationDetails(accountRef, row.destinationRef),
      );
      const number = details.accountNumber;
      // Only a full number that is this bank's can be looked up; a masked one, none, or another
      // account's is unresolvable. The record's account_name is never used.
      if (
        number === null ||
        !/^[0-9]{10,}$/.test(number) ||
        number.slice(-4) !== row.last4
      )
        totals.unresolvable += 1;
      else {
        const resolved = await call(() =>
          input.provider.resolveBankAccount({
            accountNumber: number,
            bankCode: row.bankCode,
          }),
        );
        name = resolved ? cleanAccountName(resolved.accountName) : null;
      }
    } catch (error) {
      limited = isRateLimited(error);
      input.log({
        event: 'payout_account_name.read_failed',
        dryRun,
        error: errorName(error),
      });
    }
    limitedInARow = limited ? limitedInARow + 1 : 0;
    if (name === null) {
      totals.failed += 1;
      if (!limited && !dryRun)
        await guarded(() =>
          db
            .update(payoutDestinations)
            .set({
              accountNameTries: sql`${payoutDestinations.accountNameTries} + 1`,
            })
            .where(
              and(
                eq(payoutDestinations.id, row.id),
                isNull(payoutDestinations.replacedAt),
                isNull(payoutDestinations.accountNameSealed),
              ),
            ),
        );
    } else if (dryRun) totals.filled += 1;
    else {
      // Under the page's row lock, the lock deletion and a bank save take, and only while the page
      // is not deleted and the row still current and nameless: a deletion, a re-add or a save
      // meanwhile decided it.
      const sealed = sealAccountName(input.sealing, name);
      const { profileId } = row;
      const written = await guarded(() =>
        db.transaction(async (tx) => {
          const [page] = await tx
            .select({ state: profiles.pageState })
            .from(profiles)
            .where(eq(profiles.id, profileId))
            .for('update');
          if (!page || page.state === 'deleted') return false;
          const updated = await tx
            .update(payoutDestinations)
            .set({ accountNameSealed: sealed })
            .where(
              and(
                eq(payoutDestinations.id, row.id),
                isNull(payoutDestinations.replacedAt),
                isNull(payoutDestinations.accountNameSealed),
              ),
            )
            .returning({ id: payoutDestinations.id });
          return updated.length > 0;
        }),
      );
      if (written) totals.filled += 1;
    }
    if (limitedInARow >= PAYOUT_SWEEP_MAX_RATE_LIMITED_IN_A_ROW) {
      stopped = 'rate_limited';
      input.log({
        event: 'payout_account_name.fill_stopped',
        dryRun,
        reason: 'rate_limited',
      });
      break;
    }
  }
  const [remaining] = await guarded(() =>
    db
      .select({ left: sql<number>`count(*)::int` })
      .from(payoutDestinations)
      .where(fillCandidates(stored, environment)),
  );
  const result = { dryRun, ...totals, left: remaining?.left ?? 0 };
  input.log({ event: 'payout_account_name.fill', ...result });
  return { ...result, stopped };
}
