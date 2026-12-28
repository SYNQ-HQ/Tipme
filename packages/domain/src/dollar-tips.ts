import type { LedgerLine } from './ledger.js';

/**
 * Tips from abroad (ADR-0018): the tip is owed in naira, the card is charged in dollars. Cents and
 * kobo never meet in one sum: every function here says which one it takes and gives back.
 */

/** The largest cushion staff may take off the partner's rate: 5%. */
export const DOLLAR_CUSHION_MAX_BPS = 500n;

/** The rate a tip is converted at: the partner's, less the cushion, in kobo for one dollar. */
export function rateAfterCushion(
  readingMinor: bigint,
  cushionBps: bigint,
): bigint {
  if (readingMinor <= 0n) throw new RangeError('a rate is positive');
  if (cushionBps < 0n || cushionBps > DOLLAR_CUSHION_MAX_BPS)
    throw new RangeError('cushion out of range');
  return (readingMinor * (10000n - cushionBps)) / 10000n;
}

/** What a tip in cents is worth in kobo: whole naira, rounded down. `rateMinor`: kobo for a dollar. */
export function dollarTipValue(tipMinor: bigint, rateMinor: bigint): bigint {
  if (tipMinor <= 0n) throw new RangeError('a tip is positive');
  if (rateMinor <= 0n) throw new RangeError('a rate is positive');
  return ((tipMinor * rateMinor) / 10000n) * 100n;
}

/** What the partner takes from a dollar card payment: a share, rounded up, and a fixed part. */
export interface DollarCardCost {
  rateBps: bigint;
  fixedMinor: bigint;
}

/**
 * The card fee the supporter pays on top, in cents: the smallest that leaves the whole tip once the
 * partner has taken its cost from the total. `x − ceil(x × rate)` is `floor(x × (1 − rate))`, which
 * never falls as `x` grows, so the smallest total is one division, rounded up.
 */
export function dollarCardFee(tipMinor: bigint, cost: DollarCardCost): bigint {
  if (tipMinor <= 0n) throw new RangeError('a tip is positive');
  if (cost.rateBps < 0n || cost.rateBps >= 10000n || cost.fixedMinor < 0n)
    throw new RangeError('card cost out of range');
  const kept = 10000n - cost.rateBps;
  const needed = (tipMinor + cost.fixedMinor) * 10000n;
  return (needed + kept - 1n) / kept - tipMinor;
}

/** The amounts a page suggests, in cents. */
export function dollarAmounts(minMinor: bigint): [bigint, bigint, bigint] {
  if (minMinor <= 0n) throw new RangeError('the smallest tip is positive');
  return [minMinor, minMinor * 2n, minMinor * 5n];
}

/** What a refund gives back, in cents: the tip less TipMe's fee, rounded down. */
export function dollarRefund(input: {
  tipMinor: bigint;
  /** The creator's net and the tip, both in kobo, as quoted. */
  netMinor: bigint;
  nairaTipMinor: bigint;
}): bigint {
  const { tipMinor, netMinor, nairaTipMinor } = input;
  if (tipMinor <= 0n || netMinor <= 0n || netMinor > nairaTipMinor)
    throw new RangeError('refund out of range');
  return (tipMinor * netMinor) / nairaTipMinor;
}

/** The naira a dispute holds: the net × disputed cents ÷ total cents, rounded up, at most the net. */
export function dollarDisputeHold(input: {
  netMinor: bigint;
  disputedMinor: bigint;
  totalMinor: bigint;
}): bigint {
  const { netMinor, disputedMinor, totalMinor } = input;
  if (netMinor < 0n || disputedMinor <= 0n || totalMinor <= 0n)
    throw new RangeError('dispute out of range');
  const part = (netMinor * disputedMinor + totalMinor - 1n) / totalMinor;
  return part < netMinor ? part : netMinor;
}

const own = (
  account: LedgerLine['account'],
  side: LedgerLine['side'],
  amountMinor: bigint,
): LedgerLine => ({ account, side, amountMinor });
const theirs = (
  account: 'awaiting_exchange' | 'held_for_recipients' | 'recipient_payable',
  side: LedgerLine['side'],
  amountMinor: bigint,
  profileId: string,
): LedgerLine => {
  if (!profileId) throw new RangeError('a dollar tip goes to one person');
  return { account, side, amountMinor, profileId };
};
const posted = (lines: LedgerLine[]) => lines.filter((l) => l.amountMinor > 0n);
/** One line for an amount that can fall on either side: a debit when positive. */
const signed = (account: LedgerLine['account'], amountMinor: bigint) =>
  amountMinor < 0n
    ? own(account, 'credit', -amountMinor)
    : own(account, 'debit', amountMinor);

