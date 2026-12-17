// The old price on the staff Prices screen (owner, 13 Dec 2026): shown struck through next to the
// Pro or Business Pro price. Optional; whole naira, above the new price, at most ₦1,000,000. The
// server checks the same rule (oldPriceProblem); this only says it before asking. Relative imports
// only: node --test reads this file.

const HUNDRED = BigInt(100);
/** ₦1,000,000, the largest price (PRO_PRICE_MAX_MINOR). */
const MAX_MINOR = BigInt(100_000_000);

export type OldPriceInput =
  { ok: true; oldMinor: bigint | null } | { ok: false; message: string };

/** What staff typed, as kobo, or why not. Empty is no old price. */
export function oldPriceFromInput(
  text: string,
  priceMinor: bigint,
): OldPriceInput {
  const plain = text.trim().replace(/^₦/, '').replace(/,/g, '').trim();
  if (plain === '') return { ok: true, oldMinor: null };
  if (!/^[1-9][0-9]{0,6}$/.test(plain))
    return {
      ok: false,
      message:
        'Check the old price: whole naira, up to ₦1,000,000, or leave it empty.',
    };
  const oldMinor = BigInt(plain) * HUNDRED;
  if (oldMinor > MAX_MINOR)
    return {
      ok: false,
      message:
        'Check the old price: whole naira, up to ₦1,000,000, or leave it empty.',
    };
  if (oldMinor <= priceMinor)
    return {
      ok: false,
      message: 'The old price must be more than the new price.',
    };
  return { ok: true, oldMinor };
}

/** "₦5,000": whole naira, as the Prices screen writes them. */
const naira = (minor: bigint) =>
  `₦${(minor / HUNDRED).toLocaleString('en-NG')}`;

const minorOrNull = (value: string | null | undefined): bigint | null =>
  value ? BigInt(value) : null;

/** What a history row says beside its price. */
export interface PriceRowNotes {
  /** The price it replaced, only when the price itself moved. */
  was: bigint | null;
  /** The old price this row shows, or that it took one away. */
  old: { kind: 'shows'; minor: bigint } | { kind: 'removed' } | null;
}

/**
 * A history row's notes against the row before it (same plan): "was ₦X" only when the price moved,
 * so a change of the old price alone never reads "₦3,000 · was ₦3,000".
 */
export function priceRowNotes(
  row: { amountMinor: string; oldAmountMinor?: string | null },
  before: { amountMinor: string; oldAmountMinor?: string | null } | null,
): PriceRowNotes {
  const amount = BigInt(row.amountMinor);
  const beforeAmount = before ? BigInt(before.amountMinor) : null;
  const old = minorOrNull(row.oldAmountMinor);
  return {
    was: beforeAmount !== null && beforeAmount !== amount ? beforeAmount : null,
    old:
      old !== null
        ? { kind: 'shows', minor: old }
        : minorOrNull(before?.oldAmountMinor) !== null
          ? { kind: 'removed' }
          : null,
  };
}

/** The outcome line after a change: a new price, or the same price with its old price changed. */
export function changedWords(
  title: string,
  priceMinor: bigint,
  oldMinor: bigint | null,
  livePriceMinor: bigint | null,
): string {
  if (priceMinor !== livePriceMinor)
    return `The ${title} price is now ${naira(priceMinor)} a month for new months${
      oldMinor !== null ? `, with ${naira(oldMinor)} shown struck through` : ''
    }.`;
  return oldMinor !== null
    ? `The ${title} price stays ${naira(priceMinor)} a month; it now shows ${naira(oldMinor)} struck through.`
    : `The ${title} price stays ${naira(priceMinor)} a month; it no longer shows an old price.`;
}
