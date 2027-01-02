import {
  buildOldBalancePosting,
  buildOldBalanceSweptPosting,
  buildOldBalanceTakenBackPosting,
} from '@tipme/domain';
import { and, eq, isNotNull, sql } from 'drizzle-orm';
import { unionAll } from 'drizzle-orm/pg-core';
import type { Database, Tx } from '../client.js';
import {
  collectTransfers,
  paymentAccountArchive,
  paymentAccounts,
  paymentIntents,
  profiles,
  tipQuotes,
  tips,
} from '../schema.js';
import { onOldAccountSql } from './balance.js';
import { activeTraceId, newId } from './ids.js';
import { postLedgerTransaction } from './ledger.js';

/*
 * The money of someone who moved to You collect from an account of their own (ADR-0016's amendment, owner
 * 1 Jan 2027: take it out of the old account, through TipMe's, to the new one). What they are owed never
 * changes here, only where it is: on the old account (`on_old_account`), then held by TipMe
 * (`held_for_recipients`, a `sweep`), then on their new account (`moved`), where a withdrawal starts.
 */

/** What is theirs on the old account now. */
export async function oldBalanceMinor(
  tx: Database | Tx,
  profileId: string,
): Promise<bigint> {
  const { rows } = await tx.execute<{ moving: string }>(
    sql`SELECT ${onOldAccountSql(profileId)}::text AS moving`,
  );
  return BigInt(rows[0]?.moving ?? '0');
}

/** What they could withdraw as they moved: still theirs, and on the old account. Once per move. */
export async function bookOldBalance(
  tx: Tx,
  i: { profileId: string; amountMinor: bigint; key: string },
): Promise<void> {
  await postLedgerTransaction(tx, {
    operationType: 'collect_move',
    operationKey: `collect_move.${i.key}`,
    currency: 'NGN',
    traceId: activeTraceId(),
    lines: buildOldBalancePosting(i),
  });
}

/** The account they moved from, if money was ever on it: the archived one still asked what it holds. */
const movedFrom = (profileId: string, provider?: string) =>
  and(
    eq(paymentAccountArchive.profileId, profileId),
    isNotNull(paymentAccountArchive.nextSweepAt),
    provider ? eq(paymentAccountArchive.provider, provider) : undefined,
  );

/**
 * A tip whose checkout was opened before its owner moved, paid after: the partner put it on the old
 * account, so it is theirs there, and the account is asked again. Called with the payment's posting, in
 * its transaction. The page's lock makes this and the move see each other: whichever is first, the tip is
 * in what moved or booked here, never both and never neither. Nothing for anyone who never moved.
 */
export async function bookOldAccountTip(
  tx: Tx,
  i: {
    profileId: string;
    provider: string;
    attemptId: string;
    amountMinor: bigint;
    now: Date;
  },
): Promise<void> {
  await tx
    .select({ id: profiles.id })
    .from(profiles)
    .where(eq(profiles.id, i.profileId))
    .for('key share');
  const [old] = await tx
    .update(paymentAccountArchive)
    .set({
      nextSweepAt: sql`LEAST(${paymentAccountArchive.nextSweepAt}, ${i.now.toISOString()}::timestamptz)`,
    })
    .where(movedFrom(i.profileId, i.provider))
    .returning({ id: paymentAccountArchive.id });
  if (!old || i.amountMinor <= 0n) return;
  await postLedgerTransaction(tx, {
    operationType: 'collect_move',
    operationKey: `collect_move_tip.${i.attemptId}`,
    currency: 'NGN',
    traceId: activeTraceId(),
    lines: buildOldBalancePosting(i),
  });
}

/**
 * A tip paid into the old account was refunded or charged back: the partner took it from there, so that
 * much of it isn't moving any more. What has left already can't be taken from it: the rest is theirs to
 * owe, as on any account. A sweep still on its way may have taken the same money; `finishOldSweep` puts
 * that right. Under the page's lock, with the reversal's posting.
 */
export async function takeBackOldBalance(
  tx: Tx,
  i: { profileId: string; amountMinor: bigint; reversalKey: string },
): Promise<void> {
  const left = await oldBalanceMinor(tx, i.profileId);
  const amountMinor = i.amountMinor < left ? i.amountMinor : left;
  if (amountMinor <= 0n) return;
  await postLedgerTransaction(tx, {
    operationType: 'collect_move',
    operationKey: `collect_move_${i.reversalKey}`,
    currency: 'NGN',
    traceId: activeTraceId(),
    lines: buildOldBalanceTakenBackPosting({
      profileId: i.profileId,
      amountMinor,
    }),
  });
}

/**
 * Every account of ours a tip may have been paid into: the one each owner has now, and the one a person
 * moved from with money on it (`old`). For matching what the partner tells us about a payment, never for
 * choosing where money goes.
 */
