'use client';
import Link from 'next/link';
import {
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type ReactNode,
} from 'react';
import type {
  DashboardSummary,
  EarningsSummary,
  MomentView,
  MonthlyRecapListItem,
  MyProfile,
  WeeklyReportData,
} from '@tipme/contracts';
import { usePanel } from '@/components/dashboard/use-panel';
import { useWhatsNew } from '@/components/dashboard/whats-new-context';
import { useAmountsHidden } from '@/components/dashboard-poster/hidden-amount';
import { useBusinessOffer } from '@/components/dashboard-poster/lower/use-business-offer';
import { usePaymentMode } from '@/components/payment-mode-context';
import { track } from '@/lib/analytics';
import { formatNaira } from '@/lib/demo-amount';
import { tipsCoveredLine } from '@/lib/fee-waiver-recipient';
import { resolveContext } from '@/lib/landing/context';
import { monthNameOf } from '@/lib/month-share';
import type { AttentionItem } from '@/lib/owner-attention';
import { paymentModeCopy } from '@/lib/payment-mode-copy';
import { keepLine } from '@/lib/poster-home';
import { dayBars, momentCopy } from '@/lib/poster-home-lower';
import { struckOldPrice } from '@/lib/poster-settings';
import { SPECIAL_LINES, type HomeNotice } from '@/lib/redesign-home';
import { apiFetch } from '@/lib/session-client';
import { usePlanFees } from '@/lib/use-plan-fees';
import { hasNewUpdates } from '@/lib/whats-new';
import { Avatar } from './frame-view';
import { noticeWords } from './home-words';
import { Dot } from './more-links';
import { CardLink, GoRow, Money } from './parts';

/** What was kept this week, against the last, and each of the last seven days. */
export function WeekCard({
  summary,
  now,
}: {
  summary: DashboardSummary;
  now: Date;
}) {
  const hidden = useAmountsHidden();
  const earnings = usePanel<EarningsSummary>('/v1/me/earnings', {
    live: ['tips.changed'],
  });
  const count = earnings.data?.allTime.tips ?? null;
  const bars = dayBars(summary.last7Days, now);
  return (
    <section className="dr-card dr-week" aria-labelledby="dr-week">
      <div className="dr-card__top">
        <h2 id="dr-week">This week</h2>
        <CardLink href="/dashboard/earnings">Earnings</CardLink>
      </div>
      <p className="dr-figure">
        <Money minor={summary.thisWeek} />
      </p>
      <p className="dr-small">
        You kept this since Monday. Last week was{' '}
        <Money minor={summary.lastWeek} />
      </p>
      <p className="dr-small dr-week__cap">Last 7 days</p>
      <div
        className="dr-bars"
        role="img"
        aria-label={`What you kept on each of the last 7 days${
          hidden
            ? ', amounts hidden'
            : `: ${bars.map((bar) => `${bar.label} ${formatNaira(bar.minor)}`).join(', ')}`
        }`}
      >
        {bars.map((bar) => (
          <div key={bar.label} data-today={bar.label === 'Today' || undefined}>
            <i
              style={
                {
                  '--p': `${hidden ? 0 : Math.round(bar.scale * 100)}%`,
                } as CSSProperties
              }
            />
            {bar.label}
          </div>
        ))}
      </div>
      <p className="dr-small dr-week__facts">
        <span>
          Today{' '}
          <b>
            <Money minor={summary.today} />
          </b>
        </span>
        <span>
          Yesterday{' '}
          <b>
            <Money minor={summary.yesterday} />
          </b>
        </span>
        {count !== null && (
          <span>
            All time{' '}
            <b>
              {count.toLocaleString('en-NG')} {count === 1 ? 'tip' : 'tips'}
            </b>
          </span>
        )}
      </p>
    </section>
  );
}

/** Whose page this is, and whether supporters can see it. */
export function LiveCard({ profile }: { profile: MyProfile }) {
  const live = profile.pageState === 'live';
  return (
    <section className="dr-card dr-livecard" aria-label="Your page">
      <Avatar
        who={{
          name: profile.displayName,
          handle: profile.handle,
          pro: profile.plan === 'pro',
          avatarPath: profile.avatarPath ?? null,
        }}
        size={46}
      />
      <span className="dr-livecard__words">
        <b>
          {profile.suspended
            ? 'Your page is paused'
            : live
              ? 'Your page is live'
              : 'Your page is offline'}
        </b>
        <small>
          {profile.displayName}, @{profile.handle}
        </small>
      </span>
      {live && !profile.suspended ? (
        <Link className="dr-btn dr-btn--small" href={`/@${profile.handle}`}>
          See my page
        </Link>
      ) : (
        !profile.suspended && (
          // Not prefetched: the welcome's own stylesheet would preload here unused.
          <Link
            className="dr-btn dr-btn--small"
            href="/dashboard/welcome"
            prefetch={false}
          >
            Finish setting up
          </Link>
        )
      )}
    </section>
  );
}

