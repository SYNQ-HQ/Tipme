import { bpsToPercent } from '../fee-percent.ts';

// Giving slice 3a, Task 4: staff words for the Giving fee, limit and money screens. Pure, so the
// wording is unit tested away from the pages.

/** Basis points (a number, a bigint or the API's digit string) as staff read them: 250 → "2.5%". */
export function bpsAsPercent(bps: number | bigint | string): string {
  return bpsToPercent(Number(bps));
}

/** An organisation's own fee, or "Plan rate" when it pays the Free or Pro rate. */
export function feeInForceWords(fee: { customBps: string | null }): string {
  return fee.customBps === null
    ? 'Plan rate'
    : `${bpsAsPercent(fee.customBps)} (its own fee)`;
}

/** The release wait a gift settling now would get. */
export function waitWords(hours: number): string {
  if (hours <= 0) return 'No wait';
  return hours === 1 ? '1 hour' : `${hours} hours`;
}
