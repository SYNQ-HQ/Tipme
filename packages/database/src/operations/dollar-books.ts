import {
  buildDollarExchangePostings,
  buildDollarPaymentPosting,
  buildDollarTipPosting,
} from '@tipme/domain';
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import {
  disputes,
  dollarExchanges,
  dollarExchangeTips,
  profiles,
  tipDollarPayments,
  tips,
} from '../schema.js';
import {
  scheduleCollectTransfer,
  sharePosition,
  takeUnsentShare,
} from './collect-transfers.js';
import { unsettledDisputeSql } from './dispute-state.js';
import type { DollarChargeRow } from './dollar-charge.js';
import {
  dollarTipState,
  exchangeableDollarTips,
  unfinishedDollarRefundSql,
} from './dollar-state.js';
import { guarded, OperationError } from './errors.js';
import { newId } from './ids.js';
import { postLedgerTransaction } from './ledger.js';

/*
 * Tips from abroad (ADR-0018), the books. A paid dollar tip posts its own money in USD and what is owed in
 * NGN. The creator's net waits in `awaiting_exchange` until its dollars are exchanged, always as whole
 * tips; only then is it held for them and its transfer scheduled.
 *
 * How an exchange is made is not decided, so nothing calls the two exchange operations yet and there is no
 * screen for them (ADR-0018).
 */

/** Called with the payment's proof, in its transaction and under the tip's lock. */
export async function bookDollarPayment(
  tx: Tx,
  i: {
    tipId: string;
    attemptId: string;
    profileId: string;
    charge: DollarChargeRow;
    /** Kobo, as quoted. */
    quote: {
      tipMinor: bigint;
      platformFeeMinor: bigint;
      providerFeeMinor: bigint;
      recipientNetMinor: bigint;
    };
    /** Cents the partner kept of the payment. */
    actualFeeMinor: bigint;
    provider: string;
    environment: 'sandbox' | 'live';
    chargeReference: string | null;
    paidAt: Date;
    traceId: string | null;
  },
): Promise<void> {
  const { tipId, traceId, charge, quote } = i;
  await postLedgerTransaction(tx, {
    operationType: 'payment',
    operationKey: `payment.${i.attemptId}`,
    currency: 'NGN',
    tipId,
    traceId,
    lines: buildDollarTipPosting({
      tipMinor: quote.tipMinor,
      platformFeeMinor: quote.platformFeeMinor,
      quotedProviderFeeMinor: quote.providerFeeMinor,
      recipientNetMinor: quote.recipientNetMinor,
      profileId: i.profileId,
    }),
  });
  await postLedgerTransaction(tx, {
    operationType: 'dollar_payment',
    operationKey: `payment.${i.attemptId}.usd`,
    currency: charge.currency,
    tipId,
    traceId,
    lines: buildDollarPaymentPosting({
      tipMinor: charge.tipMinor,
      cardFeeMinor: charge.cardFeeMinor,
      actualFeeMinor: i.actualFeeMinor,
    }),
  });
  await tx.insert(tipDollarPayments).values({
    tipId,
    attemptId: i.attemptId,
    provider: i.provider,
    environment: i.environment,
    chargeReference: i.chargeReference,
    feeMinor: i.actualFeeMinor,
    paidAt: i.paidAt,
  });
}

/**
 * A refund or dispute that began while the exchange was being made: the share it would have held is held
 * for it from the start, as `askCollectRefund` and `holdShare` hold one that exists.
 */
