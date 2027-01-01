'use client';
import {
  useContext,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import type { ActivityRow, DashboardSummary, MyTipRow } from '@tipme/contracts';
import { useRecipient } from '@/components/account/recipient-context';
import { TrialCardContext } from '@/components/dashboard/trial-card-context';
import { TrialQuestion } from '@/components/dashboard/trial-question';
import { usePanel } from '@/components/dashboard/use-panel';
import { UsernameTakeBackBanner } from '@/components/dashboard/username-take-back-banner';
import { useWithdrawalQuote } from '@/components/dashboard/use-withdrawal-quote';
import {
  useAmountsHidden,
  writeAmountsHidden,
} from '@/components/dashboard-poster/hidden-amount';
import { useStudioOn } from '@/components/dashboard-poster/lower/use-studio-on';
import { NavIcon } from '@/components/dashboard-poster/nav-icons';
import { useShareLink } from '@/components/dashboard-poster/use-share-link';
import { useWithdrawalInFlight } from '@/components/live/live-provider';
import { useOnline } from '@/components/use-online';
import { formatNaira } from '@/lib/demo-amount';
import { recipientReturned } from '@/lib/analytics';
import { updatedLabel } from '@/lib/live-merge';
import {
  collectBlocksWithdraw,
  collectLimitNote,
  hasCollectLimits,
  moneyBreakdown,
  readyFromQuote,
} from '@/lib/money-words';
import { isPaymentAttention } from '@/lib/owner-attention';
import { greeting, posterCopyState } from '@/lib/poster-home';
import { bankToSay, paymentToDo } from '@/lib/collect-move';
import { withdrawalInFlight } from '@/lib/quote-merge';
import {
  bankMissing,
  directBank,
  homeActions,
  homeLine,
  homeNotices,
  newestNote,
  setupRows,
  type BankState,
} from '@/lib/redesign-home';
import { suggestionMayShow } from '@/lib/redesign-suggestions';
import { homeSetup } from '@/lib/reset-setup';
import { trialCardWaits } from '@/lib/trial-feedback';
import { useReadyByExpiry } from '@/lib/use-ready-by-expiry';
import { withdrawableNow, withdrawState } from '@/lib/withdraw-state';
import { MoveCard, moveFinished, useCollectMove } from './collect-move-card';
import { EarlierTips, HomeActions, NoteCard, SetupCard } from './home-top';
import {
  AccountCard,
  HomeFoot,
  LiveCard,
  SharingCard,
  WeekCard,
} from './home-lower';
import { HomeNoticeBox, HomeSub } from './home-words';
import { Bone, LoadFailedCard } from './parts';
import { RisingMoney } from './rising-money';
import { SuggestionCard, useSuggestions } from './suggestion';
import { useWide } from './use-wide';
import { useMomentOnHome } from './tip-arrivals';
import { TipSheet } from './tip-sheet';
import { RedesignWithdraw } from './withdraw';

const WITHDRAW = '/dashboard/withdraw';

type TipsPage = { items: MyTipRow[]; nextCursor: string | null };

const isMinor = (value: unknown) =>
  typeof value === 'string' && /^-?\d+$/.test(value);

/** Every amount Home turns into a number is a whole number of kobo; else the read counts as failed. */
const readable = (summary: DashboardSummary) =>
  [
    summary.availableMinor,
    summary.confirmingMinor,
    summary.keptMinor,
    summary.onItsWayMinor,
    summary.refundHeldMinor,
    summary.disputeHeldMinor ?? '0',
    summary.refundReservedMinor ?? '0',
    summary.today,
    summary.yesterday,
    summary.thisWeek,
    summary.lastWeek,
  ].every(isMinor);

/**
 * The redesigned Home (approved on the review board, 24 Dec 2026): the balance with one line and one
 * notice, the jobs that matter, the newest note, and the week. It reads what today's Home reads, and
 * its money rules are the same ones (money-words.ts, withdraw-state.ts). Withdraw and adding a bank
 * open over it, as the Withdraw page's own steps in a sheet.
 */
export function RedesignHome() {
  const { profile, attention, collect, collectKnown, paymentsNeedSetup } =
    useRecipient();
  const live = ['tips.changed', 'withdrawals.changed'] as const;
  const balance = usePanel<DashboardSummary>('/v1/me/dashboard', { live });
  const recent = usePanel<ActivityRow[]>('/v1/me/activity', { live });
  const quote = useWithdrawalQuote(['withdrawals.changed']);
  const tips = usePanel<TipsPage>('/v1/me/tips?limit=10', {
    live: ['tips.changed'],
  });
  // A note can be older than the newest tips, so it has its own read.
  const noted = usePanel<TipsPage>(
    '/v1/me/tips?status=paid&note=with&limit=10',
    { live: ['tips.changed'] },
  );
  const suggestions = useSuggestions();
  const { move, offer, notNow } = useCollectMove(collectKnown && !collect);
  const [moved] = useState(moveFinished);
  const wide = useWide();
  const trial = useContext(TrialCardContext);
  const hidden = useAmountsHidden();
  const online = useOnline();
  const studioOn = useStudioOn(profile.plan);
  const { share, shared } = useShareLink();
  const [openedAt] = useState(() => new Date());
  const [open, setOpen] = useState<string | null>(null);
  // Withdraw over Home: on the amount, or following one withdrawal.
  const [money, setMoney] = useState<{ follow: string | null } | null>(null);
  const opener = useRef<HTMLElement | null>(null);

  const withdrawals = (recent.data ?? []).filter(
    (row) => row.kind === 'withdrawal',
  );
  useWithdrawalInFlight(() =>
    withdrawalInFlight(recent.data ? withdrawals : undefined),
  );
  // A recipient coming back counts once per Lagos day per browser, with no handle or id.
  useEffect(recipientReturned, []);
  useReadyByExpiry(balance.data?.arrivingReadyAt);

  const openTip = (tipId: string, from: HTMLElement) => {
    opener.current = from;
    setOpen(tipId);
  };
  const openMoney = (follow: string | null, from: HTMLElement) => {
    opener.current = from;
    setMoney({ follow });
  };
  const closeSheet = () => {
    setOpen(null);
    // Money may have gone out from it: Home doesn't wait for the live signal to say so.
    if (money) {
      void balance.reload();
      void recent.reload();
      void quote.reload();
    }
    setMoney(null);
    // Once the sheet is gone: what opened it, unless the tip left the page meanwhile.
    requestAnimationFrame(() => {
      if (opener.current?.isConnected) opener.current.focus();
    });
  };

  // The tip moment's next steps: the bank over Home, and the balance counting up by what came.
  const [rose, setRose] = useState<{ minor: bigint; key: number } | null>(null);
  useMomentOnHome({
    addBank: () => setMoney({ follow: null }),
    landed: (minor) => setRose((was) => ({ minor, key: (was?.key ?? 0) + 1 })),
  });

  const hello = (
    <p className="dr-hello">
      {greeting(
        profile.displayName.split(/\s+/)[0] ?? profile.displayName,
        openedAt,
      ).replace(/\.$/, '')}
    </p>
  );
  const ok = balance.data ? readable(balance.data) : true;
  const summary = ok && recent.data ? balance.data : null;
  const pageOffline = profile.pageState === 'not_live' && !profile.suspended;
  const story = summary
    ? posterCopyState({ summary, activityCount: recent.data?.length ?? null })
    : 'loading';
  const first = story === 'new';
  // Someone nobody can tip, with an offer to move: the offer is their payment step. Its card says it,
  // and once put away the step leads there instead of to the older account.
  const toDo =
    attention?.flatMap((item) => {
      if (!isPaymentAttention(item)) return [item];
      if (offer && !offer.takingTips) return [];
      return [paymentToDo(item, move)];
    }) ?? null;
  const notices = homeNotices({
    withdrawals,
    attention: toDo,
    first,
    now: openedAt,
    disputeHeldMinor: collect?.disputeHeldMinor ?? '0',
    pauseOn: collect?.pauseOn ?? null,
    moved:
      moved && collect
        ? collect.verified
          ? 'verified'
          : (collect.bank?.state ?? null)
        : null,
  });
  const notice = notices[0] ?? null;
  // The trial's card goes under the bank notice: the box, or a row in "For your account" when something
  // else leads.
  const cardLast = notices.slice(1).some((one) => one.id === 'add_bank');

  const sheets = (
    <>
      {open && (
        <TipSheet
          key={open}
          tipId={open}
          onClose={closeSheet}
          onChanged={() => {
            void tips.reload();
            void noted.reload();
          }}
        />
      )}
      {money && (
        <RedesignWithdraw
          sheet={{ follow: money.follow, onClose: closeSheet }}
        />
      )}
    </>
  );
  const box = notice && <HomeNoticeBox notice={notice} onMoney={openMoney} />;
  if (balance.error === 'load' || recent.error === 'load' || !ok)
    return (
      <>
        {hello}
        <h1 className="sr-only">Home</h1>
        {box}
        <LoadFailedCard
          onRetry={async () => {
            await Promise.all([balance.reload(), recent.reload()]);
          }}
        />
      </>
    );
  if (!summary)
    return (
      <>
        {hello}
        <h1 className="sr-only">Home</h1>
        <div className="dr-home__wait" role="status">
          <span className="sr-only">Loading your balance</span>
          <Bone height={60} width="260px" />
          <Bone height={20} width="190px" />
          <Bone height={60} />
          <div className="dr-grid">
            <div className="dr-card dr-bones">
              <Bone height={24} width="80%" />
              <Bone height={48} />
              <Bone height={48} />
              <Bone height={48} />
            </div>
            <div className="dr-card dr-bones">
              <Bone height={24} width="50%" />
              <Bone height={120} />
            </div>
          </div>
        </div>
      </>
    );

  // The same inputs today's Home and Withdraw give, so the three never disagree.
  const quoteNow = quote.data && !quote.error ? quote.data : null;
  const settled =
    quote.data !== null || quote.error !== null || quote.needsCheck;
  const { withdrawalsAvailable, availableMinor } = summary;
  const withdraw = withdrawState({
    withdrawalsAvailable,
    quote: quoteNow,
    needsCheck: quote.needsCheck,
  });
  const blocked = collectBlocksWithdraw(collect);
  const bank: BankState | null = !collectKnown
    ? null
    : collect
      ? bankMissing(collect)
        ? 'missing'
        : collect.verified
          ? 'ready'
          : 'checking'
      : !settled
        ? null
        : bankToSay(directBank(withdraw.kind), move);
  const withdrawable =
    quoteNow !== null &&
    !blocked &&
    withdrawableNow({
      availableMinor,
      withdrawalsAvailable,
      quote: quoteNow,
      needsCheck: quote.needsCheck,
    }) > BigInt(0);
  const needsCheck = withdraw.kind === 'needs_check';
  const balances = moneyBreakdown({
    summary,
    ...readyFromQuote({
      availableMinor,
      withdrawalsAvailable,
      quote: quoteNow,
      needsCheck: quote.needsCheck,
      collectBlocked: blocked,
      collectLimits: hasCollectLimits(collect),
      limitNote: collectLimitNote(collect),
    }),
  });
  const line = homeLine({
    summary,
    money: balances,
    withdrawals,
    needsCheck,
    bank,
    failedShown: notice?.id === 'failed',
  });
  const bankHref = collect
    ? WITHDRAW
    : (withdraw.notice.href ?? '/dashboard/settings#get-paid');
  const payment = toDo?.find(isPaymentAttention);
  const kind = homeSetup({ afterReset: profile.afterReset, firstDay: first });
  const list =
    kind === 'none'
      ? null
      : setupRows({
          profile,
          kind,
          bank,
          bankHref,
          // Nothing until known, so the step never flips from one story to another.
          payments:
            collect || !collectKnown || paymentsNeedSetup === null
              ? null
              : paymentsNeedSetup
                ? (payment ?? null)
                : 'later',
        });
  const actions = (
    <HomeActions
      {...homeActions({ first, pageOffline, bank, withdrawable, needsCheck })}
      settled={settled && collectKnown}
      online={online}
      checkFirst={needsCheck}
      bankHref={bankHref}
      pageHref={studioOn ? '/dashboard/studio' : '/dashboard/settings#page'}
      onShare={() => void share()}
      onMoney={(from) => openMoney(null, from)}
    />
  );
  // The trial's question card: nothing for anyone outside it.
  const question = (
    <TrialQuestion
      // Kept through the change of layout when a first tip comes: an open sheet stays, with its answers.
      key="trial-question"
      look="redesign"
      waits={trialCardWaits({
        attention,
        collect,
        collectKnown,
        suspended: profile.suspended,
        withdrawals,
        needsCheck,
        now: openedAt,
      })}
    />
  );
  // The older of the two reads on screen, when a refresh of either failed.
  const lastRead = [balance, recent]
    .filter((panel) => panel.error === 'refresh' && panel.updatedAt)
    .map((panel) => panel.updatedAt as Date)
    .sort((a, b) => a.getTime() - b.getTime())[0];
  const said = (
    <p role="status" className="dr-said-so">
      {shared}
    </p>
  );
  const setupCard = list && (
    <SetupCard
      title={
        kind === 'reset'
          ? 'Your page isn’t set up yet'
          : 'Get ready for your first tip'
      }
      rows={list}
      onShare={() => void share()}
    />
  );
  const moveCard = offer &&
    settled &&
    !notice?.urgent &&
    !needsCheck &&
    !profile.suspended && <MoveCard offer={offer} onNotNow={notNow} />;
  const account = <AccountCard notices={notices.slice(1)} attention={toDo} />;

  if (first)
    return (
      <>
        <UsernameTakeBackBanner />
        {hello}
        <h1 className="dr-bigline">
          {pageOffline
            ? 'Put your page online to get your first tip'
            : 'Share your link to get your first tip'}
        </h1>
        <p className="dr-sub">
          {pageOffline
            ? 'Supporters can’t find you until you do.'
            : 'Start with one person who already likes your work.'}
        </p>
        {box}
        {!cardLast && question}
        {actions}
        {said}
        {moveCard}
        <div className="dr-grid">
          {setupCard}
          <div className="dr-col">
            <LiveCard profile={profile} />
            {account}
          </div>
        </div>
        {cardLast && question}
        <HomeFoot summary={summary} plan={profile.plan} />
        {sheets}
      </>
    );

  const note = newestNote(noted.data?.items);
  const others = tips.data?.items.filter((tip) => tip.tipId !== note?.tipId);
  const roomToSuggest =
    settled &&
    collectKnown &&
    suggestionMayShow({
      notices: notices.length,
      setup: list !== null,
      needsCheck,
      asked: trial !== null,
      suspended: Boolean(profile.suspended),
      pageOffline,
    });
  const suggestion =
    moveCard ||
    (roomToSuggest && <SuggestionCard suggestions={suggestions.data} />);
  return (
    <>
      <UsernameTakeBackBanner />
      {hello}
      <h1 className="sr-only">Home</h1>
      <div
        className="dr-balance"
        // A long amount is written smaller, so it never covers the button beside it on a phone.
        style={
          {
            '--dr-long': formatNaira(balances.totalMinor).length,
          } as CSSProperties
        }
      >
        <p data-testid="balance">
          <span className="sr-only">Your balance </span>
          <RisingMoney
            key={rose?.key ?? 0}
            minor={balances.totalMinor}
            by={rose?.minor ?? BigInt(0)}
          />
        </p>
        <button
          type="button"
          className="dps-icon"
          aria-label="Hide amounts"
          aria-pressed={hidden}
          onClick={() => writeAmountsHidden(!hidden)}
        >
          <NavIcon name={hidden ? 'eyeOff' : 'eye'} />
        </button>
      </div>
      <HomeSub line={line} onCheck={() => quote.reload()} onMoney={openMoney} />
      {lastRead && <p className="dr-sub">{updatedLabel(lastRead)}</p>}
      {box}
      {!cardLast && question}
      {actions}
      {said}
      {setupCard}
      {/* On a phone it comes before the tips, where nobody has to scroll to it (owner, 1 Jan 2027). */}
      {!wide && suggestion}
      <div className="dr-grid">
        <div className="dr-col dr-col--left">
          {note && (
            <NoteCard note={note} now={openedAt.getTime()} onOpen={openTip} />
          )}
          <EarlierTips
            title={note ? 'Earlier tips' : 'Latest tips'}
            tips={others?.slice(0, 4) ?? null}
            failed={tips.error === 'load'}
            now={openedAt.getTime()}
            onRetry={tips.reload}
            onOpen={openTip}
          />
        </div>
        <div className="dr-col dr-col--right">
          {wide && suggestion}
          <WeekCard summary={summary} now={openedAt} />
          <LiveCard profile={profile} />
        </div>
      </div>
      <div className="dr-grid">
        <SharingCard pro={profile.plan === 'pro'} now={openedAt} />
        {account}
      </div>
      {cardLast && question}
      <HomeFoot summary={summary} plan={profile.plan} />
      {sheets}
    </>
  );
}
