'use client';
import type { GiftReceipt, GivingOrganisationDetail } from '@tipme/contracts';
import { usePanel } from '@/components/dashboard/use-panel';
import { giftReceiptPath } from '@/lib/giving/dashboard-api';

/**
 * A gift's receipt as the organisation reads it ("Download receipt", ruling G-R22: `GET
 * .../gifts/:giftId/receipt`, branch scope included; no giver contact, shared or not). Shared by
 * today's page and the poster Gift receipt (the Giving board's G7), moved out of receipt-view.tsx
 * unchanged.
 */
export function useGivingGiftReceipt(
  organisation: GivingOrganisationDetail,
  giftId: string,
) {
  const {
    data: receipt,
    error,
    failedStatus,
    reload,
  } = usePanel<GiftReceipt>(giftReceiptPath(organisation.id, giftId));
  return { receipt, error, failedStatus, reload };
}
