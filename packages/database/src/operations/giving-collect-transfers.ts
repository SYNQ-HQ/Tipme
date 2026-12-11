import type { Tx } from '../client.js';

/**
 * Schedules what a booked You collect gift owes its organisation (§5.2). Called on every collect
 * booking, repeats included, so a body must be idempotent per gift.
 * SEAM(slice 3): slice 3 replaces this body. Until then nothing is scheduled.
 */
/* eslint-disable @typescript-eslint/no-unused-vars -- a stub: the slice that fills it in reads the gift */
export async function scheduleGiftTransfer(
  _tx: Tx,
  _gift: {
    id: string;
    organisationId: string;
    organisationMinor: bigint;
    currency: string;
  },
): Promise<void> {
  return;
}
