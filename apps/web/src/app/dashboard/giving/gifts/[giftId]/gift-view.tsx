'use client';
import { useParams } from 'next/navigation';
import type { GiftDetail, GivingOrganisationDetail } from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { ActionLink, Skeleton, Slip, Surface } from '@tipme/ui';
import { usePanel } from '@/components/dashboard/use-panel';
import { GiftStatusWord } from '@/components/giving/gift-status';
import { Money } from '@/components/money';
import { giftPath, givingHref } from '@/lib/giving/dashboard-api';
import { dateTimeOf } from '@/lib/lagos-time';
import { GivingMoneyPage } from '../../money-page';

const COPY = GIVING_COPY.dashboard;
const G = COPY.gift;

/** A gift (spec §6.5 "Gift detail"), with its timeline and a printable receipt. */
export function GivingGiftView() {
  return (
    <GivingMoneyPage
      className="giving-gift"
      back={(organisation) => ({
        href: givingHref.transactions(organisation.id),
        label: G.backToTransactions,
      })}
    >
      {(organisation) => <Gift organisation={organisation} />}
    </GivingMoneyPage>
  );
}

function Gift({ organisation }: { organisation: GivingOrganisationDetail }) {
  const { giftId } = useParams<{ giftId: string }>();
  const { data: gift, error } = usePanel<GiftDetail>(
    giftPath(organisation.id, giftId),
  );
  if (error === 'load' && !gift)
    return <Slip tone="error" title={G.notFound} />;
  if (!gift) return <Skeleton label={G.loading} />;
  const verifiedLine =
    gift.timeline.verified !== null
      ? dateTimeOf(gift.timeline.verified)
      : gift.status === 'failed'
        ? G.notCompleted
        : G.verifiedPending;
  return (
    <Surface material="paper" className="giving-gift__card">
      <h1>
        <Money minor={gift.amountMinor} />
        <span className="sr-only"> · </span>
        <small>{gift.category}</small>
      </h1>
      <dl className="giving-gift__rows">
        <div>
          <dt>{G.status}</dt>
          <dd>
            <GiftStatusWord status={gift.status} />
          </dd>
        </div>
        <div>
          <dt>{G.category}</dt>
          <dd>{gift.category}</dd>
        </div>
        {gift.branch && (
          <div>
            <dt>{G.branch}</dt>
            <dd>{gift.branch}</dd>
          </div>
        )}
        <div>
          <dt>{G.reference}</dt>
          <dd className="giving-gift__reference">{gift.reference}</dd>
        </div>
        <div>
          <dt>{G.giver}</dt>
          <dd>{gift.giver === 'Guest' ? COPY.guest : gift.giver}</dd>
        </div>
        {gift.method && (
          <div>
            <dt>{G.method}</dt>
            <dd>{COPY.methods[gift.method]}</dd>
          </div>
        )}
        <div>
          <dt>{G.source}</dt>
          <dd>{COPY.sources[gift.source]}</dd>
        </div>
        {gift.purposeNote && (
          <div>
            <dt>{G.purpose}</dt>
            <dd>{gift.purposeNote}</dd>
          </div>
        )}
        {gift.note && (
          <div>
            <dt>{G.note}</dt>
            <dd>{gift.note}</dd>
          </div>
        )}
        <div>
          <dt>{G.contact}</dt>
          <dd>
            {gift.contact ?? <span className="tm-hint">{G.noContact}</span>}
          </dd>
        </div>
      </dl>
      <section
        aria-labelledby="gift-timeline"
        className="giving-gift__timeline"
      >
        <h2 id="gift-timeline">{G.timelineTitle}</h2>
        <ol className="giving-timeline">
          <li data-done="true">
            <strong>{G.received}</strong>
            <span>{dateTimeOf(gift.timeline.received)}</span>
          </li>
          <li data-done={gift.timeline.verified !== null}>
            <strong>{G.verified}</strong>
            <span>{verifiedLine}</span>
          </li>
          {/* TODO(O1): the Paid out step, once O1 decides how organisations are paid. */}
        </ol>
      </section>
      <div className="giving-gift__actions">
        <ActionLink
          variant="secondary"
          href={givingHref.receipt(organisation.id, gift.id)}
        >
          {G.downloadReceipt}
        </ActionLink>
        {/* TODO(O1): refund, with two people, following the You collect refund rules (§6.5). */}
      </div>
    </Surface>
  );
}
