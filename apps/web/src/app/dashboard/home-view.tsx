'use client';
import { AddBusinessLink } from '@/components/business/add-business-link';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import type {
  ActivityRow,
  DashboardSummary,
  WeeklyReportData,
} from '@tipme/contracts';
import { COLLECT_COPY } from '@tipme/contracts/copy';
import { Button, Skeleton, Slip, StandingWarning } from '@tipme/ui';
import { LoadFailed } from '@/components/dashboard/load-failed';
import { UsernameTakeBackBanner } from '@/components/dashboard/username-take-back-banner';
import { WhatsNewSlip } from '@/components/dashboard/whats-new-slip';
import { useRecipient } from '@/components/account/recipient-context';
import { ActivityList } from '@/components/dashboard/activity-list';
import { Moments } from '@/components/dashboard/moments';
import { PageCard } from '@/components/dashboard/page-card';
import { RecapTeaser } from '@/components/dashboard/recap-teaser';
import { TrendChart } from '@/components/dashboard/trend-chart';
import { TrialQuestion } from '@/components/dashboard/trial-question';
import { usePanel } from '@/components/dashboard/use-panel';
import { useBankTodoPlace } from '@/components/dashboard/use-bank-todo-place';
import { withAmount } from '@/components/dashboard/collect-status';
import { useWithdrawalQuote } from '@/components/dashboard/use-withdrawal-quote';
import { useWithdrawalInFlight } from '@/components/live/live-provider';
import { withdrawalInFlight } from '@/lib/quote-merge';
import { useArrivals, useBalanceRose } from '@/components/live/use-live-merge';
import { updatedLabel } from '@/lib/live-merge';
import { change } from '@/lib/money';
import { recipientReturned, trackOwnPage } from '@/lib/analytics';
import { usePaymentMode } from '@/components/payment-mode-context';
import { paymentModeCopy } from '@/lib/payment-mode-copy';
import { homeReminders, isPaymentAttention } from '@/lib/owner-attention';
import { OFFLINE_PROMPT, PUT_ONLINE, splitBankTodo } from '@/lib/poster-home';
import {
  collectBlocksWithdraw,
  collectLimitNote,
  hasCollectLimits,
  moneyBreakdown,
  readyFromQuote,
} from '@/lib/money-words';
import { tipsCoveredLine } from '@/lib/fee-waiver-recipient';
import { Money } from '@/components/money';
import { homeSetup, resetSetupSteps } from '@/lib/reset-setup';
import { naira } from '@/lib/money';
import { weekTeaserLabel } from '@/lib/iso-week';
import { useReferralConfig } from '@/lib/referral-client';
import { trialCardWaits } from '@/lib/trial-feedback';
import { useReadyByExpiry } from '@/lib/use-ready-by-expiry';

function Tile({
  label,
  current,
  previous,
  versus,
}: {
  label: string;
  current: string;
  previous: string;
  versus: string;
}) {
  const delta = change(current, previous);
  return (
    <div className="perf-tile">
      <span>{label}</span>
      <strong>
        <Money minor={current} />
      </strong>
      <span className={`perf-tile__change perf-tile__change--${delta.tone}`}>
        {delta.text}
        {delta.text !== '—' && delta.text !== 'New' && (
          <span className="sr-only"> compared with</span>
        )}
      </span>{' '}
      <span className="tm-hint">{versus}</span>
    </div>
  );
}

