'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState, useSyncExternalStore } from 'react';
import type {
  ActivityRow,
  DashboardSummary,
  WeeklyReportData,
} from '@tipme/contracts';
import { COLLECT_COPY, MONEY_WORDS } from '@tipme/contracts/copy';
import { Money } from '@/components/money';
import { useRecipient } from '@/components/account/recipient-context';
import { withAmount } from '@/components/dashboard/collect-status';
import { usePanel } from '@/components/dashboard/use-panel';
import { useBankTodoPlace } from '@/components/dashboard/use-bank-todo-place';
import { UsernameTakeBackBanner } from '@/components/dashboard/username-take-back-banner';
import { useWithdrawalQuote } from '@/components/dashboard/use-withdrawal-quote';
import { useLatestNotes } from '@/components/dashboard/week-notes';
import { WhatsNewSlip } from '@/components/dashboard/whats-new-slip';
import {
  Banner,
  Chip,
  GiantMoney,
  NotePaper,
  Pill,
  Stamp,
  Tape,
} from '@/components/dashboard-poster';
import type { TapeItem } from '@/components/dashboard-poster/tape';
import { PosterStage } from '@/components/dashboard-poster/poster-stage';
import { PosterSticker } from '@/components/dashboard-poster/poster-sticker';
import { useShareLink } from '@/components/dashboard-poster/use-share-link';
import {
  PosterHomeLower,
  PosterHomePit,
  PosterHomeSetup,
} from '@/components/dashboard-poster/lower';
import { useOnline } from '@/components/use-online';
import { useWithdrawalInFlight } from '@/components/live/live-provider';
import { useArrivals } from '@/components/live/use-live-merge';
import { recipientReturned } from '@/lib/analytics';
import { formatNaira } from '@/lib/demo-amount';
import { tipsCoveredLine } from '@/lib/fee-waiver-recipient';
import { weekTeaserLabel } from '@/lib/iso-week';
import { resolveContext, type Special } from '@/lib/landing/context';
import { updatedLabel } from '@/lib/live-merge';
import { change } from '@/lib/money';
import { homeReminders } from '@/lib/owner-attention';
import { bannerIcon } from '@/lib/poster-banners';
import {
  chipLine,
  emptyHint,
  greeting,
  HIDE_BALANCE_KEY,
  keepLine,
  moneyActions,
  notesPile,
  posterCopyState,
  posterHomeState,
  shownBalanceMinor,
  splitBankTodo,
  newTape,
  NOTE_SPOTS,
  noteWhen,
  OFFLINE_PROMPT,
  PUT_ONLINE,
  tapeItems,
  todaySentence,
  todayTipCount,
  withdrawPill,
} from '@/lib/poster-home';
import {
  collectBlocksWithdraw,
  collectLimitNote,
  hasCollectLimits,
  moneyBreakdown,
  readyFromQuote,
} from '@/lib/money-words';
import { withdrawalInFlight } from '@/lib/quote-merge';
import { usePlanFees } from '@/lib/use-plan-fees';
import { withdrawableNow, withdrawState } from '@/lib/withdraw-state';
import { useHold } from './use-hold';
import { useTipMoment } from './use-tip-moment';
import { TipAct } from '@/components/dashboard-poster/withdraw/tip-act';
import {
  ghostHold,
  hintDone,
  HintTip,
  playOnce,
  useHint,
} from '@/components/dashboard-poster/hints';
import { HINT_WORDS } from '@/lib/dashboard-hints';
import { readDashboardLite } from '@/lib/dashboard-lite';
import { useReadyByExpiry } from '@/lib/use-ready-by-expiry';

const WITHDRAW = '/dashboard/withdraw';
const BANK_SETTINGS = '/dashboard/settings#get-paid';

/** Minor units as the API sends them: a whole number, maybe negative. */
const isMinor = (value: unknown): value is string =>
  typeof value === 'string' && /^-?\d+$/.test(value);

/**
 * The amounts Home turns into numbers. One that isn't a whole number of kobo would throw, so the
 * summary is then treated as a failed read rather than crashing Home or showing a wrong ₦0.
 */