/** A paid dollar tip's own money (USD): TipMe owes the tip's dollars to the exchange. */
export function buildDollarPaymentPosting(input: {
  tipMinor: bigint;
  cardFeeMinor: bigint;
  actualFeeMinor: bigint;
}): LedgerLine[] {
  const { tipMinor, cardFeeMinor, actualFeeMinor } = input;
  const total = tipMinor + cardFeeMinor;
  if (tipMinor <= 0n || cardFeeMinor < 0n)
    throw new RangeError('dollar charge out of range');
  if (actualFeeMinor < 0n || actualFeeMinor > total)
    throw new RangeError('provider fee out of range');
  return posted([
    own('platform_clearing', 'debit', total - actualFeeMinor),
    own('provider_fee_expense', 'debit', actualFeeMinor),
    own('provider_fee_recovered', 'credit', cardFeeMinor),
    own('currency_exchange', 'credit', tipMinor),
  ]);
}

/**
 * The same tip as it is owed (NGN). The creator's net waits in `awaiting_exchange`, never in
 * `held_for_recipients`: that account is naira really at the partner.
 */
export function buildDollarTipPosting(input: {
  tipMinor: bigint;
  platformFeeMinor: bigint;
  quotedProviderFeeMinor: bigint;
  recipientNetMinor: bigint;
  profileId: string;
}): LedgerLine[] {
  const {
    tipMinor,
    platformFeeMinor,
    quotedProviderFeeMinor,
    recipientNetMinor,
    profileId,
  } = input;
  if (
    platformFeeMinor < 0n ||
    quotedProviderFeeMinor < 0n ||
    recipientNetMinor <= 0n ||
    tipMinor !== platformFeeMinor + quotedProviderFeeMinor + recipientNetMinor
  )
    throw new RangeError('fee breakdown does not add up to the tip');
  return posted([
    theirs('awaiting_exchange', 'debit', recipientNetMinor, profileId),
    own('currency_exchange', 'debit', tipMinor - recipientNetMinor),
    own('platform_fee_revenue', 'credit', platformFeeMinor),
    own('provider_fee_recovered', 'credit', quotedProviderFeeMinor),
    theirs('recipient_payable', 'credit', recipientNetMinor, profileId),
  ]);
}

/**
 * A batch of whole tips exchanged. The dollars leave; each creator's net becomes money really held;
 * the gap between the naira promised and the naira received is TipMe's gain or loss, never theirs.
 */
export function buildDollarExchangePostings(input: {
  dollarsMinor: bigint;
  nairaMinor: bigint;
  /** The naira the batch was quoted at, less any net already given back. */
  promisedMinor: bigint;
  /** What each tip still owes its creator. A refunded tip has none. */
  shares: readonly { profileId: string; amountMinor: bigint }[];
}): { usd: LedgerLine[]; ngn: LedgerLine[] } {
  const { dollarsMinor, nairaMinor, promisedMinor, shares } = input;
  if (dollarsMinor <= 0n || nairaMinor <= 0n)
    throw new RangeError('an exchange has dollars and naira');
  let nets = 0n;
  const people = new Map<string, bigint>();
  for (const { profileId, amountMinor } of shares) {
    if (amountMinor <= 0n) throw new RangeError('a share is positive');
    nets += amountMinor;
    people.set(profileId, (people.get(profileId) ?? 0n) + amountMinor);
  }
  if (promisedMinor < nets)
    throw new RangeError('the shares are more than was promised');
  const each = [...people];
  return {
    usd: [
      own('currency_exchange', 'debit', dollarsMinor),
      own('platform_clearing', 'credit', dollarsMinor),
    ],
    ngn: posted([
      ...each.map(([id, minor]) =>
        theirs('held_for_recipients', 'debit', minor, id),
      ),
      ...each.map(([id, minor]) =>
        theirs('awaiting_exchange', 'credit', minor, id),
      ),
      own('currency_exchange', 'credit', promisedMinor - nets),
      signed('platform_clearing', nairaMinor - nets),
      signed('exchange_difference', promisedMinor - nairaMinor),
    ]),
  };
}

/** Dollars given back to the supporter (USD). A fee the refund carries is TipMe's expense. */
export function buildDollarRefundPosting(input: {
  refundedMinor: bigint;
  refundFeeMinor?: bigint;
}): LedgerLine[] {
  const fee = input.refundFeeMinor ?? 0n;
  if (input.refundedMinor <= 0n || fee < 0n)
    throw new RangeError('refund out of range');
  return posted([
    own('currency_exchange', 'debit', input.refundedMinor),
    own('provider_fee_expense', 'debit', fee),
    own('platform_clearing', 'credit', input.refundedMinor + fee),
  ]);
}

/**
 * The creator's side of a refund (NGN). Before the exchange no naira ever arrived, so the net only
 * stops being owed. After it the naira is TipMe's, against the dollars it paid back.
 */
export function buildDollarTipRefundPosting(input: {
  netMinor: bigint;
  profileId: string;
  exchanged: boolean;
}): LedgerLine[] {
  const { netMinor, profileId, exchanged } = input;
  if (netMinor <= 0n) throw new RangeError('refund out of range');
  return [
    theirs('recipient_payable', 'debit', netMinor, profileId),
    ...(exchanged
      ? [
          theirs('held_for_recipients', 'credit', netMinor, profileId),
          own('platform_clearing', 'debit', netMinor),
          own('currency_exchange', 'credit', netMinor),
        ]
      : [theirs('awaiting_exchange', 'credit', netMinor, profileId)]),
  ];
}