/** The newest moment and its switch, and the week and month to look back on. */
export function SharingCard({ pro, now }: { pro: boolean; now: Date }) {
  const panel = usePanel<MomentView[]>('/v1/me/moments', {
    live: ['moments.changed'],
  });
  const reports = usePanel<{ week: string; data: WeeklyReportData }[]>(
    '/v1/me/reports',
    { live: ['reports.changed'] },
  );
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState('');
  const moment = momentCopy(panel.data, now.getTime(), false);
  const week = reports.data?.[0]?.week ?? null;
  const toggle = async () => {
    if (!moment.id || busy) return;
    setBusy(true);
    const on = !moment.shared;
    const result = await apiFetch(`/v1/me/moments/${moment.id}/share`, {
      method: on ? 'POST' : 'DELETE',
      ...(on ? { body: {} } : {}),
    });
    if (result.ok) {
      if (on) track('moment_shared', { surface: 'moments' });
      setSaid(on ? 'Shared on your page' : 'Removed from your page');
      await panel.reload();
    } else setSaid('That didn’t work. Try again.');
    setBusy(false);
  };
  return (
    <section className="dr-card" aria-labelledby="dr-sharing">
      <div className="dr-card__top">
        <h2 id="dr-sharing">Worth sharing</h2>
      </div>
      {moment.title && <p className="dr-lead">{moment.title}</p>}
      {moment.id && (
        <button
          type="button"
          className="dr-switch"
          role="switch"
          aria-checked={moment.shared}
          aria-busy={busy}
          onClick={() => void toggle()}
        >
          <span>
            Show this on my page
            <small>For 14 days. It never shows what you were given.</small>
          </span>
          <i />
        </button>
      )}
      <p role="status" className="dr-small">
        {said}
      </p>
      {week && (
        <GoRow
          title="Your week"
          small="What came in, and a card to share"
          href={`/dashboard/reports/${week}`}
        />
      )}
      {pro ? (
        <MonthRow />
      ) : (
        <GoRow
          title="Your month"
          small="A longer look back. Comes with Pro"
          href="/dashboard/pro"
        />
      )}
    </section>
  );
}

/** Pro's newest monthly recap; nothing while there is none. */
function MonthRow() {
  const recaps = usePanel<MonthlyRecapListItem[]>('/v1/me/recaps');
  const latest = recaps.data?.[0];
  if (!latest) return null;
  return (
    <GoRow
      title="Your month"
      small={`A longer look back at ${monthNameOf(latest.month)}`}
      href={`/dashboard/reports/month/${latest.month}`}
    />
  );
}

/** What waits behind the first notice, the recovery email, what's new, and adding a business. */
export function AccountCard({
  notices,
  attention,
}: {
  notices: readonly HomeNotice[];
  attention: readonly AttentionItem[] | null;
}) {
  const { status } = useWhatsNew();
  const business = useBusinessOffer();
  const recovery = attention?.find((item) => item.id === 'add_recovery_email');
  const was = struckOldPrice(business.priceMinor, business.oldMinor);
  return (
    <section className="dr-card" aria-labelledby="dr-account">
      <div className="dr-card__top">
        <h2 id="dr-account">For your account</h2>
      </div>
      {notices.map((notice) => {
        const words = noticeWords(notice);
        return (
          <GoRow
            key={notice.id}
            title={words.title}
            small={words.body}
            href={notice.action?.href}
          />
        );
      })}
      {recovery && (
        <GoRow
          title={recovery.title}
          small="So you can get back in if you lose access to your email"
          href={recovery.action?.href}
        />
      )}
      <GoRow
        title="What’s new in TipMe"
        small="See the latest changes"
        href="/dashboard/whats-new"
        after={hasNewUpdates(status) && <Dot words="new updates" />}
      />
      {business.show && (
        <GoRow
          title="Do you run a business?"
          small={
            <>
              One QR for each place. Tips reach your staff.
              {business.priceMinor !== null && (
                <>
                  {' '}
                  {was !== null && (
                    <>
                      <del className="money">{formatNaira(was)}</del>{' '}
                    </>
                  )}
                  <span className="money">
                    {formatNaira(business.priceMinor)}
                  </span>{' '}
                  a month
                </>
              )}
            </>
          }
          href="/dashboard/business/apply"
        />
      )}
    </section>
  );
}

const noSubscribe = () => () => undefined;
/** Today's special date, by the browser's clock; none on the server, so the two never differ. */
const useSpecial = () =>
  useSyncExternalStore(
    noSubscribe,
    () =>
      resolveContext({
        now: new Date(),
        search: location.search,
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        language: navigator.language,
      }).special ?? null,
    () => null,
  );

/** The last line: a special date, what the person keeps of a tip, and the small links. */
export function HomeFoot({
  summary,
  plan,
}: {
  summary: DashboardSummary;
  plan: MyProfile['plan'];
}) {
  const special = useSpecial();
  const fees = usePlanFees();
  const { footerNote } = paymentModeCopy(usePaymentMode());
  // While TipMe covers the fee, "You keep N%" isn't true, so the cover is said instead.
  const keep =
    tipsCoveredLine(summary.tipFeeWaiver) ??
    keepLine(
      plan ?? 'free',
      fees.state === 'read'
        ? {
            freeBps: Math.round(fees.fees.freePercent * 100),
            proBps: Math.round(fees.fees.proPercent * 100),
          }
        : null,
    )?.replace(/^TipMe Pro · /, '');
  const lines: ReactNode[] = [
    special && SPECIAL_LINES[special],
    keep && `${keep.replace(/\.$/, '')}.`,
    footerNote,
  ].filter(Boolean);
  return (
    <div className="dr-foot">
      <p>
        {lines.map((line, i) => (
          <span key={i}>{line}</span>
        ))}
      </p>
      <Link href="/dashboard/help">Help</Link>
      <Link href="/legal/privacy">Privacy</Link>
      <Link href="/legal/terms">Terms</Link>
    </div>
  );
}
