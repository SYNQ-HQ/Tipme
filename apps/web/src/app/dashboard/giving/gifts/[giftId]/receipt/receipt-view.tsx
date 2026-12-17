'use client';
import { useParams } from 'next/navigation';
import type { GivingOrganisationDetail } from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { Button, Skeleton, Slip } from '@tipme/ui';
import { BusinessLogoTile } from '@/components/business/business-logo-tile';
import { LoadFailed } from '@/components/dashboard/load-failed';
import { GiftReceiptCard } from '@/components/giving/gift-receipt-card';
import { Money } from '@/components/money';
import { API_ORIGIN } from '@/lib/avatar-source';
import { givingHref } from '@/lib/giving/dashboard-api';
import { givingImageSource } from '@/lib/giving/giving-look-css';
import { dateTimeOf } from '@/lib/lagos-time';
import { GivingMoneyPage } from '../../../money-page';
import '@/components/giving/giving.css';
import { useGivingGiftReceipt } from './use-giving-gift-receipt';

const COPY = GIVING_COPY.dashboard;

/**
 * "Download receipt" (ruling G-R22): the giver's receipt card, read by the organisation's admin
 * (`GET .../gifts/:giftId/receipt`, branch scope included), ready to print or save as a PDF. The
 * receipt carries no giver contact, shared or not; the giver's own token route is unchanged.
 */
export function GivingGiftReceiptView() {
  const { giftId } = useParams<{ giftId: string }>();
  return (
    <GivingMoneyPage
      className="giving-receipt-print"
      back={(organisation) => ({
        href: givingHref.gift(organisation.id, giftId),
        label: COPY.receiptPage.back,
      })}
    >
      {(organisation) => (
        <Receipt organisation={organisation} giftId={giftId} />
      )}
    </GivingMoneyPage>
  );
}

function Receipt({
  organisation,
  giftId,
}: {
  organisation: GivingOrganisationDetail;
  giftId: string;
}) {
  // The receipt's read is the shared hook's (moved out of this file unchanged).
  const { receipt, error, failedStatus, reload } = useGivingGiftReceipt(
    organisation,
    giftId,
  );
  if (error === 'load' && !receipt)
    return failedStatus === 404 ? (
      <Slip tone="error" title={COPY.gift.notFound} />
    ) : (
      <LoadFailed title={COPY.gift.loadFailed} onRetry={reload} />
    );
  if (!receipt) return <Skeleton label={COPY.gift.loading} />;
  return (
    <div className="gift-receipt giving-receipt-print__sheet">
      <GiftReceiptCard
        receipt={receipt}
        amount={<Money minor={receipt.amountMinor} />}
        date={dateTimeOf(receipt.createdAt)}
        logo={
          <BusinessLogoTile
            name={receipt.organisation.name}
            src={givingImageSource(receipt.organisation.logoPath, API_ORIGIN)}
            className="gift-receipt__logo"
          />
        }
      >
        <div className="gift-receipt__actions print-hide">
          <Button variant="secondary" onClick={() => window.print()}>
            {COPY.receiptPage.print}
          </Button>
        </div>
      </GiftReceiptCard>
    </div>
  );
}
