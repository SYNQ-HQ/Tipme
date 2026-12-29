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

/**
 * Dollars given back to the supporter (USD). What the tip still held pays for them; `absorbedMinor`
 * (more than that went back) and a fee the refund carries are TipMe's expense.
 */
export function buildDollarRefundPosting(input: {
  refundedMinor: bigint;
  absorbedMinor?: bigint;
  refundFeeMinor?: bigint;
}): LedgerLine[] {
  const { refundedMinor } = input;
  const absorbed = input.absorbedMinor ?? 0n;
  const fee = input.refundFeeMinor ?? 0n;
  if (
    refundedMinor <= 0n ||
    absorbed < 0n ||
    absorbed > refundedMinor ||
    fee < 0n
  )
    throw new RangeError('refund out of range');
  return posted([
    own('currency_exchange', 'debit', refundedMinor - absorbed),
    own('refund_loss_expense', 'debit', absorbed),
    own('provider_fee_expense', 'debit', fee),
    own('platform_clearing', 'credit', refundedMinor + fee),
  ]);
}

/**
 * Naira promised for dollars that went back (NGN). The creator gives back `netMinor`: before the exchange
 * no naira ever arrived, so it only stops being owed; after it the naira is TipMe's, against the dollars
 * it paid. TipMe bears `borneMinor`, as `expense`.
 */
const givenBack = (
  i: { netMinor: bigint; profileId: string; exchanged: boolean },
  borneMinor: bigint,
  expense: 'refund_loss_expense' | 'dispute_loss_expense',
): LedgerLine[] =>
  posted([
    theirs('recipient_payable', 'debit', i.netMinor, i.profileId),
    theirs(
      i.exchanged ? 'held_for_recipients' : 'awaiting_exchange',
      'credit',
      i.netMinor,
      i.profileId,
    ),
    own('platform_clearing', 'debit', i.exchanged ? i.netMinor : 0n),
    own(expense, 'debit', borneMinor),
    own(
      'currency_exchange',
      'credit',
      borneMinor + (i.exchanged ? i.netMinor : 0n),
    ),
  ]);

/** The naira side of a refund. `absorbedMinor`: what couldn't be taken back from the creator. */
export function buildDollarTipRefundPosting(input: {
  netMinor: bigint;
  absorbedMinor?: bigint;
  profileId: string;
  exchanged: boolean;
}): LedgerLine[] {
  const absorbed = input.absorbedMinor ?? 0n;
  if (input.netMinor < 0n || absorbed < 0n || input.netMinor + absorbed === 0n)
    throw new RangeError('refund out of range');
  return givenBack(input, absorbed, 'refund_loss_expense');
}

/**
 * What a lost dispute undoes of a tip, at most what is left of it: its dollars (rounded down) and the
 * naira promised for them (rounded up, so the creator's part, rounded up too, always fits in it).
 */
export function dollarLoss(input: {
  disputedMinor: bigint;
  tipMinor: bigint;
  totalMinor: bigint;
  nairaTipMinor: bigint;
  /** Of the tip, not given back yet: cents, and the kobo promised for them. */
  left: { dollarsMinor: bigint; promisedMinor: bigint };
}): { dollarsMinor: bigint; promisedMinor: bigint } {
  const { disputedMinor, tipMinor, totalMinor, nairaTipMinor, left } = input;
  if (disputedMinor <= 0n || tipMinor <= 0n || totalMinor < tipMinor)
    throw new RangeError('dispute out of range');
  const dollars = (tipMinor * disputedMinor) / totalMinor;
  // Every dollar gone: so is all that was promised for them, roundings included.
  if (dollars >= left.dollarsMinor)
    return {
      dollarsMinor: left.dollarsMinor,
      promisedMinor: left.promisedMinor,
    };
  const promised =
    (nairaTipMinor * disputedMinor + totalMinor - 1n) / totalMinor;
  return {
    dollarsMinor: dollars,
    promisedMinor:
      promised < left.promisedMinor ? promised : left.promisedMinor,
  };
}

/**
 * A lost dispute. The disputed dollars left TipMe's balance: what the tip still held pays for its part,
 * and TipMe bears the rest (the card fee). In naira the creator gives back `netMinor` of what was
 * promised for those dollars, and TipMe bears its own fee and whatever they could not give back. `ngn`
 * is empty when nothing of the tip was left.
 */
export function buildDollarLossPostings(input: {
  disputedMinor: bigint;
  dollarsMinor: bigint;
  promisedMinor: bigint;
  netMinor: bigint;
  profileId: string;
  exchanged: boolean;
}): { usd: LedgerLine[]; ngn: LedgerLine[] } {
  const { disputedMinor, dollarsMinor, promisedMinor, netMinor } = input;
  if (
    disputedMinor <= 0n ||
    dollarsMinor < 0n ||
    dollarsMinor > disputedMinor ||
    netMinor < 0n ||
    netMinor > promisedMinor
  )
    throw new RangeError('dispute loss out of range');
  return {
    usd: posted([
      own('currency_exchange', 'debit', dollarsMinor),
      own('dispute_loss_expense', 'debit', disputedMinor - dollarsMinor),
      own('platform_clearing', 'credit', disputedMinor),
    ]),
    ngn: givenBack(input, promisedMinor - netMinor, 'dispute_loss_expense'),
  };
}
