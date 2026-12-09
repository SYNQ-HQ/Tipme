import type { PlanFeePercents } from './fee-share.ts';

/** The browser's read of TipMe's live fee per plan (`usePlanFees`). */
export type PlanFeeRead =
  | { state: 'reading' }
  | { state: 'read'; fees: PlanFeePercents }
  | { state: 'failed' };

/**
 * Settings → Plan's fee sentence. Only fees actually read are stated (UI-01): while reading there is
 * no sentence (the caller holds the line's place), and a failed read names no percentage rather than
 * the coded defaults, which may no longer be what staff set.
 */
export function planFeeLine(read: PlanFeeRead, onPro: boolean): string | null {
  if (read.state === 'reading') return null;
  if (read.state === 'failed')
    return 'TipMe keeps a share of each tip, payment processing included.';
  const { freePercent, proPercent } = read.fees;
  return onPro
    ? `TipMe keeps ${proPercent}% of each tip while you’re on Pro, instead of ${freePercent}% on Free. Payment processing is included.`
    : `TipMe keeps ${freePercent}% of each tip on Free, payment processing included. On Pro it keeps ${proPercent}%.`;
}
