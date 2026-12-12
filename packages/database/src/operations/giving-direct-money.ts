import { buildGiftDirectPosting } from '@tipme/domain';
import type { Tx } from '../client.js';
import { postLedgerTransaction } from './ledger.js';

/**
 * A direct gift's posting (§5.1): the gift is charged on the organisation's own account, so the
 * partner holds A − P across the organisation's balance and TipMe's fee, TipMe earns F, and the
 * organisation is owed O = A − F. Called by `bookGiftPayment` for a gift whose own route is
 * `direct`, once: the operation key `gift_payment.<giftId>` makes a repeat a no-op, as for collect.
 * `booked` says the gift's posting exists.
 */
export async function bookDirectGift(
  tx: Tx,
  gift: {
    id: string;
    organisationId: string;
    amountMinor: bigint;
    currency: string;
    feeMinor: bigint | null;
    organisationMinor: bigint | null;
  },
  actualProviderFeeMinor: bigint,
): Promise<{ booked: boolean }> {
  if (gift.feeMinor === null || gift.organisationMinor === null)
    throw new Error(`direct gift ${gift.id} has no price snapshot to book`);
  await postLedgerTransaction(tx, {
    operationType: 'gift_payment',
    operationKey: `gift_payment.${gift.id}`,
    currency: gift.currency,
    giftId: gift.id,
    lines: buildGiftDirectPosting({
      amountMinor: gift.amountMinor,
      feeMinor: gift.feeMinor,
      organisationMinor: gift.organisationMinor,
      actualProviderFeeMinor,
      organisationId: gift.organisationId,
    }),
    traceId: null,
  });
  return { booked: true };
}
