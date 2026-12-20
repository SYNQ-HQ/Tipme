'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { CSSProperties, ReactNode } from 'react';
import type {
  GiftDetailWithSettlement,
  GivingOrganisationDetail,
} from '@tipme/contracts';
import { GIVING_COPY, GIVING_SETTLEMENT_COPY } from '@tipme/contracts/copy';
import { Skeleton } from '@tipme/ui';
// The site's not-found content itself: the root not-found page (app/not-found.tsx) may take the
// public poster, which belongs only to an address no page has.
import { SiteNotFound as NotFound } from '@/components/site-not-found';
import { useGivingGift } from '@/app/dashboard/giving/gifts/[giftId]/use-giving-gift';
import { LoadFailed } from '@/components/dashboard/load-failed';
import { Money } from '@/components/money';
import { formatNaira } from '@/lib/demo-amount';
import { givingHref, useGivingOrganisation } from '@/lib/giving/dashboard-api';
import { feeLine, paidOutWords } from '@/lib/giving/giving-settlement-view';
import { dateTimeOf } from '@/lib/lagos-time';
import { nairaBig } from '@/lib/poster-business';
import {
  giftStatusTag,
  isGivingGiftPath,
  timelineLamps,
} from '@/lib/poster-giving-gift';
import { Chip } from '../chip';
import { useCountUp } from '../lower/use-count-up';
import { NavIcon } from '../nav-icons';
import { PosterSticker } from '../poster-sticker';
import {
  AmountText,
  HIDDEN_DIGITS,
  HiddenDigits,
  useAmountsHidden,
} from '../hidden-amount';

// The poster Gift detail behind the dashboard_poster switch: the Giving board's G4 (15 Dec 2026),
// L1 calm with the gift printed on a clipped paper slip, on the base scene in light and dark.
// Presentation only: the organisation read is today's (useGivingOrganisation, as GivingMoneyPage),
// and the gift, its timeline, its price, the contact rule and the receipt link are today's
// (useGivingGift, giftTimelineSteps, feeLine, paidOutWords, givingHref). There is no refund action:
// "Refunded" is a status only (refunds are slice 4). Styles: the poster Giving sheet, under .dpg.dpgd.

const SETUP = GIVING_COPY.setup;
const COPY = GIVING_COPY.dashboard;
const G = COPY.gift;
const P = GIVING_SETTLEMENT_COPY.gift;

/**
 * The poster Gift detail. Next keeps an earlier route mounted but hidden (cacheComponents), so this
 * renders nothing on any path but a gift's own.
 */
export function PosterGivingGift() {
  const path = usePathname();
  if (!isGivingGiftPath(path)) return null;
  return <GiftPage />;
}

