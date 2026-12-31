import type { MyTipDetail } from '@tipme/contracts';

/** What happened, by where the money stands. */
export const SENT: Record<MyTipDetail['state'], string> = {
  paid: 'tipped you',
  confirming: 'is tipping you',
  failed: 'tried to tip you',
  cancelled: 'started to tip you',
};