const summaryReadable = (summary: DashboardSummary) =>
  [
    summary.availableMinor,
    summary.confirmingMinor,
    summary.keptMinor,
    summary.onItsWayMinor,
    summary.refundHeldMinor,
    // In the total too; absent from an API before fix round 1 (I4) or G1, read as "0".
    summary.disputeHeldMinor ?? '0',
    summary.refundReservedMinor ?? '0',
    summary.today,
    summary.yesterday,
    summary.thisWeek,
    summary.lastWeek,
  ].every(isMinor);

/** The eye's choice, kept in this browser under HIDE_BALANCE_KEY ('1' when hidden). */
const hideListeners = new Set<() => void>();
function subscribeHidden(listener: () => void) {
  hideListeners.add(listener);
  window.addEventListener('storage', listener);
  return () => {
    hideListeners.delete(listener);
    window.removeEventListener('storage', listener);
  };
}
function readHidden(): boolean {
  try {
    return localStorage.getItem(HIDE_BALANCE_KEY) === '1';
  } catch {
    return false;
  }
}
function writeHidden(hidden: boolean) {
  try {
    if (hidden) localStorage.setItem(HIDE_BALANCE_KEY, '1');
    else localStorage.removeItem(HIDE_BALANCE_KEY);
  } catch {
    // Storage refused (private mode): the choice lasts until the page is left.
  }
  hideListeners.forEach((listener) => listener());
}

/**
 * The visitor's context as the landing page reads it (lib/landing/context.ts): today's special
 * date (festive season, Valentine's Day, Independence Day) and their local currency's symbol for
 * the coin sticker. The browser's clock and `?date=`/`?cur=` for previews. Read after hydration
 * (null on the server and in the first paint), so the two never differ.
 */
const noSubscribe = () => () => undefined;
const contextKey = (now: Date) => {
  const c = resolveContext({
    now,
    search: location.search,
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    language: navigator.language,
  });
  return `${c.special ?? ''}|${c.sym}`;
};
function usePosterContext(now: Date): { special: Special; sym: string } {
  const key = useSyncExternalStore(
    noSubscribe,
    () => contextKey(now),
    () => '|₦',
  );
  const [special, sym] = key.split('|');
  return { special: (special || null) as Special, sym: sym || '₦' };
}

/** A hero sticker's place (the reference's stk() styles) and tilt. */
const stickerSpot = (
  top: string | undefined,
  at: { left?: string; right?: string; bottom?: string },
  tilt: number,
) => ({ top, ...at, '--sr': `${tilt}deg` }) as React.CSSProperties;

/**
 * A line under the balance that names an amount (the ready line, the kept line): with Hide balance
 * on, its amount blurs and screen readers hear it is hidden, as the total's does (fix round 1, M4).
 * With no amount (`minor` null) it is `text` as it is.
 */
function HideableAmountLine({
  testId,
  hidden,
  minor,
  text,
  sentence,
}: {
  testId: string;
  hidden: boolean;
  minor: string | null;
  text: string | null;
  sentence: (amount: string) => string;
}) {
  if (minor === null)
    return (
      <p className="dp-pend" data-testid={testId}>
        {text}
      </p>
    );
  if (!hidden)
    return (
      <p className="dp-pend" data-testid={testId}>
        {withAmount(sentence, minor)}
      </p>
    );
  const mark = '\u0000';
  const [before = '', after = ''] = sentence(mark).split(mark);
  return (
    <p className="dp-pend dp-hidden" data-testid={testId}>
      {before}
      <span className="dp-sr">Amount hidden</span>
      <span className="dp-amt" aria-hidden="true">
        <Money minor={minor} />
      </span>
      {after}
    </p>
  );
}