function Scene({
  children,
  busy = false,
}: {
  children: ReactNode;
  busy?: boolean;
}) {
  return (
    <div className="dp dpg dpgd" aria-busy={busy || undefined}>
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
 * The small poster head (board .ghd with back): the way back to the transactions and the
 * organisation once it is read, then whatever the state shows.
 */
function Head({
  organisation,
  children,
}: {
  organisation?: GivingOrganisationDetail;
  children?: ReactNode;
}) {
  return (
    <section className="dpg-hd dpgd-hd">
      {organisation && (
        <>
          <Link
            className="dpgd-back dp-rl"
            href={givingHref.transactions(organisation.id)}
          >
            <BackIcon />
            {G.backToTransactions}
          </Link>
          <p className="dpgd-org dp-rl">{organisation.name}</p>
        </>
      )}
      {children}
    </section>
  );
}

function GiftPage() {
  const { read, retry } = useGivingOrganisation();
  // Giving is off, or `?org=` isn't this login's: today's not-found.
  if (read.kind === 'off') return <NotFound />;
  if (read.kind === 'loading')
    return (
      <Scene busy>
        <Head />
        <div className="dpg-card dpgd-wait">
          <Skeleton label={SETUP.loading} />
        </div>
      </Scene>
    );
  if (read.kind === 'failed')
    return (
      <Scene>
        <Head />
        <div className="dpgd-failed">
          <LoadFailed title={SETUP.loadFailed} onRetry={retry} />
        </div>
      </Scene>
    );
  return <Gift organisation={read.organisation} />;
}

function Gift({ organisation }: { organisation: GivingOrganisationDetail }) {
  const { gift, error, failedStatus, reload, steps, priced } =
    useGivingGift(organisation);
  if (error === 'load' && !gift)
    // Only a 404 means there is no such gift (for this login); any other failure can be retried.
    return failedStatus === 404 ? (
      <Scene>
        <Head organisation={organisation} />
        <Lost organisation={organisation} />
      </Scene>
    ) : (
      <Scene>
        <Head organisation={organisation} />
        <div className="dpgd-failed">
          <LoadFailed title={G.loadFailed} onRetry={reload} />
        </div>
      </Scene>
    );
  if (!gift)
    return (
      <Scene busy>
        <Head organisation={organisation} />
        <div className="dpg-card dpgd-wait">
          <Skeleton label={G.loading} />
        </div>
      </Scene>
    );
  return (
    <Scene>
      <Head organisation={organisation}>
        <Chip>{G.title}</Chip>
      </Head>
      <div className="dpg-grid dpgd-grid">
        <div className="dpg-c7">
          <Slip gift={gift} priced={priced} />
        </div>
        <div className="dpg-c5">
          <Timeline gift={gift} steps={steps} />
          <div className="dpgd-acts dp-rv">
            <Link
              className="dp-pill dpg-pill-k dpgd-pill"
              href={givingHref.receipt(organisation.id, gift.id)}
            >
              <NavIcon name="down" />
              {G.downloadReceipt}
            </Link>
          </div>
        </div>
      </div>
    </Scene>
  );
}

/**
 * Gift not found (board g.lost): today's words as the chip, the giant "Lost." and the way back to
 * the transactions, with the heart sticker.
 */
function Lost({ organisation }: { organisation: GivingOrganisationDetail }) {
  return (
    <section className="dpgd-lost" aria-labelledby="dpgd-lost">
      <PosterSticker
        kind="heart"
        style={{ top: '6%', right: '4%', '--sr': '-16deg' } as CSSProperties}
      />
      <h1 id="dpgd-lost" className="dpgd-lost-h dp-rl">
        <Chip>{G.notFound}</Chip>
      </h1>
      <div className="dpgd-word dp-rl" aria-hidden="true">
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

/** A gift's status (board stTag): the word always; Pending and Refunded amber, Failed red. */
function StatusTag({ status }: { status: GiftDetailWithSettlement['status'] }) {
  const word = COPY.status[status];
  const tag = giftStatusTag(status);
  if (!tag.tone) return <span className="dpgd-plain">{word}</span>;
  return (
    <span className={`dpgd-tag dpgd-tag-${tag.tone}`}>
      {tag.dot && <i aria-hidden="true" />}
      {word}
    </span>
  );
}

/** One row of the slip (board .kv .row): the label left, the value right. */
function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="dpgd-row">
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

/**
 * The gift on paper (board .paper.gpaper, clipped, turned -1.2°): the giant amount and its category
 * as the page's heading, today's rows, and the fee line once it was paid.
 */
function Slip({
  gift,
  priced,
}: {
  gift: GiftDetailWithSettlement;
  priced: boolean;
}) {
  const counted = useCountUp(Number(BigInt(gift.amountMinor) / BigInt(100)));
  // Sized for the final figure, so the count-up never changes the type size on its way.
  const hidden = useAmountsHidden();
  const digits = hidden
    ? HIDDEN_DIGITS.length
    : formatNaira(gift.amountMinor).length - 1;
  return (
    <article className="dp-paper dpgd-paper dp-rv">
      <h1 className="dpgd-h1">
        <span
          className="dpgd-big"
          data-testid="giving-gift-amount"
          style={{ '--n': digits + 0.6 } as CSSProperties}
        >
          {hidden ? (
            <>
              <span className="dpgd-cur" aria-hidden="true">
                ₦
              </span>
              <HiddenDigits />
            </>
          ) : (
            <>
              <span aria-hidden="true">
                <span className="dpgd-cur">₦</span>
                {nairaBig(gift.amountMinor, counted)}
              </span>
              <Money minor={gift.amountMinor} className="dp-sr" />
            </>
          )}
        </span>
        <span className="dp-sr"> · </span>
        <span className="dpgd-cat">{gift.category}</span>
      </h1>
      <dl className="dpgd-kv">
        <Row label={G.status}>
          <StatusTag status={gift.status} />
        </Row>
        <Row label={G.category}>{gift.category}</Row>
        {gift.branch && <Row label={G.branch}>{gift.branch}</Row>}
        <Row label={G.reference}>
          <span className="dpgd-mono">{gift.reference}</span>
        </Row>
        <Row label={G.giver}>
          {gift.giver === 'Guest' ? COPY.guest : gift.giver}
        </Row>
        {gift.method && <Row label={G.method}>{COPY.methods[gift.method]}</Row>}
        <Row label={G.source}>{COPY.sources[gift.source]}</Row>
        {gift.purposeNote && <Row label={G.purpose}>{gift.purposeNote}</Row>}
        {gift.note && (
          <Row label={G.note}>
            <span className="dpgd-note">“{gift.note}”</span>
          </Row>
        )}
        {gift.contactVisible && (
          <Row label={G.contact}>
            {gift.contact ?? <span className="dpgd-hint">{G.noContact}</span>}
          </Row>
        )}
      </dl>
      {priced && (
        <p className="dpgd-fee" data-testid="giving-gift-fee">
          <AmountText text={feeLine(gift.settlement)} />
        </p>
      )}
    </article>
  );
}

/** The board's tick in a done step's lamp (reference I('check')). */
function Tick() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  );
}

/** Today's timeline in the board's card (board .gsteps): a lamp for each step, its words beside it. */
function Timeline({
  gift,
  steps,
}: {
  gift: GiftDetailWithSettlement;
  steps: ReturnType<typeof useGivingGift>['steps'];
}) {
  const lamps = timelineLamps(steps);
  return (
    <section
      aria-labelledby="dpgd-timeline"
      className="dpg-card dpgd-timeline dp-rv"
    >
      <h2 id="dpgd-timeline">{G.timelineTitle}</h2>
      <ol className="dpgd-steps">
        {steps.map((entry, index) => {
          const lamp = (
            <span className="dpgd-lamp" aria-hidden="true">
              {lamps[index] === 'done' && <Tick />}
            </span>
          );
          return entry.step === 'paid_out' ? (
            <li
              key={entry.step}
              data-done={entry.done}
              data-lamp={lamps[index]}
              data-testid="giving-gift-paid-out"
            >
              {lamp}
              <span className="dpgd-t">
                <strong>{P.paidOut}</strong>
                <span>
                  {entry.at
                    ? `${paidOutWords(entry.to)} · ${dateTimeOf(entry.at)}`
                    : paidOutWords(null)}
                </span>
              </span>
            </li>
          ) : (
            <li
              key={entry.step}
              data-done={entry.done}
              data-lamp={lamps[index]}
            >
              {lamp}
              <span className="dpgd-t">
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
              </span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/** For the Hide balance render tests (G2 round 2). */
export { Slip as GiftSlip };
