/*
 * Slice 3's pure rules for Giving settlement (gift fee rates, limits, withdrawals). Slice 3 adds its
 * domain code here and nowhere else.
 */

/** The bounds a Giving gift fee may be set to, in basis points: 1.5% to 10% (the table holds the same). */
export const GIVING_FEE_BPS_MIN = 150n;
export const GIVING_FEE_BPS_MAX = 1000n;

/** null when `bps` is a Giving gift fee that may be set (150 to 1000); else the reason, in staff words. */
export function givingFeeBpsProblem(bps: bigint): string | null {
  if (bps < GIVING_FEE_BPS_MIN || bps > GIVING_FEE_BPS_MAX)
    return 'A Giving fee must be between 1.5% and 10%';
  return null;
}