export default function DashboardHome() {
  // The shell reads the You collect status once for the whole dashboard (null for everyone not on it).
  const { profile, attention, paymentsNeedSetup, collect, collectKnown } =
    useRecipient();
  const copy = paymentModeCopy(usePaymentMode());
  // Referral links: null while the switch is off, and then More has no Referrals link.
  const referrals = useReferralConfig() !== null;
  // One loader per panel, each re-read on its live signals (and every resync or fallback poll).
  const balance = usePanel<DashboardSummary>('/v1/me/dashboard', {
    live: ['tips.changed', 'withdrawals.changed'],
  });
  // The full quote asks the payment partner: read once per visit. A withdrawal change re-reads
  // only TipMe's side of it, never the partner (use-withdrawal-quote.ts).
  const quote = useWithdrawalQuote(['withdrawals.changed']);
  const recent = usePanel<ActivityRow[]>('/v1/me/activity', {
    live: ['tips.changed', 'withdrawals.changed'],
  });
  // A withdrawal of theirs on its way: its signals are re-read at once (live-refetch.ts).
  useWithdrawalInFlight(() =>
    withdrawalInFlight(recent.data?.filter((row) => row.kind === 'withdrawal')),
  );
  const week = usePanel<{ week: string; data: WeeklyReportData }[]>(
    '/v1/me/reports',
    { live: ['reports.changed'] },
  );
  const summary = balance.data;
  const activity = recent.data;
  // On a phone the add-bank to-do leads the page, above the setup card, if it is known when the page
  // body first paints (decided once per visit, so it never pushes the page down); else it waits in
  // the reminders. Drawn in exactly one place (bankTodoPlacement).
  const bankPlace = useBankTodoPlace(
    Boolean(summary && activity),
    homeReminders(attention).some((item) => item.id === 'add_bank'),
  );
  const { arriving, highlighted } = useArrivals(activity);
  const balanceRose = useBalanceRose(summary);
  const latestWeek = week.data?.[0] ?? null;
  // By its dates, and gone once it is more than a week old (UI-12). The time is read once, when
  // Home opens: a week card doesn't need to expire while it is on screen.
  const [openedAt] = useState(() => Date.now());
  const weekLabel = latestWeek
    ? weekTeaserLabel(latestWeek.week, openedAt)
    : null;
  // You collect (plan Task 14, spec §2.1): null for everyone not on it, so nothing below changes.
  const [shared, setShared] = useState('');
  const firstName = profile.displayName.split(/\s+/)[0];

  // A recipient coming back counts once per Lagos day per browser, with no handle or id.
  useEffect(recipientReturned, []);

  const share = async () => {
    const url = `${location.origin}/@${profile.handle}`;
    trackOwnPage('recipient_shared_link', {
      handle: profile.handle,
      surface: 'dashboard',
    });
    try {
      if (navigator.share)
        await navigator.share({ title: `Tip ${firstName} on TipMe`, url });
      else {
        await navigator.clipboard.writeText(url);
        setShared('Link copied');
      }
    } catch {
      // The supporter closed the share sheet.
    }
  };

  // A passed "Ready to withdraw by" time is redrawn as plain Arriving, even with nothing live (G1).
  useReadyByExpiry(summary?.arrivingReadyAt);

  // Only a first load that failed blanks the page; a failed refresh keeps the last numbers.
  if (balance.error === 'load' || recent.error === 'load')
    return (
      <LoadFailed
        title="We couldn’t load your dashboard"
        onRetry={() => Promise.all([balance.reload(), recent.reload()])}
      />
    );
  if (!summary || !activity) return <Skeleton label="Loading your numbers" />;
  const firstDay = activity.length === 0 && summary.availableMinor === '0';
  const profileDetailsComplete =
    profile.displayName !== profile.handle &&
    Boolean(profile.role?.trim() || profile.bio?.trim());
  // The first payment-related notice, if any (they are listed most urgent first).
  const paymentTodo = attention?.find(isPaymentAttention);
  const pageReady =
    profileDetailsComplete && profile.pageState === 'live' && !paymentTodo;
  const live = profile.pageState === 'live';
  // Taken offline (or never put online), not paused by TipMe: the owner can put it online (#17).
  const offline = profile.pageState === 'not_live' && !profile.suspended;
  // When the figures on screen were last read: the older of the two that failed to refresh.
  const lastRead = [balance, recent]
    .filter((panel) => panel.error === 'refresh' && panel.updatedAt)
    .map((panel) => panel.updatedAt as Date)
    .sort((a, b) => a.getTime() - b.getTime())[0];
  // One total and one line (flow fixes #9): everything that is theirs (arriving, kept, ready and
  // on hold), the same figure as Withdraw's, and under it what the withdrawal quote allows now (the
  // rule Withdraw uses). A quote that is loading or failed says no line rather than guessing.
  const money = moneyBreakdown({
    summary,
    ...readyFromQuote({
      availableMinor: summary.availableMinor,
      withdrawalsAvailable: summary.withdrawalsAvailable,
      quote: quote.data && !quote.error ? quote.data : null,
      needsCheck: quote.needsCheck,
      // Withdraw's own rule (fix round 1, M3): no bank yet, or the bank to add again.
      collectBlocked: collectBlocksWithdraw(collect),
      collectLimits: hasCollectLimits(collect),
      // G1 item 5: "Daily limit" once only the daily limit applies.
      limitNote: collectLimitNote(collect),
    }),
  });
  const balanceMinor = money.totalMinor;
  const collectNotice = collect?.paused ? (
    <StandingWarning
      title={COLLECT_COPY.pausedRecipient}
      className="collect-paused"
      actions={
        // Bank details already being checked: Withdraw says so; there is nothing to add.
        !collect.bank && (
          <Link
            className="tm-button tm-button--continue"
            href="/dashboard/withdraw"
          >
            {COLLECT_COPY.withdrawNoBank}
          </Link>
        )
      }
    />
  ) : collect &&
    !collect.verified &&
    !collect.bank &&
    // One prompt: the add-bank to-do (same read) replaces this line when it shows, and the line
    // waits for the reminders to be known so it never paints and then swaps.
    attention !== null &&
    // Sign-ups paused (owner, 18 Dec 2026): "tips start soon" says it, never "take tips now".
    !homeReminders(attention).some(
      (item) => item.id === 'add_bank' || item.id === 'tips_start_soon',
    ) ? (
    <p className="collect-line">
      {COLLECT_COPY.dashboardNoBank}{' '}
      <Link href="/dashboard/withdraw">{COLLECT_COPY.withdrawNoBank}</Link>
    </p>
  ) : null;
  // A dispute on one of their tips holds part of their balance (spec §6.2, §10), while it does.
  const disputeNotice = collect && collect.disputeHeldMinor !== '0' && (
    <Slip
      tone="neutral"
      title={withAmount(COLLECT_COPY.disputeHold, collect.disputeHeldMinor)}
      className="collect-dispute"
    />
  );

  // Fee waivers (spec 2026-11-23 §7, W17): said only while a new tip would be waived.
  const tipsCovered = tipsCoveredLine(summary.tipFeeWaiver);
  const feeWaiverNotice = tipsCovered && (
    <Slip
      tone="neutral"
      title={tipsCovered}
      className="fee-waiver-slip"
      data-testid="tip-fee-waiver"
    />
  );

  // The setup steps both setup blocks share: going live, and payments as they stand.
  const goLiveStep = (
    <li>
      <div>
        <strong>Put your page online</strong>
        <p>You can take it offline again whenever you want.</p>
      </div>
      {live ? (
        <span className="recipient-setup__done">Live</span>
      ) : (
        <Link
          className="tm-button tm-button--continue"
          href="/dashboard/settings"
        >
          Go live
        </Link>
      )}
    </li>
  );
  // Nothing until known, so the step never flips from one story to another. A recipient on You
  // collect has nothing to set up: TipMe takes their tips.
  const paymentStep =
    collect ||
    !collectKnown ||
    paymentsNeedSetup === null ? null : paymentsNeedSetup ? (
      <li>
        <div>
          <strong>Set up payments</strong>
          <p>{paymentTodo ? paymentTodo.body : copy.dashboardPaymentStep}</p>
        </div>
        {paymentTodo ? (
          paymentTodo.action ? (
            <Link href={paymentTodo.action.href}>
              {paymentTodo.action.label}
            </Link>
          ) : (
            <span>
              {paymentTodo.id === 'payments_checking' ? 'Checking' : 'To do'}
            </span>
          )
        ) : (
          <span className="recipient-setup__done">Done</span>
        )}
      </li>
    ) : (
      <li>
        <div>
          <strong>Set up payments and payouts</strong>
          <p>
            You can’t set this up yet. Real payments and payouts stay off until
            TipMe opens them.
          </p>
        </div>
        <span>Coming later</span>
      </li>
    );
  const setup = homeSetup({ afterReset: profile.afterReset, firstDay });
  // UI-08: a reminder that stops nothing (the recovery email) comes after the balance or the setup
  // steps, never before them; the shell leaves it to Home.
  const { top: bankTop, rest: reminders } = splitBankTodo(
    homeReminders(attention),
    bankPlace,
  );
  const bankTopSlip = bankTop && (
    <section
      className="owner-attention owner-attention--home"
      aria-label="Bank account"
    >
      <Slip tone="neutral" title={bankTop.title}>
        {bankTop.body}
        {bankTop.action && (
          <>
            {' '}
            <Link
              className="tm-button tm-button--primary owner-attention__action"
              href={bankTop.action.href}
            >
              {bankTop.action.label}
            </Link>
          </>
        )}
      </Slip>
    </section>
  );
  const reminderSlips = reminders.length > 0 && (
    <section
      className="owner-attention owner-attention--home"
      aria-label="Reminders"
    >
      {reminders.map((item) => (
        <Slip key={item.id} tone="neutral" title={item.title}>
          {item.body}
          {item.action && (
            <>
              {' '}
              <Link
                className="tm-button tm-button--primary owner-attention__action"
                href={item.action.href}
              >
                {item.action.label}
              </Link>
            </>
          )}
        </Slip>
      ))}
    </section>
  );
  // The dashboard trial's question card: nothing for anyone outside it. A bank to-do comes first, so
  // the card goes under the reminders when it is one of them.
  const cardLast = reminders.some((item) => item.id === 'add_bank');
  const question = (
    <TrialQuestion
      look="today"
      waits={trialCardWaits({
        attention,
        collect,
        collectKnown,
        suspended: profile.suspended,
        withdrawals: activity.filter((row) => row.kind === 'withdrawal'),
        needsCheck: quote.needsCheck,
        now: new Date(openedAt),
      })}
    />
  );
  const BalanceHeading = setup === 'reset' ? 'h2' : 'h1';

  const shareStatus = (
    <p role="status" className="tm-hint dashboard-share-status">
      {shared}
    </p>
  );
  const refreshNote = lastRead && (
    <p className="tm-hint dashboard-refresh-note">{updatedLabel(lastRead)}</p>
  );

  return (
    <div className="dashboard-home">
      <div className="dashboard-home__main">
        <UsernameTakeBackBanner />
        <WhatsNewSlip />
        {collectNotice}
        {disputeNotice}
        {feeWaiverNotice}
        {bankTopSlip}
        {!cardLast && question}
        {setup === 'reset' && (
          <section
            className="first-day recipient-setup"
            aria-labelledby="next"
            data-testid="reset-setup"
          >
            <div>
              <h1 id="next">Your page isn&apos;t set up yet</h1>
            </div>
            <ol className="recipient-setup__steps">
              {resetSetupSteps(profile).map((step) => (
                <li key={step.id}>
                  <div>
                    <strong>{step.title}</strong>
                  </div>
                  {step.done ? (
                    <span className="recipient-setup__done">Done</span>
                  ) : (
                    <Link href={step.href}>{step.action}</Link>
                  )}
                </li>
              ))}
              {paymentStep}
              {goLiveStep}
            </ol>
          </section>
        )}
        {setup === 'reset' && firstDay ? null : setup === 'first-day' ? (
          <section className="first-day recipient-setup" aria-labelledby="next">
            <div>
              <h1 id="next">
                {pageReady
                  ? 'Your page is ready to share'
                  : 'Get your page ready to share'}
              </h1>
              <p>
                {pageReady
                  ? 'Your page is live. Share your link or QR code so supporters can find you.'
                  : offline
                    ? OFFLINE_PROMPT
                    : 'Set up the page supporters will see, then share your link or QR code.'}
              </p>
            </div>
            <ol className="recipient-setup__steps">
              <li>
                <div>
                  <strong>Make your page feel like you</strong>
                  <p>
                    Add what you do and a short introduction. A photo is
                    optional.
                  </p>
                </div>
                {profileDetailsComplete ? (
                  <span className="recipient-setup__done">Done</span>
                ) : (
                  <Link href="/dashboard/settings">Edit page</Link>
                )}
              </li>
              {goLiveStep}
              {paymentStep}
              <li className={live ? undefined : 'recipient-setup__later'}>
                <div>
                  <strong>Share your link or QR</strong>
                  <p>Let people know where to send their tips.</p>
                </div>
                {live ? (
                  <Link href="/dashboard/qr">Sharing tools</Link>
                ) : (
                  <span>After going live</span>
                )}
              </li>
            </ol>
          </section>
        ) : (
          <>
            <header className="dashboard-greeting">
              <p>Hello, {firstName}.</p>
            </header>
            {/* The balance as an object, with the things you do with it inside. */}
            <section className="balance-card" aria-labelledby="balance-label">
              <div className="balance-card__figures">
                <BalanceHeading
                  id="balance-label"
                  className="balance-card__label"
                >
                  Your balance
                </BalanceHeading>
                {/* One element, never animated: a refetch must not imply money that is not confirmed.
                    A rise gets a 1 s highlight on the wrapper, never on the number. */}
                <span
                  className={`balance-card__figure${balanceRose ? ' balance-card__figure--rose' : ''}`}
                >
                  <strong data-testid="balance">
                    <Money minor={balanceMinor} />
                  </strong>
                </span>
                {money.readyLine && (
                  <span className="balance-card__note" data-testid="ready-line">
                    {money.readyLine}
                  </span>
                )}
                {/* G1 item 1: when the arriving money is ready, once known. No amount. */}
                {money.readyByLine && (
                  <span className="balance-card__note" data-testid="ready-by">
                    {money.readyByLine}
                  </span>
                )}
                {/* You collect with no bank: #536's words, the bank to-do says what to do. */}
                {summary.keptMinor !== '0' && (
                  <span className="balance-card__note" data-testid="kept">
                    <Money minor={summary.keptMinor} />{' '}
                    {COLLECT_COPY.balanceNote}
                  </span>
                )}
                {refreshNote}
              </div>
              <nav className="dashboard-actions" aria-label="Actions">
                <Link
                  className="tm-button tm-button--continue balance-card__withdraw"
                  href="/dashboard/withdraw"
                >
                  Withdraw
                </Link>
                {/* Offline, there is no link to share yet (audit #17). */}
                {!offline ? (
                  <Button variant="secondary" onClick={() => void share()}>
                    Share link
                  </Button>
                ) : (
                  <Link
                    className="tm-button tm-button--secondary"
                    href="/dashboard/settings#page"
                  >
                    {PUT_ONLINE}
                  </Link>
                )}
                {!offline && (
                  <Link
                    className="tm-button tm-button--secondary"
                    href="/dashboard/qr"
                  >
                    Show QR
                  </Link>
                )}
              </nav>
              {!offline ? (
                shareStatus
              ) : (
                <p className="tm-hint dashboard-share-status">
                  {OFFLINE_PROMPT}
                </p>
              )}
            </section>
          </>
        )}
        {/* One place in the tree on a first day and after it, so a first tip never closes the card's
            open sheet. */}
        {reminderSlips}
        {cardLast && question}
        {!firstDay && (
          <>
            <section
              aria-labelledby="performance-title"
              className="performance"
            >
              <h2 id="performance-title" className="sr-only">
                Your numbers
              </h2>
              <div className="perf-tiles">
                <Tile
                  label="Today"
                  current={summary.today}
                  previous={summary.yesterday}
                  versus="vs yesterday"
                />
                <Tile
                  label="This week"
                  current={summary.thisWeek}
                  previous={summary.lastWeek}
                  versus="vs last week"
                />
              </div>
              <TrendChart days={summary.last7Days} />
              <Link className="performance__more" href="/dashboard/earnings">
                See your earnings
              </Link>
            </section>
            <section
              aria-labelledby="recent-title"
              className="dashboard-recent"
            >
              <div className="dashboard-recent__head">
                <h2 id="recent-title">Your tips</h2>
                <Link href="/dashboard/tips">See all tips</Link>
              </div>
              <ActivityList
                rows={activity}
                arriving={arriving}
                highlighted={highlighted}
              />
            </section>
          </>
        )}
      </div>
      <aside className="dashboard-home__side" aria-label="Your page">
        <PageCard profile={profile} />
        {firstDay && (
          <div className="first-day-balance">
            <span>Your balance:</span>{' '}
            <strong data-testid="balance">
              <Money minor={balanceMinor} />
            </strong>
            {shareStatus}
          </div>
        )}
        {latestWeek && weekLabel && (
          <Link
            className="week-teaser"
            href={`/dashboard/reports/${latestWeek.week}`}
          >
            <strong>{weekLabel}</strong>
            <span className="week-teaser__figure money">
              {naira(latestWeek.data.totalNetMinor)}
            </span>
            <span>
              from {latestWeek.data.tipCount}{' '}
              {latestWeek.data.tipCount === 1 ? 'tip' : 'tips'}
              <b>See your week</b>
            </span>
          </Link>
        )}
        {profile.plan === 'pro' && <RecapTeaser />}
        <Moments />
        <nav className="dashboard-more" aria-label="More">
          <Link href="/dashboard/campaigns">Campaigns</Link>
          {/* Phones reach Referrals from here: the tab bar keeps four items. */}
          {referrals && <Link href="/dashboard/referrals">Referrals</Link>}
          <Link href="/dashboard/help">Get help</Link>
        </nav>
        <AddBusinessLink />
      </aside>
    </div>
  );
}
