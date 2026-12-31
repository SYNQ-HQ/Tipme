import type { DollarCharge } from '@tipme/contracts';

// Tips from abroad (ADR-0018): the one place the web writes and reads dollars. Always from cents, in
// whole numbers; what a card is charged and what it costs are the server's to say.

/** The currency an amount on a public page is in. Creators only ever see naira. */
export type TipCurrency = 'NGN' | 'USD';

// The web app targets ES2017 (no BigInt literals).
const HUNDRED = BigInt(100);

/** $10, or $11.16 when there are cents, from cents. */
export function formatDollars(minor: string | number | bigint): string {
  const value = BigInt(minor);
  const negative = value < BigInt(0);
  const abs = negative ? -value : value;
  const cents = Number(abs % HUNDRED);
  const whole = new Intl.NumberFormat('en-US').format(abs / HUNDRED);
  return `${negative ? '−' : ''}$${whole}${cents ? `.${String(cents).padStart(2, '0')}` : ''}`;
}

/** "a $1.16 fee", "an $8 fee": the word before an amount, as it is read out. */
export const aDollars = (minor: string): 'a' | 'an' =>
  /^\$(?:8|1[18](?!\d))/.test(formatDollars(minor)) ? 'an' : 'a';

/** Typed dollars ("15", "$1,234.50") as cents, or null when it isn't written as an amount. */
export function dollarsToCents(typed: string): string | null {
  const match = /^\$?(\d{1,3}(?:,\d{3})+|\d{1,10})(?:\.(\d{1,2}))?$/.exec(
    typed.trim(),
  );
  if (!match) return null;
  const digits = `${match[1]!.replaceAll(',', '')}${(match[2] ?? '').padEnd(2, '0')}`;
  return String(BigInt(digits));
}

/** Cents as the plain figure a field takes: "5", "0.43". */
export const centsToDollars = (minor: string): string =>
  formatDollars(minor).replace(/[$,]/g, '');

/**
 * Whether a quote charges exactly the dollars the button says, and nothing but the tip and its card
 * fee. If the server ever disagrees, nothing is started.
 */
export const quotedInDollars = (
  charge: DollarCharge | undefined,
  tipMinor: number,
): boolean =>
  charge?.currency === 'USD' &&
  charge.tipMinor === String(tipMinor) &&
  BigInt(charge.tipMinor) + BigInt(charge.cardFeeMinor) ===
    BigInt(charge.totalMinor);
