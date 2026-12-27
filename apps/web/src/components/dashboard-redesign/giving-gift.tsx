'use client';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import type { ReactNode } from 'react';
import type {
  GiftDetailWithSettlement,
  GivingOrganisationDetail,
} from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { PosterSheet } from '@/components/dashboard-poster/poster-sheet';
import { usePanel } from '@/components/dashboard/use-panel';
import { giftPath, givingHref } from '@/lib/giving/dashboard-api';
import { giftSteps, giftTag } from '@/lib/redesign-giving-gifts';
import { Bone, Money, Pair, Steps, Tag } from './parts';
import { useAddressSheet } from './use-address-sheet';

const { methods, sources } = GIVING_COPY.dashboard;

/** This address, with one gift's sheet open or none; its organisation and part stay. */
function addressOf(giftId: string | null): string {
  const url = new URL(location.href);
  if (giftId) url.searchParams.set('gift', giftId);
  else url.searchParams.delete('gift');
  return `${url.pathname}${url.search}${url.hash}`;
}

const named = () => new URLSearchParams(location.search).get('gift');

/** Which gift's sheet is open: the address says it (`?gift=`). */
export function useOpenGift() {
  const giftId = useSearchParams().get('gift');
  return { giftId, ...useAddressSheet(giftId, addressOf, named) };
}

/** One gift (batch 9, approved 27 Dec 2026): who gave it, for what, and how far its money got. */
export function GiftSheet({
  organisation,
  giftId,
  onClose,
}: {
  organisation: GivingOrganisationDetail;
  giftId: string;
  onClose: () => void;
}) {
  const {
    data: gift,
    error,
    failedStatus,
    reload,
  } = usePanel<GiftDetailWithSettlement>(giftPath(organisation.id, giftId));
  let title: ReactNode = 'One gift';
  let body: ReactNode = (
    <div role="status" className="dr-bones">
      <span className="sr-only">Loading this gift</span>
      <Bone height={54} width="60%" />
      {[1, 2, 3, 4].map((n) => (
        <Bone key={n} height={44} />
      ))}
    </div>
  );
  if (gift) {
    title = gift.category;
    body = <Detail organisation={organisation} gift={gift} />;
  } else if (error && (failedStatus === 404 || failedStatus === 400)) {
    title = 'We couldn’t find that gift';
    body = (
      <>
        <p className="dr-soft">
          The link may be old, or it belongs to another organisation.
        </p>
        <button
          type="button"
          className="dr-btn dr-btn--black dr-btn--full"
          onClick={onClose}
        >
          See all gifts
        </button>
      </>
    );
  } else if (error) {
    title = 'That didn’t load.';
    body = (
      <>
        <p className="dr-soft" role="alert">
          Check your connection and try again.
        </p>
        <button
          type="button"
          className="dr-btn dr-btn--black dr-btn--full"
          onClick={() => void reload()}
        >
          Try again
        </button>
      </>
    );
  }
  return (
    <PosterSheet
      open
      onClose={onClose}
      title={title}
      className="dr-tip dr-giftsheet"
      testId="gift-sheet"
    >
      {body}
    </PosterSheet>
  );
}

function Detail({
  organisation: { id, name },
  gift,
}: {
  organisation: GivingOrganisationDetail;
  gift: GiftDetailWithSettlement;
}) {
  const tag = giftTag(gift.status);
  const paid = gift.status === 'successful';
  return (
    <>
      {tag && <Tag tone={tag.tone}>{tag.text}</Tag>}
      <p className="dr-gift__much">
        <Money minor={gift.amountMinor} />
      </p>
      {gift.note && <p className="dr-said dr-gift__note">{gift.note}</p>}
      <dl className="dr-pairs">
        <Pair label="From">{gift.giver}</Pair>
        {gift.branch && <Pair label="Branch">{gift.branch}</Pair>}
        {gift.purposeNote && <Pair label="For">{gift.purposeNote}</Pair>}
        {gift.contactVisible && (
          <Pair label="Email">{gift.contact ?? 'They didn’t share one'}</Pair>
        )}
        {gift.method && <Pair label="Paid with">{methods[gift.method]}</Pair>}
        <Pair label="Came from">{sources[gift.source]}</Pair>
        <Pair label="Reference">{gift.reference}</Pair>
        {paid && gift.settlement && (
          <>
            <Pair label="TipMe’s fee">
              <Money minor={gift.settlement.feeMinor} />
            </Pair>
            <Pair label={`To ${name}`}>
              <Money minor={gift.settlement.organisationMinor} />
            </Pair>
          </>
        )}
      </dl>
      <Steps steps={giftSteps(gift)} />
      {(paid || gift.status === 'refunded') && (
        <Link
          className="dr-btn dr-btn--black dr-btn--full"
          href={givingHref.receipt(id, gift.id)}
        >
          Get the receipt
        </Link>
      )}
    </>
  );
}
