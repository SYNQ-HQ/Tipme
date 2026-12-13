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
