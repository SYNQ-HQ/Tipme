'use client';
import { useParams, usePathname } from 'next/navigation';
import Link from 'next/link';
import { useState } from 'react';
import type { GivingOrganisationDetail } from '@tipme/contracts';
import { useGivingGiftReceipt } from '@/app/dashboard/giving/gifts/[giftId]/receipt/use-giving-gift-receipt';
import { useAmountsHidden } from '@/components/dashboard-poster/hidden-amount';
import { NavIcon } from '@/components/dashboard-poster/nav-icons';
import { GiftReceiptPaper } from '@/components/giving/poster/gift-receipt-paper';
import { API_ORIGIN } from '@/lib/avatar-source';
import { useGivingOrganisation } from '@/lib/giving/dashboard-api';
import { givingImageSource } from '@/lib/giving/giving-look-css';
import { dateTimeOf } from '@/lib/lagos-time';
import { isGivingReceiptPath } from '@/lib/poster-giving-receipt';
import { RedesignLost } from './lost';
import { Bone, LoadFailedCard } from './parts';

/**
 * A gift's receipt, to print or save (batch 9's "Get the receipt", approved 27 Dec 2026): today's
 * paper and read, with no giver contact, in the redesign's frame. Next keeps a page you left hidden
 * in the document: draw nothing behind another screen.
 */
export function RedesignGivingReceipt() {
  return isGivingReceiptPath(usePathname() ?? '') ? <ReceiptPage /> : null;
}

const Loading = () => (
  <div role="status" className="dr-panel dr-bones">
    <span className="sr-only">Loading the receipt</span>
    <Bone height={54} width="50%" />
    <Bone height={220} />
  </div>
);

function ReceiptPage() {
  const { giftId } = useParams<{ giftId: string }>();
  const { read, retry } = useGivingOrganisation();
  if (read.kind === 'off') return <RedesignLost />;
  if (read.kind === 'loading') return <Loading />;
  if (read.kind === 'failed') return <LoadFailedCard onRetry={retry} />;
  return <Receipt organisation={read.organisation} giftId={giftId} />;
}

function Receipt({
  organisation,
  giftId,
}: {
  organisation: GivingOrganisationDetail;
  giftId: string;
}) {
  const { receipt, error, failedStatus, reload } = useGivingGiftReceipt(
    organisation,
    giftId,
  );
  const hidden = useAmountsHidden();
  const [shown, setShown] = useState(false);
  if (!receipt)
    return !error ? (
      <Loading />
    ) : failedStatus === 404 || failedStatus === 400 ? (
      <RedesignLost />
    ) : (
      <LoadFailedCard onRetry={reload} />
    );
  const org = encodeURIComponent(organisation.id);
  return (
    <>
      <Link
        className="dr-setback"
        href={`/dashboard/giving?org=${org}&gift=${encodeURIComponent(giftId)}#gifts`}
      >
        <NavIcon name="chev" />
        Back to the gift
      </Link>
      {hidden && !shown ? (
        <section className="dr-panel">
          <h1 className="dr-lead">A receipt shows its amount</h1>
          <p className="dr-soft">Your amounts are hidden on this device.</p>
          <div className="dr-acts">
            <button
              type="button"
              className="dr-btn dr-btn--purple"
              onClick={() => setShown(true)}
            >
              Show the receipt
            </button>
          </div>
        </section>
      ) : (
        <div className="dr-receipt">
          <GiftReceiptPaper
            receipt={receipt}
            date={dateTimeOf(receipt.createdAt)}
            logoSrc={givingImageSource(
              receipt.organisation.logoPath,
              API_ORIGIN,
            )}
          />
          <button
            type="button"
            className="dr-btn dr-btn--white dr-btn--full"
            onClick={() => window.print()}
          >
            <NavIcon name="print" />
            Print or save
          </button>
        </div>
      )}
    </>
  );
}