/** The reference's eye: struck through ("eyeoff") while the amount shows, open while it is hidden. */
function EyeIcon({ hidden }: { hidden: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {hidden ? (
        <>
          <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" />
          <circle cx="12" cy="12" r="3" />
        </>
      ) : (
        <path d="M3 3l18 18M10.6 5.1A10 10 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-3.2 4M6.6 6.6C3.7 8.5 2 12 2 12s3.6 7 10 7a9.7 9.7 0 0 0 5.4-1.6M9.9 9.9a3 3 0 0 0 4.2 4.2" />
      )}
    </svg>
  );
}

/** The sentence under the number, with its one highlighted word or words. */
function Sentence({
  text,
  highlight,
}: {
  text: string;
  highlight: string | null;
}) {
  const at = highlight ? text.indexOf(highlight) : -1;
  if (!highlight || at === -1) return <p className="dp-say dp-rl">{text}</p>;
  return (
    <p className="dp-say dp-rl">
      {text.slice(0, at)}
      <em>{highlight}</em>
      {text.slice(at + highlight.length)}
    </p>
  );
}

/**
 * The dashboard Home in the poster style (plan 2026-12-12-dashboard-poster-home, SCREENS.md §1),
 * without the 3D stage. It reads the same panels as today's Home (home-view.tsx) and says the same
 * money notices, and the hold on the balance only opens Withdraw: it never sends money.
 */
