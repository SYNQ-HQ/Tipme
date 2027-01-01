import { bachsEnvironment, recordedProviderName } from '@tipme/contracts';
import { and, asc, eq, isNotNull, lte, sql, type SQL } from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import {
  collectTransfers,
  paymentAccountArchive,
  profiles,
  tipQuotes,
  type IssueSubject,
} from '../schema.js';
import { onOldAccountSql } from './balance.js';
import { collectSettingsInForce } from './collect-settings.js';
import {
  openStuckOnce,
  personCanReceive,
  type CollectTransferProvider,
} from './collect-transfers.js';
import { guarded } from './errors.js';
import { newId } from './ids.js';
import { askOldAccountAt, oldBalanceMinor } from './old-account-money.js';

/*
 * Taking the money out of an old account (ADR-0016's amendment, owner 1 Jan 2027). Here it is only decided
 * what to ask for: a `sweep` row, for the transfer machine to send as it sends every other. It looks once
 * an hour while anything is left, and not at all once nothing is. Turning `collect_move_balances` off stops
 * new moves, never money already on its way; staff's pause stops both.
 */

const HOUR = 3_600_000;
/** Nothing there to send yet: a tip not settled, usually. */
const ASK_AGAIN_MS = HOUR;
/** The partner has stopped the account from sending: only they, or its owner, can change that. */
export const STOPPED_AGAIN_MS = 6 * HOUR;
/** Stopped for this long since the move, staff are told. */
const STOPPED_TELL_MS = 24 * HOUR;
/** Nothing on it for this long after it should have arrived, staff are told. */
const EMPTY_TELL_MS = 3 * 24 * HOUR;
const RUN_LIMIT = 20;

export const oldAccountStuckPrefix = (archiveId: string) =>
  `collect_transfer_stuck.old_account.${archiveId}.`;

export interface OldAccountSweeps {
  /** Transfers written down for this run to send. */
  scheduled: number;
  /** Accounts that couldn't be read; asked again at the next run. */
  failed: number;
}

/**
 * Old tips someone may still take back: one the supporter's bank is asking about, or a refund on its way.
 * The partner takes the whole payment from the account it went into, so that much stays there until staff
 * have settled it. One already taken back in the books is out of this: the balance has lost it.
 */
const mayBeTakenBack = (profileId: SQL): SQL => sql`(
  SELECT COALESCE(SUM(t.gross_minor), 0)
    FROM tips t
    JOIN payment_intents pi ON pi.id = t.intent_id
    JOIN ${tipQuotes} ON ${tipQuotes.id} = pi.quote_id
   WHERE t.profile_id = ${profileId} AND ${tipQuotes.collectionMode} = 'direct'
     AND NOT EXISTS (SELECT 1 FROM ledger_transactions lt
                      WHERE lt.tip_id = t.id AND lt.operation_type = 'reversal')
     AND (EXISTS (SELECT 1 FROM tip_refunds r
                   WHERE r.tip_id = t.id AND r.status IN ('REQUESTED', 'UNKNOWN'))
          OR EXISTS (SELECT 1 FROM issues i
                      WHERE i.kind = 'payment_reversed' AND i.status = 'open'
                        AND COALESCE(i.subject->>'refundState', '') <> 'failed'
                        AND (i.subject->>'tipId' = t.id::text
                             OR i.subject->>'attemptId' IN (
                                  SELECT pa.id::text FROM payment_attempts pa
                                   WHERE pa.intent_id = t.intent_id)))))`;

const noOpenSweep = sql`NOT EXISTS (
  SELECT 1 FROM collect_transfers s
   WHERE s.moved_account_id = ${paymentAccountArchive.id} AND s.kind = 'sweep'
     AND s.status NOT IN ('paid', 'cancelled'))`;

const minOf = (...values: bigint[]) =>
  values.reduce((least, value) => (value < least ? value : least));

