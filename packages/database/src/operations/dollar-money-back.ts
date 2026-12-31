import {
  buildDollarLossPostings,
  buildDollarRefundPosting,
  buildDollarTipRefundPosting,
  dollarLoss,
  dollarRefund,
} from '@tipme/domain';
import { and, eq } from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import {
  ledgerTransactions,
  paymentIntents,
  tipDollarCharges,
  tipDollarPayments,
  tipQuotes,
  tips,
} from '../schema.js';
import type { DollarChargeRow } from './dollar-charge.js';
import { dollarsOf } from './dollar-charge.js';
import { dollarTipState, type DollarTipState } from './dollar-state.js';
import { activeTraceId } from './ids.js';
import { postLedgerTransaction } from './ledger.js';

/*
 * Tips from abroad (ADR-0018), money back. The partner takes or returns dollars; the creator only ever
 * gives back naira, at most their own share, and TipMe bears the rest. Each is two postings, one a
 * currency: the naira one under the key a naira tip's would have, the dollar one under the same key and
 * `.usd`. How the creator's part is found (held, moved, gone) is the refund's and the dispute's own work.
 */

/** What a paid dollar tip was charged and quoted: cents in `charge`, kobo in the rest. */
export interface PaidDollars {
  charge: DollarChargeRow;
  chargeReference: string | null;
  tipMinor: bigint;
  netMinor: bigint;
  /** Cents a refund gives back: the tip less TipMe's fee. */
  refundMinor: bigint;
}

/** Null for a naira tip, and for a dollar one not paid. */
export async function paidDollars(
  db: Database | Tx,
  tipId: string,
): Promise<PaidDollars | null> {
  const [row] = await db
    .select({
      charge: tipDollarCharges,
      chargeReference: tipDollarPayments.chargeReference,
      tipMinor: tipQuotes.tipMinor,
      netMinor: tipQuotes.recipientNetMinor,
    })
    .from(tipDollarPayments)
    .innerJoin(tips, eq(tips.id, tipDollarPayments.tipId))
    .innerJoin(paymentIntents, eq(paymentIntents.id, tips.intentId))
    .innerJoin(tipQuotes, eq(tipQuotes.id, paymentIntents.quoteId))
    .innerJoin(tipDollarCharges, eq(tipDollarCharges.quoteId, tipQuotes.id))
    .where(eq(tipDollarPayments.tipId, tipId));
  const charge = row ? dollarsOf(row.charge) : null;
  if (!row || !charge) return null;
  return {
    charge,
    chargeReference: row.chargeReference,
    tipMinor: row.tipMinor,
    netMinor: row.netMinor,
    refundMinor: dollarRefund({
      tipMinor: charge.tipMinor,
      netMinor: row.netMinor,
      nairaTipMinor: row.tipMinor,
    }),
  };
}

async function stateFor(tx: Tx, tipId: string): Promise<DollarTipState> {
  const state = await dollarTipState(tx, tipId);
  if (!state) throw new Error('a dollar tip has its payment posting');
  return state;
}

/** The naira posting it takes back, as every reversal names. */
async function nairaPayment(tx: Tx, tipId: string): Promise<string> {
  const [payment] = await tx
    .select({ id: ledgerTransactions.id })
    .from(ledgerTransactions)
    .where(
      and(
        eq(ledgerTransactions.tipId, tipId),
        eq(ledgerTransactions.operationType, 'payment'),
      ),
    );
  if (!payment) throw new Error('a dollar tip has its payment posting');
  return payment.id;
}

/**
 * A paid refund. `netMinor` came back from the creator, `absorbedMinor` could not (both kobo). More cents
 * than TipMe asked for are its own loss. With neither naira part the tip's money had already gone back
 * another way (a lost dispute): all of it is TipMe's loss, in dollars only.
 */
export async function postDollarRefund(
  tx: Tx,
  i: {
    refundId: string;
    tipId: string;
    refundedMinor: bigint;
    refundFeeMinor: bigint;
    netMinor: bigint;
    absorbedMinor: bigint;
  },
): Promise<void> {
  const paid = await paidDollars(tx, i.tipId);
  if (!paid) throw new Error('not a paid dollar tip');
  const state = await stateFor(tx, i.tipId);
  const operationKey = `collect_refund.${i.refundId}`;
  const traceId = activeTraceId();
  const back = i.netMinor + i.absorbedMinor > 0n;
  const fromTip = back
    ? [i.refundedMinor, paid.refundMinor, state.dollarsMinor].reduce((a, b) =>
        b < a ? b : a,
      )
    : 0n;
  if (back)
    await postLedgerTransaction(tx, {
      operationType: 'reversal',
      operationKey,
      currency: 'NGN',
      tipId: i.tipId,
      reversesTransactionId: await nairaPayment(tx, i.tipId),
      traceId,
      lines: buildDollarTipRefundPosting({
        netMinor: i.netMinor,
        absorbedMinor: i.absorbedMinor,
        profileId: state.profileId,
        exchanged: state.exchanged,
      }),
    });
  await postLedgerTransaction(tx, {
    operationType: 'dollar_reversal',
    operationKey: `${operationKey}.usd`,
    currency: 'USD',
    tipId: i.tipId,
    traceId,
    lines: buildDollarRefundPosting({
      refundedMinor: i.refundedMinor,
      absorbedMinor: i.refundedMinor - fromTip,
      refundFeeMinor: i.refundFeeMinor,
    }),
  });
}

/** A lost dispute of `disputedMinor` cents. `netMinor`: the kobo that came back from the creator. */
export async function postDollarLoss(
  tx: Tx,
  i: {
    disputeId: string;
    tipId: string;
    disputedMinor: bigint;
    netMinor: bigint;
  },
): Promise<void> {
  const paid = await paidDollars(tx, i.tipId);
  if (!paid) throw new Error('not a paid dollar tip');
  const state = await stateFor(tx, i.tipId);
  const loss = dollarLoss({
    disputedMinor: i.disputedMinor,
    tipMinor: paid.charge.tipMinor,
    totalMinor: paid.charge.totalMinor,
    nairaTipMinor: paid.tipMinor,
    left: state,
  });
  const { usd, ngn } = buildDollarLossPostings({
    disputedMinor: i.disputedMinor,
    dollarsMinor: loss.dollarsMinor,
    promisedMinor: loss.promisedMinor,
    netMinor: i.netMinor,
    profileId: state.profileId,
    exchanged: state.exchanged,
  });
  const operationKey = `dispute_loss.${i.disputeId}`;
  if (ngn.length > 0)
    await postLedgerTransaction(tx, {
      operationType: 'reversal',
      operationKey,
      currency: 'NGN',
      tipId: i.tipId,
      reversesTransactionId: await nairaPayment(tx, i.tipId),
      traceId: null,
      lines: ngn,
    });
  await postLedgerTransaction(tx, {
    operationType: 'dollar_reversal',
    operationKey: `${operationKey}.usd`,
    currency: 'USD',
    tipId: i.tipId,
    traceId: null,
    lines: usd,
  });
}
