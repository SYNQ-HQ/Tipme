import type { DollarCharge } from '@tipme/contracts';
import type { tipDollarCharges } from '../schema.js';

/** What a tip from abroad's card is charged (ADR-0018). Every amount in cents. */
export interface DollarChargeRow {
  currency: 'USD';
  tipMinor: bigint;
  cardFeeMinor: bigint;
  totalMinor: bigint;
}

/** A stored charge, from a left join: null on a naira tip. */
export function dollarsOf(
  row: Pick<
    typeof tipDollarCharges.$inferSelect,
    'tipMinor' | 'cardFeeMinor' | 'totalMinor'
  > | null,
): DollarChargeRow | null {
  return row
    ? {
        currency: 'USD',
        tipMinor: row.tipMinor,
        cardFeeMinor: row.cardFeeMinor,
        totalMinor: row.totalMinor,
      }
    : null;
}

/** "$9.50": cents as staff read them. */
export const dollarsText = (minor: bigint): string =>
  `$${minor / 100n}.${String(minor % 100n).padStart(2, '0')}`;

/** The same as the wire shows it. */
export const dollarChargeView = (charge: DollarChargeRow): DollarCharge => ({
  currency: charge.currency,
  tipMinor: charge.tipMinor.toString(),
  cardFeeMinor: charge.cardFeeMinor.toString(),
  totalMinor: charge.totalMinor.toString(),
});