/** Looks at every old account due one, and writes down what each should send. Reads the partner, moves nothing. */
export async function scheduleOldAccountSweeps(
  db: Database,
  i: { provider: CollectTransferProvider; now: Date; limit?: number },
): Promise<OldAccountSweeps> {
  const { provider, now } = i;
  const totals: OldAccountSweeps = { scheduled: 0, failed: 0 };
  if (!provider.payoutBalance || !provider.collectBack) return totals;
  if ((await guarded(() => collectSettingsInForce(db, now))).paused)
    return totals;
  const name = recordedProviderName(provider.name);
  const environment = bachsEnvironment(provider.name) ?? ('sandbox' as const);
  const due = await guarded(() =>
    db
      .select({
        id: paymentAccountArchive.id,
        profileId: paymentAccountArchive.profileId,
        reference: paymentAccountArchive.providerAccountReference,
        archivedAt: paymentAccountArchive.archivedAt,
      })
      .from(paymentAccountArchive)
      .where(
        and(
          eq(paymentAccountArchive.provider, name),
          eq(paymentAccountArchive.environment, environment),
          isNotNull(paymentAccountArchive.providerAccountReference),
          lte(paymentAccountArchive.nextSweepAt, now),
          sql`${onOldAccountSql(sql`${paymentAccountArchive.profileId}`)} > 0`,
          noOpenSweep,
          // Nobody's money waits with TipMe for a bank account they haven't added yet.
          personCanReceive(
            sql`${paymentAccountArchive.profileId}`,
            sql`${paymentAccountArchive.provider}`,
          ),
        ),
      )
      .orderBy(
        asc(paymentAccountArchive.nextSweepAt),
        asc(paymentAccountArchive.id),
      )
      .limit(i.limit ?? RUN_LIMIT),
  );
  for (const old of due) {
    try {
      const { status } = await provider.payoutCapability(old.reference!);
      if (status !== 'active') {
        await guarded(() => stopped(db, { ...old, now }));
        continue;
      }
      const { availableMinor } = await provider.payoutBalance(
        old.reference!,
        'NGN',
      );
      const planned = await guarded(() =>
        db.transaction((tx) =>
          plan(tx, {
            ...old,
            reference: old.reference!,
            provider: name,
            environment,
            availableMinor,
            now,
          }),
        ),
      );
      if (planned) totals.scheduled += 1;
    } catch {
      // One account's trouble never stops the others: it is still due at the next run.
      totals.failed += 1;
    }
  }
  return totals;
}

type Old = { id: string; profileId: string; archivedAt: Date; now: Date };
const subjectOf = (old: Old): IssueSubject => ({ profileId: old.profileId });
const after = (now: Date, ms: number) => new Date(now.getTime() + ms);

/** The partner has stopped the account: it is asked again later, and staff told if that goes on. */
async function stopped(db: Database, old: Old): Promise<void> {
  await db.transaction(async (tx) => {
    await askOldAccountAt(tx, old.id, after(old.now, STOPPED_AGAIN_MS));
    if (old.now.getTime() - old.archivedAt.getTime() < STOPPED_TELL_MS) return;
    await openStuckOnce(tx, {
      prefix: oldAccountStuckPrefix(old.id),
      subject: subjectOf(old),
      note: 'They moved to You collect, and our payment partner has stopped their old account from sending money, so what is on it can’t follow them yet. Ask the partner what the account still needs.',
      now: old.now,
    });
  });
}

/** Under the page's lock, with everything read again: what this account should send now, if anything. */
async function plan(
  tx: Tx,
  old: Old & {
    reference: string;
    provider: string;
    environment: 'sandbox' | 'live';
    availableMinor: bigint;
  },
): Promise<boolean> {
  const { now, profileId } = old;
  await tx
    .select({ id: profiles.id })
    .from(profiles)
    .where(eq(profiles.id, profileId))
    .for('update');
  const [still] = await tx
    .select({
      atRisk: sql<string>`${mayBeTakenBack(sql`${profileId}::uuid`)}::text`,
      lastIn: sql<string | null>`(
        SELECT max(e.created_at) FROM ledger_entries e JOIN ledger_accounts a ON a.id = e.account_id
         WHERE a.code = 'on_old_account' AND a.profile_id = ${profileId} AND e.side = 'debit')`,
    })
    .from(paymentAccountArchive)
    .where(
      and(
        eq(paymentAccountArchive.id, old.id),
        lte(paymentAccountArchive.nextSweepAt, now),
        noOpenSweep,
      ),
    );
  if (!still) return false;
  await askOldAccountAt(tx, old.id, after(now, ASK_AGAIN_MS));
  const moving = await oldBalanceMinor(tx, profileId);
  const amountMinor = minOf(old.availableMinor, moving - BigInt(still.atRisk));
  if (amountMinor <= 0n) {
    const since = still.lastIn ? new Date(still.lastIn).getTime() : null;
    if (
      old.availableMinor <= 0n &&
      moving > 0n &&
      since !== null &&
      now.getTime() - since >= EMPTY_TELL_MS
    )
      await openStuckOnce(tx, {
        prefix: oldAccountStuckPrefix(old.id),
        subject: subjectOf(old),
        note: 'They moved to You collect, and TipMe’s records show money of theirs still on their old account, but our payment partner shows none there to send. Compare the account’s payments and refunds at the partner with their tips.',
        now,
      });
    return false;
  }
  const id = newId();
  await tx.insert(collectTransfers).values({
    id,
    kind: 'sweep',
    profileId,
    movedAccountId: old.id,
    accountReference: old.reference,
    provider: old.provider,
    environment: old.environment,
    amountMinor,
    currency: 'NGN',
    status: 'ready',
    idempotencyKey: `tipme-collect-sweep-${id}`,
    nextTryAt: now,
    createdAt: now,
    updatedAt: now,
  });
  return true;
}
