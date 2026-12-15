import { formatNaira } from './demo-amount.ts';

// The poster Plan's decisions (the Giving board's G12, 15 Dec 2026), pure so node --test reads
// them. Relative imports only.

/**
 * The price, big (board .gbig with its ₦ apart): the figure as today's money face writes it, and
 * the whole price's length, which sizes the type so it never runs wider than its column. The price
 * is staff's, read from the server; it is never written here.
 */
export function priceParts(priceMinor: string): {
  figure: string;
  length: number;
} {
  const naira = formatNaira(priceMinor);
  return { figure: naira.replace(/^₦/, ''), length: naira.length };
}
