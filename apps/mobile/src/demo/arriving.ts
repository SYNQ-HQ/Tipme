import type { MyTipDetail } from '@tipme/contracts';
import recorded from './data/tips.json';

/** The demo's own live tip: it comes in a little while after Home opens, so the moment can be seen. */
export const ARRIVES_AFTER_MS = 9_000;
const TIP_ID = '01a2afd1-0000-7000-8000-000000000001';
const MODEL = Object.values(recorded.details)[0] as unknown as MyTipDetail;
let at: string | null = null;

export const hasArrived = (): boolean => at !== null;
/** True when it came now; false when it had already come in this visit to the demo. */
export function tipArrives(now = new Date()): boolean {
  if (at) return false;
  at = now.toISOString();
  return true;
}
export function forgetArrival(): void {
  at = null;
}
/** What it adds to every total, in kobo. */
export const arrivedNetMinor = (): bigint => (at ? 485_000n : 0n);
export const arrivedRow = () =>
  at && {
    tipId: TIP_ID,
    at,
    supporterLabel: 'Halima',
    hasMessage: true,
    note: 'For the bridal look on Saturday. Everyone asked who did it.',
    grossMinor: '500000',
    netMinor: '485000',
    state: 'paid' as const,
  };
export const arrivedDetail = (): MyTipDetail | null =>
  at
    ? {
        ...MODEL,
        tipId: TIP_ID,
        at,
        supporterLabel: 'Halima',
        message: 'For the bridal look on Saturday. Everyone asked who did it.',
        grossMinor: '500000',
        platformFeeMinor: '7500',
        providerFeeMinor: '7500',
        netMinor: '485000',
      }
    : null;
