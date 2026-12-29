import type { MyTipDetail } from '@tipme/contracts';
import recorded from './data/tips.json';
import { signal } from './stream';

/** One more tip than was recorded, for a test that wants one to come in while the app is open. */
const TIP_ID = '01a2afd1-0000-7000-8000-000000000001';
const MODEL = Object.values(recorded.details)[0] as unknown as MyTipDetail;
let at: string | null = null;

export const hasArrived = (): boolean => at !== null;
/** It comes in, and every open app is told as the server tells it: by signals, which it answers with a read. */
export function tipArrives(now = new Date()): void {
  at = now.toISOString();
  signal(
    'tips.changed',
    'payments.changed',
    // The balance it went into is what can be withdrawn.
    'withdrawals.changed',
    'notifications.changed',
  );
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