async function holdNewShare(tx: Tx, tipId: string, now: Date): Promise<void> {
  const [held] = (
    await tx.execute<{
      refund: boolean;
      dispute: boolean;
      closed: boolean;
    }>(sql`
      SELECT ${unfinishedDollarRefundSql(sql`${tipId}::uuid`)} AS refund,
             ${unsettledDisputeSql(sql`${tipId}::uuid`, { closed: 'ignored' })} AS dispute,
             ${unsettledDisputeSql(sql`${tipId}::uuid`, { closed: 'unsettled' })} AS closed`)
  ).rows;
  if (!held?.refund && !held?.closed) return;
  const position = await sharePosition(tx, tipId);
  if (position.state !== 'held')
    throw new Error('a share just scheduled is held');
  await takeUnsentShare(tx, {
    transferId: position.row.id,
    to: 'review',
    reviewReason: !held.refund && held.dispute ? 'dispute' : 'refund',
    now,
  });
  await tx
    .update(disputes)
    .set({ shareStep: 'held', updatedAt: now })
    .where(and(eq(disputes.tipId, tipId), isNull(disputes.settledAt)));
}

export interface DollarExchangeBatch {
  tips: {
    tipId: string;
    /** Cents it still holds: what it was charged for the tip, less any given back. */
    dollarsMinor: bigint;
    /** Kobo promised for them, and the creator's part of that. */
    promisedMinor: bigint;
    shareMinor: bigint;
  }[];
  dollarsMinor: bigint;
  promisedMinor: bigint;
}

const EXCHANGE_LIMIT = 200;
const total = <T>(rows: readonly T[], of: (row: T) => bigint) =>
  rows.reduce((sum, row) => sum + of(row), 0n);

/**
 * The oldest paid dollar tips not exchanged yet, and the exact dollars they hold: what to exchange next.
 * One with a refund or dispute not finished is left out, as its dollars may go back. Null with none.
 */
export function nextDollarExchange(
  db: Database,
  i: { provider: string; environment: 'sandbox' | 'live'; limit?: number },
): Promise<DollarExchangeBatch | null> {
  return guarded(async () => {
    const found = await exchangeableDollarTips(db, {
      provider: i.provider,
      environment: i.environment,
      limit: Math.min(i.limit ?? EXCHANGE_LIMIT, EXCHANGE_LIMIT),
    });
    if (found.length === 0) return null;
    return {
      tips: found.map((tip) => ({
        tipId: tip.tipId,
        dollarsMinor: tip.dollarsMinor,
        promisedMinor: tip.promisedMinor,
        shareMinor: tip.awaitingMinor,
      })),
      dollarsMinor: total(found, (tip) => tip.dollarsMinor),
      promisedMinor: total(found, (tip) => tip.promisedMinor),
    };
  });
}

/**
 * Books an exchange that was really made: these whole tips, these exact dollars, this naira. Once per
 * partner reference; the same one told again is a no-op, and told differently is refused. In one
 * transaction: both postings, and each creator's share scheduled by the usual rules from the moment of the
 * exchange. Refused (`INVALID_INPUT`, with a `detail`) when anything differs from what the tips hold.
 */
