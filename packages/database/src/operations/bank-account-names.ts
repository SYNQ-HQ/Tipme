import { hkdfSync } from 'node:crypto';
import { bachsEnvironment, recordedProviderName } from '@tipme/contracts';
import { and, asc, eq, isNotNull, isNull, lt, ne, sql } from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import { payoutDestinations } from '../schema.js';
import {
  readBankName,
  type BankNameBackfillProvider,
  type BankRead,
} from './bank-name-reviews.js';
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
  input: { profileId: string; provider: string; sealing: MailSealing },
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
    provider === 'mock' || !environment
      ? undefined
      : sql`EXISTS (SELECT 1 FROM payment_accounts pa
                     WHERE pa.profile_id = ${payoutDestinations.profileId}
                       AND pa.provider = ${provider}
                       AND pa.environment = ${environment}
                       AND pa.provider_account_reference IS NOT NULL)`,
  );

/**
 * Fills the holder name of banks saved before it was kept (owner, 13 Dec 2026), through the
 * partner's own record of each destination: its account name, or else a resolve of the number it
 * holds when that number is this bank's (the bank-name check's reader, `readBankName`). Reads only:
 * nothing here moves money. Run by hand (the worker's `fill-bank-account-names` script), never on
 * a schedule.
 *
 * - Batches: up to `maxReads` banks per run, those tried least first, then oldest; `pauseMs`
 *   between reads spaces the calls out.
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
  const totals = { checked: 0, filled: 0, failed: 0 };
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
    if (totals.checked > 0 && input.pauseMs) await sleep(input.pauseMs);
    totals.checked += 1;
    let read: BankRead | 'empty' | null = null;
    let limited = false;
    try {
      read = await readBankName(input.provider, accountRef, row);
    } catch (error) {
      limited = isRateLimited(error);
      input.log({
        event: 'payout_account_name.read_failed',
        dryRun,
        error: errorName(error),
      });
    }
    const name =
      read !== null && read !== 'empty' && read.sameAccount && read.name
        ? cleanAccountName(read.name)
        : null;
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
      // Only while the row is still current and nameless: a re-add or a save meanwhile decided it.
      const written = await guarded(() =>
        db
          .update(payoutDestinations)
          .set({ accountNameSealed: sealAccountName(input.sealing, name) })
          .where(
            and(
              eq(payoutDestinations.id, row.id),
              isNull(payoutDestinations.replacedAt),
              isNull(payoutDestinations.accountNameSealed),
            ),
          )
          .returning({ id: payoutDestinations.id }),
      );
      if (written.length > 0) totals.filled += 1;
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
