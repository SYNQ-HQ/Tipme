'use client';
import Link from 'next/link';
import { useParams, usePathname } from 'next/navigation';
import type { CSSProperties, ReactNode } from 'react';
import type { GivingOrganisationDetail } from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { Skeleton } from '@tipme/ui';
// The site's not-found content itself: the root not-found page (app/not-found.tsx) may take the
// public poster, which belongs only to an address no page has.
import { SiteNotFound as NotFound } from '@/components/site-not-found';
import { useGivingGiftReceipt } from '@/app/dashboard/giving/gifts/[giftId]/receipt/use-giving-gift-receipt';
import { LoadFailed } from '@/components/dashboard/load-failed';
import { GiftReceiptPaper } from '@/components/giving/poster/gift-receipt-paper';
import { API_ORIGIN } from '@/lib/avatar-source';
import { givingHref, useGivingOrganisation } from '@/lib/giving/dashboard-api';
import { givingImageSource } from '@/lib/giving/giving-look-css';
import { dateTimeOf } from '@/lib/lagos-time';
import { isGivingReceiptPath } from '@/lib/poster-giving-receipt';
import { Chip } from '../chip';
import { NavIcon } from '../nav-icons';
import { PosterSticker } from '../poster-sticker';

// The poster Gift receipt in the dashboard behind the dashboard_poster switch: the Giving board's G7
// "Organisation: printable receipt" (15 Dec 2026), L1 calm, the receipt on paper, on the base scene
// in light and dark. Presentation only: the organisation read is today's (useGivingOrganisation, as
// GivingMoneyPage), and the receipt is today's read (useGivingGiftReceipt, branch scope included;
// it carries no giver contact, shared or not), printed with window.print() as today. Styles: the
// poster Giving sheet, under .dpg.dpgk; the paper is gift-receipt-paper.css (.gkp).

const SETUP = GIVING_COPY.setup;
const COPY = GIVING_COPY.dashboard;
const G = COPY.gift;
const R = COPY.receiptPage;

/**
 * The poster Gift receipt. Next keeps an earlier route mounted but hidden (cacheComponents), so this
 * renders nothing on any path but a receipt's own.
 */
export function PosterGivingReceipt() {
  const path = usePathname();
  if (!isGivingReceiptPath(path)) return null;
  return <ReceiptPage />;
}

function Scene({
  children,
  busy = false,
}: {
  children: ReactNode;
  busy?: boolean;
}) {
  return (
    <div className="dp dpg dpgk" aria-busy={busy || undefined}>
      {children}
    </div>
  );
}

/** The board's back arrow (reference I('back')). */
function BackIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M15 6l-6 6 6 6" />
    </svg>
  );
}

/**
 * The small poster head (board .ghd with back): the way back to the gift and the organisation once
 * it is read, then whatever the state shows. Never printed.
 */
function Head({
  organisation,
  giftId,
  children,
}: {
  organisation?: GivingOrganisationDetail;
  giftId: string;
  children?: ReactNode;
}) {
  return (
    <section className="dpg-hd dpgk-hd print-hide">
      {organisation && (
        <>
          <Link
            className="dpgk-back dp-rl"
            href={givingHref.gift(organisation.id, giftId)}
          >
            <BackIcon />
            {R.back}
          </Link>
          <p className="dpgk-org dp-rl">{organisation.name}</p>
        </>
      )}
      {children}
    </section>
  );
}

function ReceiptPage() {
  const { giftId } = useParams<{ giftId: string }>();
  const { read, retry } = useGivingOrganisation();
  // Giving is off, or `?org=` isn't this login's: today's not-found.
  if (read.kind === 'off') return <NotFound />;
  if (read.kind === 'loading')
    return (
      <Scene busy>
        <Head giftId={giftId} />
        <div className="dpg-card dpgk-wait">
          <Skeleton label={SETUP.loading} />
        </div>
      </Scene>
    );
  if (read.kind === 'failed')
    return (
      <Scene>
        <Head giftId={giftId} />
        <div className="dpgk-failed">
          <LoadFailed title={SETUP.loadFailed} onRetry={retry} />
        </div>
      </Scene>
    );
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
  if (error === 'load' && !receipt)
    // Only a 404 means there is no such gift (for this login); any other failure can be retried.
    return failedStatus === 404 ? (
      <Scene>
        <Head organisation={organisation} giftId={giftId} />
        <Lost organisation={organisation} />
      </Scene>
    ) : (
      <Scene>
        <Head organisation={organisation} giftId={giftId} />
        <div className="dpgk-failed">
          <LoadFailed title={G.loadFailed} onRetry={reload} />
        </div>
      </Scene>
    );
  if (!receipt)
    return (
      <Scene busy>
        <Head organisation={organisation} giftId={giftId} />
        <div className="dpg-card dpgk-wait">
          <Skeleton label={G.loading} />
        </div>
      </Scene>
    );
  return (
    <Scene>
      <Head organisation={organisation} giftId={giftId}>
        <Chip>{R.title}</Chip>
      </Head>
      <div className="dpgk-acts print-hide">
        <button
          type="button"
          className="dp-pill dpg-pill-p dpgk-pill"
          onClick={() => window.print()}
        >
          <NavIcon name="print" />
          {R.print}
        </button>
      </div>
      <div className="dpgk-sheet">
        <GiftReceiptPaper
          receipt={receipt}
          date={dateTimeOf(receipt.createdAt)}
          logoSrc={givingImageSource(receipt.organisation.logoPath, API_ORIGIN)}
        />
      </div>
    </Scene>
  );
}

/**
 * Gift not found (board g.lost, as the poster Gift detail draws it): today's words as the chip, the
 * giant "Lost." and the way back to the transactions, with the heart sticker.
 */
function Lost({ organisation }: { organisation: GivingOrganisationDetail }) {
  return (
    <section className="dpgk-lost" aria-labelledby="dpgk-lost">
      <PosterSticker
        kind="heart"
        style={{ top: '6%', right: '4%', '--sr': '-16deg' } as CSSProperties}
      />
      <h1 id="dpgk-lost" className="dpgk-lost-h dp-rl">
        <Chip>{G.notFound}</Chip>
      </h1>
      <div className="dpgk-word dp-rl" aria-hidden="true">
        Lost.
      </div>
      <div className="dp-acts dp-rl">
        <Link
          className="dp-pill dpg-pill-p"
          href={givingHref.transactions(organisation.id)}
        >
          {G.backToTransactions}
        </Link>
      </div>
    </section>
  );
}
