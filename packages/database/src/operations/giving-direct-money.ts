import type { Tx } from '../client.js';

/**
 * A direct gift's posting (§5.1): the gift is charged on the organisation's own account, so TipMe
 * books only its platform fee. Called by `bookGiftPayment` for a gift whose own route is `direct`.
 * SEAM(slice 2): slice 2 replaces this body. Until then a direct gift books nothing, as today.
 * `booked` says the gift's posting exists.
 */
/* eslint-disable @typescript-eslint/no-unused-vars -- a stub: the slice that fills it in reads every argument */
export async function bookDirectGift(
  _tx: Tx,
  _gift: {
    id: string;
    organisationId: string;
    amountMinor: bigint;
    currency: string;
    feeMinor: bigint | null;
    organisationMinor: bigint | null;
  },
  _actualProviderFeeMinor: bigint,
): Promise<{ booked: boolean }> {
  return { booked: false };
}