export function recordDollarExchange(
  db: Database,
  i: {
    provider: string;
    environment: 'sandbox' | 'live';
    /** The partner's own id for the exchange. */
    reference: string;
    tips: { tipId: string; dollarsMinor: bigint }[];
    dollarsMinor: bigint;
    nairaMinor: bigint;
    exchangedAt: Date;
    now: Date;
  },
): Promise<{ exchangeId: string; created: boolean }> {
  const refuse = (detail: string): never => {
    throw new OperationError('INVALID_INPUT', detail);
  };
  return guarded(() =>
    db.transaction(async (tx) => {
      const asked = new Map(i.tips.map((t) => [t.tipId, t.dollarsMinor]));
      if (asked.size === 0) refuse('empty');
      if (asked.size !== i.tips.length) refuse('same_tip_twice');
      if (i.tips.length > EXCHANGE_LIMIT) refuse('too_many');
      if (i.dollarsMinor <= 0n || i.nairaMinor <= 0n) refuse('amount');
      if (i.exchangedAt > i.now) refuse('time');
      if (total(i.tips, (t) => t.dollarsMinor) !== i.dollarsMinor)
        refuse('dollars_differ');
      // Exchanges are recorded one at a time, so two never wait on each other's tips and people.
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtextextended(${`dollar_exchange:${i.provider}`}, 0))`,
      );
      const [known] = await tx
        .select()
        .from(dollarExchanges)
        .where(
          and(
            eq(dollarExchanges.provider, i.provider),
            eq(dollarExchanges.reference, i.reference),
          ),
        );
      if (known) {
        const booked = await tx
          .select()
          .from(dollarExchangeTips)
          .where(eq(dollarExchangeTips.exchangeId, known.id));
        const same =
          known.environment === i.environment &&
          known.dollarsMinor === i.dollarsMinor &&
          known.nairaMinor === i.nairaMinor &&
          booked.length === asked.size &&
          booked.every((b) => asked.get(b.tipId) === b.dollarsMinor);
        if (!same) refuse('reference_used');
        return { exchangeId: known.id, created: false };
      }

      // Tips, then people, each in one order: a refund, a dispute and a withdrawal lock the same way.
      const ids = [...asked.keys()].sort();
      await tx
        .select({ id: tips.id })
        .from(tips)
        .where(inArray(tips.id, ids))
        .orderBy(tips.id)
        .for('update');
      const batch = [];
      for (const tipId of ids) {
        const tip = await dollarTipState(tx, tipId);
        if (!tip || tip.exchanged || tip.dollarsMinor <= 0n)
          return refuse('not_waiting');
        if (tip.provider !== i.provider || tip.environment !== i.environment)
          refuse('other_partner');
        if (tip.dollarsMinor !== asked.get(tipId)) refuse('dollars_differ');
        batch.push(tip);
      }
      await tx
        .select({ id: profiles.id })
        .from(profiles)
        .where(
          inArray(profiles.id, [...new Set(batch.map((t) => t.profileId))]),
        )
        .orderBy(profiles.id)
        .for('update');

      const promisedMinor = total(batch, (t) => t.promisedMinor);
      const shares = batch.filter((t) => t.awaitingMinor > 0n);
      const exchangeId = newId();
      await tx.insert(dollarExchanges).values({
        id: exchangeId,
        provider: i.provider,
        environment: i.environment,
        reference: i.reference,
        dollarsMinor: i.dollarsMinor,
        nairaMinor: i.nairaMinor,
        promisedMinor,
        exchangedAt: i.exchangedAt,
      });
      await tx.insert(dollarExchangeTips).values(
        batch.map((t) => ({
          tipId: t.tipId,
          exchangeId,
          dollarsMinor: t.dollarsMinor,
          promisedMinor: t.promisedMinor,
          shareMinor: t.awaitingMinor,
        })),
      );
      const { usd, ngn } = buildDollarExchangePostings({
        dollarsMinor: i.dollarsMinor,
        nairaMinor: i.nairaMinor,
        promisedMinor,
        shares: shares.map((t) => ({
          profileId: t.profileId,
          amountMinor: t.awaitingMinor,
        })),
      });
      const operationKey = `currency_exchange.${exchangeId}`;
      await postLedgerTransaction(tx, {
        operationType: 'currency_exchange',
        operationKey: `${operationKey}.usd`,
        currency: 'USD',
        traceId: null,
        lines: usd,
      });
      await postLedgerTransaction(tx, {
        operationType: 'currency_exchange',
        operationKey,
        currency: 'NGN',
        traceId: null,
        lines: ngn,
      });
      for (const share of shares) {
        await scheduleCollectTransfer(tx, {
          tipId: share.tipId,
          profileId: share.profileId,
          amountMinor: share.awaitingMinor,
          currency: 'NGN',
          provider: share.provider,
          chargeReference: share.chargeReference,
          settledAt: i.exchangedAt,
          environment: share.environment,
        });
        await holdNewShare(tx, share.tipId, i.now);
      }
      return { exchangeId, created: true };
    }),
  );
}