export default function PosterHome() {
  // The shell reads the You collect status once for the whole dashboard.
  const { profile, attention, collect, collectKnown } = useRecipient();
  const router = useRouter();
  const balance = usePanel<DashboardSummary>('/v1/me/dashboard', {
    live: ['tips.changed', 'withdrawals.changed'],
  });
  const quote = useWithdrawalQuote(['withdrawals.changed']);
  const recent = usePanel<ActivityRow[]>('/v1/me/activity', {
    live: ['tips.changed', 'withdrawals.changed'],
  });
  useWithdrawalInFlight(() =>
    withdrawalInFlight(recent.data?.filter((row) => row.kind === 'withdrawal')),
  );
  const week = usePanel<{ week: string; data: WeeklyReportData }[]>(
    '/v1/me/reports',
    { live: ['reports.changed'] },
  );
  const activity = recent.data;
  const { arriving, highlighted } = useArrivals(activity);
  // A tip landing while Home is open plays its moment (MOTION §4, reference tipAct).
  const shownNow =
    balance.data && summaryReadable(balance.data)
      ? BigInt(shownBalanceMinor(balance.data))
      : null;
  const tipMoment = useTipMoment(activity, shownNow);
  const lite = useSyncExternalStore(
    noSubscribe,
    () => readDashboardLite(window),
    () => false,
  );
  const fees = usePlanFees();
  const notes = useLatestNotes(NOTE_SPOTS.length);
  const hidden = useSyncExternalStore(subscribeHidden, readHidden, () => false);
  const [openedAt] = useState(() => new Date());
  const { share, shared } = useShareLink();
  const { special, sym: currencySymbol } = usePosterContext(openedAt);
  const firstName = profile.displayName.split(/\s+/)[0] ?? profile.displayName;
  const latestWeek = week.data?.[0] ?? null;
  // By its dates, and gone once it is more than a week old (UI-12), from when Home opened.
  const weekLabel = latestWeek
    ? weekTeaserLabel(latestWeek.week, openedAt.getTime())
    : null;

  // A recipient coming back counts once per Lagos day per browser, with no handle or id.
  useEffect(recipientReturned, []);

  const readable = balance.data ? summaryReadable(balance.data) : true;
  // Home waits for both reads, so a new account never flashes the stamps of a returning one.
  const summary = readable && activity ? balance.data : null;
  const failed =
    balance.error === 'load' || recent.error === 'load' || !readable;

  // The same inputs today's Home and Withdraw give, so the three never disagree.
  const quoteNow = quote.data && !quote.error ? quote.data : null;
  const withdrawalsAvailable = summary?.withdrawalsAvailable ?? false;
  const withdraw = withdrawState({
    withdrawalsAvailable,
    quote: quoteNow,
    needsCheck: quote.needsCheck,
  });
  const withdrawable =
    summary && quoteNow
      ? withdrawableNow({
          availableMinor: summary.availableMinor,
          withdrawalsAvailable,
          quote: quoteNow,
          needsCheck: quote.needsCheck,
        })
      : BigInt(0);
  const activityCount = activity ? activity.length : null;
  // The number, its notes, the sentence and the stamps: as soon as the summary and activity are read.
  const story = posterCopyState({ summary, activityCount });
  // The pills and the hold: only once the quote answered or failed, as today's Home decides its
  // Withdraw button, so no pill flashes Withdraw and then "Add a bank account to withdraw".
  const state = posterHomeState({
    summary,
    failed,
    activityCount,
    hasBank: withdraw.kind !== 'no_destination',
    needsCheck: withdraw.kind === 'needs_check',
    quoteSettled:
      quote.data !== null || quote.error !== null || quote.needsCheck,
    withdrawable,
  });
  const settled = state !== 'loading';
  const online = useOnline();
  // Offline: the hold is off and Withdraw waits, saying why (SCREENS §1 offline).
  const { holdable, withdrawReason } = moneyActions({
    online,
    state,
    withdrawable,
  });
  const { attach, holding, handlers } = useHold(() => {
    hintDone('H1');
    router.push(WITHDRAW);
  }, holdable);
  // The hints (owner, 15 Dec 2026): H1 on the balance line while it can be held, then H2 (the eye)
  // once H1 has gone, never both; H2 never starts while the balance is already hidden. H4 above the
  // notes, mouse words with a mouse.
  const [eyeTapped, setEyeTapped] = useState(false);
  const h1 = useHint('H1', holdable);
  const h2 = useHint('H2', settled && !h1 && (!hidden || eyeTapped));
  // Never for a new account: its placeholder note can't be dragged.
  const h4 = useHint(
    'H4',
    Boolean(summary) &&
      story !== 'loading' &&
      notesPile(story, notes) === 'notes' &&
      notes?.state === 'read',
  );
  // The add-bank to-do alone moves up under the greeting on a phone, if it is known when the content
  // first paints (decided once per visit, so it never pushes the content down); else it waits in
  // Reminders. Drawn in exactly one place (bankTodoPlacement).
  const bankPlace = useBankTodoPlace(
    Boolean(summary) && story !== 'loading',
    homeReminders(attention).some((item) => item.id === 'add_bank'),
  );
  const fine = useSyncExternalStore(
    noSubscribe,
    () => matchMedia('(hover: hover) and (pointer: fine)').matches,
    () => false,
  );

  // A passed "Ready to withdraw by" time is redrawn as plain Arriving, even with nothing live (G1).
  useReadyByExpiry(summary?.arrivingReadyAt);
  if (state === 'failed')
    return (
      <div className="dp">
        {/* SCREENS §1 failed: a black scene block, one white pill and a way to tell us. */}
        <section className="dp-failed" aria-labelledby="dp-failed">
          <h1 id="dp-failed">That didn’t load.</h1>
          <div className="dp-failed-acts">
            <Pill
              tone="white"
              onClick={() =>
                void Promise.all([balance.reload(), recent.reload()])
              }
            >
              Try again
            </Pill>
            <Link className="dp-failed-link" href="/dashboard/help">
              Tell us
            </Link>
          </div>
        </section>
      </div>
    );

  const offline = attention?.find((item) => item.id === 'page_offline');
  const rates =
    fees.state === 'read'
      ? {
          freeBps: Math.round(fees.fees.freePercent * 100),
          proBps: Math.round(fees.fees.proPercent * 100),
        }
      : null;
  // Fee waivers (spec 2026-11-23 §7, W17): said only while a new tip would be waived.
  const tipsCovered = summary ? tipsCoveredLine(summary.tipFeeWaiver) : null;
  const chip = chipLine({
    offline: Boolean(offline),
    special,
    waiverOn: tipsCovered !== null,
    keep: keepLine(profile.plan ?? 'free', rates),
  });
  const isNew = state === 'new';
  const shownMinor = summary ? shownBalanceMinor(summary) : '0';
  // One total and one line under it (flow fixes #9), as Withdraw's top figure: what the quote
  // allows now, said once the quote answers (never guessed while it loads or failed).
  const money = summary
    ? moneyBreakdown({
        summary,
        ...readyFromQuote({
          availableMinor: summary.availableMinor,
          withdrawalsAvailable,
          quote: quoteNow,
          needsCheck: quote.needsCheck,
          // Withdraw's own rule (fix round 1, M3): no bank yet, or the bank to add again.
          collectBlocked: collectBlocksWithdraw(collect),
          collectLimits: hasCollectLimits(collect),
          // G1 item 5: "Daily limit" once only the daily limit applies.
          limitNote: collectLimitNote(collect),
        }),
      })
    : null;
  const daySentence =
    summary && story !== 'loading'
      ? todaySentence(story, {
          todayMinor: summary.today,
          weekMinor: summary.thisWeek,
          tipsToday: todayTipCount(activity ?? [], openedAt),
          latestNote:
            notes?.state === 'read' ? (notes.notes[0]?.note ?? null) : null,
        })
      : null;
  // Offline, a new page is asked to go online, not to share (audit #17).
  const sentence =
    daySentence && story === 'new' && offline
      ? { text: OFFLINE_PROMPT, highlight: 'online' }
      : daySentence;
  const hint = summary ? emptyHint(story) : null;
  const pile = story === 'loading' ? 'nothing' : notesPile(story, notes);
  const reminders = homeReminders(attention);
  const { top: bankTop, rest: restReminders } = splitBankTodo(
    reminders,
    bankPlace,
  );
  // When the figures on screen were last read: the older of the two that failed to refresh.
  const lastRead = [balance, recent]
    .filter((panel) => panel.error === 'refresh' && panel.updatedAt)
    .map((panel) => panel.updatedAt as Date)
    .sort((a, b) => a.getTime() - b.getTime())[0];
  // The tapes: the newest paid tips, or (none yet, once read) the reference's share lines.
  const recentTips = tapeItems(activity ?? []);
  const tape: TapeItem[] = !summary
    ? []
    : recentTips.length > 0
      ? recentTips.map((tip) => ({
          id: tip.id,
          content: (
            <>
              <b>{tip.amount}</b> from {tip.who}
            </>
          ),
        }))
      : newTape(Boolean(offline)).map((line) => ({
          id: line,
          content: line.startsWith('A little tip') ? (
            <>
              <b>A little tip</b>
              {line.slice('A little tip'.length)}
            </>
          ) : (
            line
          ),
        }));

  // The hold's name carries the amount (or that it is hidden), since a name replaces the content.
  const balanceName = hidden
    ? 'Your balance, amount hidden'
    : `Your balance, ${formatNaira(shownMinor)}`;

  const sharePill = (tone: 'white' | 'black') => (
    <Pill tone={tone} icon="share" onClick={() => void share()}>
      Share link
    </Pill>
  );
  const offlinePill = offline && (
    <Pill
      tone={isNew ? 'white' : 'black'}
      href={offline.action?.href ?? '/dashboard/settings#page'}
    >
      {PUT_ONLINE}
    </Pill>
  );
  const pills = isNew ? (
    (offlinePill ?? sharePill('white'))
  ) : (
    <>
      {withdrawPill(state, withdrawReason) === 'add-bank' ? (
        <Pill
          tone="white"
          // You collect adds its bank on Withdraw; a direct page adds it on Settings' own card.
          href={collect ? WITHDRAW : (withdraw.notice.href ?? BANK_SETTINGS)}
        >
          Add bank account
        </Pill>
      ) : withdrawPill(state, withdrawReason) === 'disabled' ? (
        <Pill tone="white" icon="withdraw" disabled>
          {withdrawReason}
        </Pill>
      ) : (
        <Pill tone="white" icon="withdraw" href={WITHDRAW}>
          Withdraw
        </Pill>
      )}
      {offlinePill || sharePill('black')}
      {!offline && (
        <Pill tone="outline" icon="qr" href="/dashboard/qr">
          Show QR
        </Pill>
      )}
    </>
  );
  const stampChange = (current: string, previous: string, versus: string) => {
    const delta = change(current, previous);
    return {
      text: `${delta.text} ${versus}`,
      tone: delta.tone === 'flat' ? '' : delta.tone,
    };
  };

  // Today's Home's money notices (home-view.tsx), word for word, as the reference's banners, most
  // blocking first. All of them show: hiding a money notice would leave something untrue on screen.
  const collectPaused = collect?.paused ? (
    <Banner
      icon="pause"
      title={COLLECT_COPY.pausedRecipient}
      testId="collect-paused"
      // Bank details already being checked: Withdraw says so; there is nothing to add.
      action={
        collect.bank
          ? undefined
          : { label: COLLECT_COPY.withdrawNoBank, href: WITHDRAW }
      }
    />
  ) : null;
  const checkNotice = state === 'check' && (
    // Withdraw's own notice and action for it: re-read the full quote ("Check again").
    <Banner
      icon={bannerIcon('withdraw-check')}
      title={withdraw.notice.title}
      testId="withdraw-check"
      action={{ label: 'Check again', onClick: () => void quote.reload() }}
    >
      {withdraw.notice.body}
    </Banner>
  );
  // One prompt: the add-bank to-do (same read) replaces this line when it shows, and the line waits
  // for the reminders to be known so it never paints and then swaps.
  // Sign-ups paused (owner, 18 Dec 2026): "tips start soon" says it, never "take tips now".
  const collectNoBank = attention !== null &&
    !reminders.some(
      (item) => item.id === 'add_bank' || item.id === 'tips_start_soon',
    ) &&
    collect &&
    !collect.paused &&
    !collect.verified &&
    !collect.bank && (
      <Banner
        icon="info"
        title={COLLECT_COPY.dashboardNoBank}
        action={{ label: COLLECT_COPY.withdrawNoBank, href: WITHDRAW }}
      />
    );
  // A dispute on one of their tips holds part of their balance (spec §6.2, §10), while it does.
  const disputeNotice = collect && collect.disputeHeldMinor !== '0' && (
    <Banner
      icon="clock"
      title={withAmount(COLLECT_COPY.disputeHold, collect.disputeHeldMinor)}
    />
  );
  const feeWaiverNotice = tipsCovered && (
    <Banner icon="info" title={tipsCovered} testId="tip-fee-waiver" />
  );
  const offlineNotice = !online && (
    <Banner
      icon="info"
      title="You’re offline. Showing what we last had."
      testId="offline"
    />
  );
  const attentionShown =
    !online ||
    Boolean(collectPaused) ||
    Boolean(checkNotice) ||
    Boolean(collectNoBank) ||
    Boolean(disputeNotice) ||
    Boolean(feeWaiverNotice) ||
    restReminders.length > 0;

  return (
    <>
      <div className="dp">
        {/* Above the poster: the take-back notice's clock starts only once it is on screen. */}
        {summary && activity && (
          <>
            <UsernameTakeBackBanner />
            <WhatsNewSlip />
          </>
        )}
        <section className="dp-loud" aria-labelledby="dp-greeting">
          <div className="dp-top">
            {chip && (
              <div className="dp-row dp-rl">
                <Chip>{chip}</Chip>
              </div>
            )}
            <h1 id="dp-greeting" className="dp-hi dp-rl">
              {greeting(firstName, openedAt)}
            </h1>
          </div>
          <PosterStage />
          <PosterSticker
            kind="heart"
            style={stickerSpot('2%', { left: '47%' }, -14)}
          />
          <PosterSticker
            kind="coin"
            symbol={currencySymbol}
            style={stickerSpot(undefined, { left: '40%', bottom: '2%' }, 10)}
          />
          <PosterSticker
            kind="bell"
            style={stickerSpot(undefined, { right: '-1%', bottom: '30%' }, 8)}
          />
          {bankTop && (
            // Appears with the sentence below it, so nothing is pushed down after the first paint
            // for want of this notice.
            <section
              className="dp-banners dp-banners--top"
              aria-label="Bank account"
            >
              <Banner
                icon={bannerIcon(bankTop.id)}
                title={bankTop.title}
                action={bankTop.action}
              >
                {bankTop.body}
              </Banner>
            </section>
          )}
          {/* First day (flow fixes #22): the setup list above the number, the tapes and the pit,
              under the bank to-do, while setup items remain. */}
          {summary && activity && (
            <PosterHomeSetup
              summary={summary}
              activity={activity}
              collect={collect}
              collectKnown={collectKnown}
            />
          )}
          <div className="dp-bal dp-rl">
            <div className="dp-bal-label">
              <span id="dp-balance-label">Your balance</span>
              <button
                type="button"
                className="dp-eye"
                aria-label="Hide balance"
                aria-pressed={hidden}
                aria-describedby={h2 ? 'dphx-H2' : undefined}
                onClick={() => {
                  setEyeTapped(true);
                  hintDone('H2');
                  writeHidden(!hidden);
                }}
              >
                <EyeIcon hidden={hidden} />
              </button>
              {/* Today's permanent line became H1, and goes with it (board question 1). */}
              {h1 && (
                <HintTip
                  id="H1"
                  text={HINT_WORDS.H1}
                  nudge={() => {
                    const number = document.querySelector<HTMLElement>(
                      '.dp .dp-hold[data-testid="balance"]',
                    );
                    if (!number || number.classList.contains('dp-on'))
                      return false;
                    playOnce(number, 'dphx-press', 600);
                    ghostHold(number, 0.3, 1100, 'dphx-g');
                  }}
                />
              )}
              {!h1 && h2 && (
                <HintTip
                  id="H2"
                  text={HINT_WORDS.H2}
                  nudge={() =>
                    playOnce(
                      document.querySelector('.dp .dp-eye'),
                      'dphx-blink',
                      700,
                    )
                  }
                />
              )}
            </div>
            {
              // One element whatever the state, so the number never mounts (and counts up) twice.
              <div
                ref={attach}
                className={
                  holdable ? `dp-hold${holding ? ' dp-on' : ''}` : undefined
                }
                role={holdable ? 'button' : 'group'}
                tabIndex={holdable ? 0 : undefined}
                aria-label={
                  holdable
                    ? `${balanceName}. Withdraw: hold for a moment, or press Enter`
                    : undefined
                }
                aria-labelledby={holdable ? undefined : 'dp-balance-label'}
                aria-describedby={h1 ? 'dphx-H1' : undefined}
                data-testid="balance"
                {...handlers}
              >
                {/* Loading: the ₦ alone, then the number counts up when the summary arrives. */}
                <GiantMoney
                  minor={summary ? shownMinor : null}
                  hidden={hidden}
                  countUp
                />
              </div>
            }
            {hint && <p className="dp-holdhint">{hint}</p>}
            {/* The one line under the total (flow fixes #9): what can go now. Its amount hides
                with the total's (fix round 1, M4). */}
            {money?.readyLine && (
              <HideableAmountLine
                testId="ready-line"
                hidden={hidden}
                minor={money.readyMinor}
                text={money.readyLine}
                sentence={MONEY_WORDS.readyLine}
              />
            )}
            {/* G1 item 1: when the arriving money is ready, once known. It names no amount. */}
            {money?.readyByLine && (
              <p className="dp-pend" data-testid="ready-by">
                {money.readyByLine}
              </p>
            )}
            {/* You collect with no bank: #536's words; the bank to-do says what to do. */}
            {summary && summary.keptMinor !== '0' && (
              <HideableAmountLine
                testId="kept"
                hidden={hidden}
                minor={summary.keptMinor}
                text={null}
                sentence={(amount) => `${amount} ${COLLECT_COPY.balanceNote}`}
              />
            )}
            {/* A refresh failed: the figures above are from this read, not now (today's refreshNote). */}
            {summary && lastRead && (
              <p className="dp-pend" data-testid="refresh-note">
                {updatedLabel(lastRead)}
              </p>
            )}
          </div>
          {summary && sentence && (
            <div className="dp-copy">
              <Sentence text={sentence.text} highlight={sentence.highlight} />
              {settled && (
                <nav className="dp-acts dp-rl" aria-label="Actions">
                  {pills}
                </nav>
              )}
              <p role="status" className="dp-holdtip">
                {shared}
              </p>
              {story !== 'new' && (
                <div className="dp-stamps dp-rv">
                  <Stamp
                    label="Today"
                    value={formatNaira(summary.today)}
                    change={stampChange(
                      summary.today,
                      summary.yesterday,
                      'vs yesterday',
                    )}
                  />
                  <Stamp
                    label="This week"
                    value={formatNaira(summary.thisWeek)}
                    change={stampChange(
                      summary.thisWeek,
                      summary.lastWeek,
                      'vs last week',
                    )}
                  />
                </div>
              )}
            </div>
          )}
          {summary && pile !== 'nothing' && (
            <div
              className="dp-pile dp-rv"
              role="group"
              aria-label="Latest notes. You can drag them around."
            >
              {pile === 'notes' && notes?.state === 'read' ? (
                notes.notes.map((note, i) => (
                  <NotePaper
                    key={note.tipId}
                    amount={
                      isMinor(note.grossMinor)
                        ? formatNaira(note.grossMinor)
                        : undefined
                    }
                    text={note.note}
                    name={note.who}
                    when={noteWhen(note.at, openedAt)}
                    href={`/dashboard/tips/${encodeURIComponent(note.tipId)}`}
                    spot={NOTE_SPOTS[i] ?? NOTE_SPOTS[0]}
                  />
                ))
              ) : (
                <NotePaper
                  text="Your first note will land here."
                  spot={{ x: '10%', y: '20px', r: -4 }}
                />
              )}
              {/* Last, so the notes' nth-child places on phones stay as they are. */}
              {h4 && (
                <HintTip
                  id="H4"
                  text={fine ? HINT_WORDS.H4mouse : HINT_WORDS.H4}
                  srHidden
                  className="dphx-pile"
                  nudge={() =>
                    playOnce(
                      document.querySelector('.dp .dp-pile .dp-note'),
                      'dphx-lift',
                      800,
                    )
                  }
                />
              )}
            </div>
          )}
        </section>
        {tipMoment.tip && (
          <TipAct
            key={tipMoment.tip.tipId}
            tip={tipMoment.tip}
            toMinor={shownNow ?? tipMoment.tip.fromMinor}
            lite={lite}
            onClose={tipMoment.close}
          />
        )}
        <Tape items={tape} tone="black" angle={-2.2} />
        <Tape items={tape} tone="white" angle={2.6} />
        {attentionShown && (
          <section className="dp-banners" aria-label="Reminders">
            {offlineNotice}
            {collectPaused}
            {checkNotice}
            {collectNoBank}
            {disputeNotice}
            {feeWaiverNotice}
            {restReminders.map((item) => (
              <Banner
                key={item.id}
                icon={bannerIcon(item.id)}
                title={item.title}
                action={item.action}
              >
                {item.body}
              </Banner>
            ))}
          </section>
        )}
        {/* The coin pit, full width, where the reference puts it (SCREENS §1 item 13): after the
            poster head, its tapes and the reminders (owner, 15 Dec 2026: "Coin can go back to its
            original full width position"). The hanging notes stay up in the head. */}
        {summary && activity && (
          <PosterHomePit
            summary={summary}
            activityCount={activity.length}
            hidden={hidden}
          />
        )}
      </div>
      {summary && activity && (
        <PosterHomeLower
          summary={summary}
          activity={activity}
          arriving={arriving}
          highlighted={highlighted}
          latestWeek={latestWeek}
          weekLabel={weekLabel}
          notes={notes?.state === 'read' ? notes.notes : []}
        />
      )}
    </>
  );
}