export const accountsEverTipped = (db: Database | Tx) =>
  unionAll(
    db
      .select({
        profileId: paymentAccounts.profileId,
        provider: paymentAccounts.provider,
        environment: paymentAccounts.environment,
        reference: paymentAccounts.providerAccountReference,
        feeCollector: paymentAccounts.feeCollector,
        old: sql<boolean>`false`.as('old'),
      })
      .from(paymentAccounts),
    db
      .select({
        profileId: paymentAccountArchive.profileId,
        provider: paymentAccountArchive.provider,
        environment: paymentAccountArchive.environment,
        reference: paymentAccountArchive.providerAccountReference,
        // Only an account tips were taken on is kept this way, and TipMe takes its fee on each of them.
        feeCollector: sql<
          typeof paymentAccounts.$inferSelect.feeCollector
        >`'platform'`.as('fee_collector'),
        old: sql<boolean>`true`.as('old'),
      })
      .from(paymentAccountArchive)
      .where(isNotNull(paymentAccountArchive.nextSweepAt)),
  ).as('tipped_account');

/** Whose old account this is, when money was on it as they moved; null for any other. */
export async function movedAccountOwner(
  db: Database | Tx,
  i: { provider: string; environment: 'sandbox' | 'live'; reference: string },
): Promise<string | null> {
  const [row] = await db
    .select({ profileId: paymentAccountArchive.profileId })
    .from(paymentAccountArchive)
    .where(
      and(
        eq(paymentAccountArchive.provider, i.provider),
        eq(paymentAccountArchive.environment, i.environment),
        eq(paymentAccountArchive.providerAccountReference, i.reference),
        isNotNull(paymentAccountArchive.nextSweepAt),
      ),
    );
  return row?.profileId ?? null;
}

/** The account a tip was paid into, when its owner has moved from it since; null for any other tip. */
export async function movedAccountOfTip(
  db: Database | Tx,
  i: { provider: string; environment: 'sandbox' | 'live'; tipId: string },
): Promise<string | null> {
  const [row] = await db
    .select({ reference: paymentAccountArchive.providerAccountReference })
    .from(tips)
    .innerJoin(paymentIntents, eq(paymentIntents.id, tips.intentId))
    .innerJoin(tipQuotes, eq(tipQuotes.id, paymentIntents.quoteId))
    .innerJoin(
      paymentAccountArchive,
      eq(paymentAccountArchive.profileId, tips.profileId),
    )
    .where(
      and(
        eq(tips.id, i.tipId),
        eq(tipQuotes.collectionMode, 'direct'),
        eq(paymentAccountArchive.provider, i.provider),
        eq(paymentAccountArchive.environment, i.environment),
        isNotNull(paymentAccountArchive.nextSweepAt),
      ),
    );
  return row?.reference ?? null;
}

/** The partner said something about an old account (a payout, its status): ask it again at the next run. */
export async function askOldAccountNow(
  db: Database | Tx,
  i: {
    provider: string;
    environment: 'sandbox' | 'live';
    reference: string;
    now: Date;
  },
): Promise<boolean> {
  const asked = await db
    .update(paymentAccountArchive)
    .set({
      nextSweepAt: sql`LEAST(${paymentAccountArchive.nextSweepAt}, ${i.now.toISOString()}::timestamptz)`,
    })
    .where(
      and(
        eq(paymentAccountArchive.provider, i.provider),
        eq(paymentAccountArchive.environment, i.environment),
        eq(paymentAccountArchive.providerAccountReference, i.reference),
        isNotNull(paymentAccountArchive.nextSweepAt),
      ),
    )
    .returning({ id: paymentAccountArchive.id });
  return asked.length > 0;
}

/** When an old account is next asked what it can send. */
export async function askOldAccountAt(
  tx: Database | Tx,
  archiveId: string,
  at: Date,
): Promise<void> {
  await tx
    .update(paymentAccountArchive)
    .set({ nextSweepAt: at })
    .where(eq(paymentAccountArchive.id, archiveId));
}

/**
 * The partner has moved it: on TipMe's account, held for them, with the one transfer on to their new account
 * waiting. In the transaction that marks the sweep paid, under the page's lock, so once. When a refund
 * was booked against the old account while this was on its way, the same money was counted out twice; what
 * the account is then short of is owed by them, not missing from it.
 */
export async function finishOldSweep(
  tx: Tx,
  sweep: {
    id: string;
    profileId: string;
    movedAccountId: string;
    amountMinor: bigint;
    provider: string;
    environment: 'sandbox' | 'live';
    now: Date;
  },
): Promise<void> {
  const { profileId, now } = sweep;
  await postLedgerTransaction(tx, {
    operationType: 'collect_transfer',
    operationKey: `collect_transfer.${sweep.id}`,
    currency: 'NGN',
    traceId: null,
    lines: buildOldBalanceSweptPosting(sweep),
  });
  const left = await oldBalanceMinor(tx, profileId);
  if (left < 0n)
    await postLedgerTransaction(tx, {
      operationType: 'collect_move',
      operationKey: `collect_move_short.${sweep.id}`,
      currency: 'NGN',
      traceId: null,
      lines: buildOldBalancePosting({ profileId, amountMinor: -left }),
    });
  await tx.insert(collectTransfers).values({
    id: newId(),
    kind: 'moved',
    profileId,
    movedAccountId: sweep.movedAccountId,
    sweepId: sweep.id,
    provider: sweep.provider,
    environment: sweep.environment,
    amountMinor: sweep.amountMinor,
    currency: 'NGN',
    status: 'waiting',
    idempotencyKey: `tipme-collect-moved-${sweep.id}`,
    // Theirs already, and waited out on the old account: no wait, and no allowance used.
    nextTryAt: now,
    createdAt: now,
    updatedAt: now,
  });
}
