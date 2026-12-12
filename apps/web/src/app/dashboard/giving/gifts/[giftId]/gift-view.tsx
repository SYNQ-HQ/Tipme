'use client';
import { useParams } from 'next/navigation';
import type {
  GiftDetailWithSettlement,
  GivingOrganisationDetail,
} from '@tipme/contracts';
import { GIVING_COPY, GIVING_SETTLEMENT_COPY } from '@tipme/contracts/copy';
import { ActionLink, Skeleton, Slip, Surface } from '@tipme/ui';
import { LoadFailed } from '@/components/dashboard/load-failed';
import { usePanel } from '@/components/dashboard/use-panel';
import { GiftStatusWord } from '@/components/giving/gift-status';
import { Money } from '@/components/money';
import { giftPath, givingHref } from '@/lib/giving/dashboard-api';
import { giftTimelineSteps } from '@/lib/giving/dashboard-period';
import { feeLine, paidOutWords } from '@/lib/giving/giving-settlement-view';
import { dateTimeOf } from '@/lib/lagos-time';
import { GivingMoneyPage } from '../../money-page';

const COPY = GIVING_COPY.dashboard;
const G = COPY.gift;
const P = GIVING_SETTLEMENT_COPY.gift;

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
  const {
    data: gift,
    error,
    failedStatus,
    reload,
  } = usePanel<GiftDetailWithSettlement>(giftPath(organisation.id, giftId));
  if (error === 'load' && !gift)
    // Only a 404 means there is no such gift (for this login); any other failure can be retried.
    return failedStatus === 404 ? (
      <Slip tone="error" title={G.notFound} />
    ) : (
      <LoadFailed title={G.loadFailed} onRetry={reload} />
    );
  if (!gift) return <Skeleton label={G.loading} />;
  const steps = giftTimelineSteps(gift.status, gift.timeline, gift.settlement);
  // The fee and the organisation's part, once the gift was paid (both are the API's).
  const priced =
    gift.settlement &&
    (gift.status === 'successful' || gift.status === 'refunded');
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
        {gift.contactVisible && (
          <div>
            <dt>{G.contact}</dt>
            <dd>
              {gift.contact ?? <span className="tm-hint">{G.noContact}</span>}
            </dd>
          </div>
        )}
      </dl>
      {priced && (
        <p className="giving-gift__fee money" data-testid="giving-gift-fee">
          {feeLine(gift.settlement)}
        </p>
      )}
      <section
        aria-labelledby="gift-timeline"
        className="giving-gift__timeline"
      >
        <h2 id="gift-timeline">{G.timelineTitle}</h2>
        <ol className="giving-timeline">
          {steps.map((entry) =>
            entry.step === 'paid_out' ? (
              <li
                key={entry.step}
                data-done={entry.done}
                data-testid="giving-gift-paid-out"
              >
                <strong>{P.paidOut}</strong>
                <span>
                  {entry.at
                    ? `${paidOutWords(entry.to)} · ${dateTimeOf(entry.at)}`
                    : paidOutWords(null)}
                </span>
              </li>
            ) : (
              <li key={entry.step} data-done={entry.done}>
                <strong>
                  {entry.step === 'failed'
                    ? G.failedStep
                    : entry.step === 'received'
                      ? G.received
                      : G.verified}
                </strong>
                <span>
                  {entry.step === 'failed'
                    ? G.startedAt(dateTimeOf(entry.at ?? gift.createdAt))
                    : entry.at
                      ? dateTimeOf(entry.at)
                      : entry.step === 'received'
                        ? G.receivedPending
                        : G.verifiedPending}
                </span>
              </li>
            ),
          )}
        </ol>
      </section>
      <div className="giving-gift__actions">
        <ActionLink
          variant="secondary"
          href={givingHref.receipt(organisation.id, gift.id)}
        >
          {G.downloadReceipt}
        </ActionLink>
        {/* TODO(slice 4): refund, with two people, following the You collect refund rules (§6.5). */}
      </div>
    </Surface>
  );
}
