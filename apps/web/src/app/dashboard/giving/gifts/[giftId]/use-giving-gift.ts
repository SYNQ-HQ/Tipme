'use client';
import { useParams } from 'next/navigation';
import type {
  GiftDetailWithSettlement,
  GivingOrganisationDetail,
} from '@tipme/contracts';
import { usePanel } from '@/components/dashboard/use-panel';
import { giftPath } from '@/lib/giving/dashboard-api';
import { giftTimelineSteps } from '@/lib/giving/dashboard-period';

/**
 * A gift's read (spec §6.5 "Gift detail"), shared by today's page and the poster Gift detail (the
 * Giving board's G4), moved out of gift-view.tsx unchanged: the gift named by the address, its
 * timeline steps, and whether it is priced (the fee and the organisation's part, once it was paid;
 * both are the API's).
 */
export function useGivingGift(organisation: GivingOrganisationDetail) {
  const { giftId } = useParams<{ giftId: string }>();
  const {
    data: gift,
    error,
    failedStatus,
    reload,
  } = usePanel<GiftDetailWithSettlement>(giftPath(organisation.id, giftId));
  const steps = gift
    ? giftTimelineSteps(gift.status, gift.timeline, gift.settlement)
    : [];
  const priced = Boolean(
    gift?.settlement &&
    (gift.status === 'successful' || gift.status === 'refunded'),
  );
  return { gift, error, failedStatus, reload, steps, priced };
}
