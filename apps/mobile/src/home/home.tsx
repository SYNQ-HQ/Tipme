import { useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import type { ActivityRow, DashboardSummary, MyTipRow } from '@tipme/contracts';
import { useRecipient } from '@/components/account/recipient-context';
import { usePanel } from '@/components/dashboard/use-panel';
import { useWithdrawalQuote } from '@/components/dashboard/use-withdrawal-quote';
import {
  useAmountsHidden,
  writeAmountsHidden,
} from '@/components/dashboard-poster/hidden-amount';
import { useStudioOn } from '@/components/dashboard-poster/lower/use-studio-on';
import { useShareLink } from '@/components/dashboard-poster/use-share-link';
import { useWithdrawalInFlight } from '@/components/live/live-provider';
import { useOnline } from '@/components/use-online';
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
import { withdrawalInFlight } from '@/lib/quote-merge';
import {
  bankMissing,
  homeActions,
  homeLine,
  homeNotices,
  newestNote,
  setupRows,
  type BankState,
} from '@/lib/redesign-home';
import { homeSetup } from '@/lib/reset-setup';
import { useReadyByExpiry } from '@/lib/use-ready-by-expiry';
import { withdrawableNow, withdrawState } from '@/lib/withdraw-state';
import { OfferAlerts } from '~/alerts/offer';
import { useMomentOnHome } from '~/shell/arrivals';
import { Banners, TopRow } from '~/shell/top';
import { TipSheet } from '~/tips/tip-sheet';
import { Bones, Columns, LoadFailed, Stack } from '~/ui/parts';
import { IconButton } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { useTheme } from '~/ui/theme';
import { say } from '~/ui/toast';
import { Txt } from '~/ui/type';
import { useReturn } from '~/withdraw/parts';
import { WithdrawSheet } from '~/withdraw/withdraw';
import {
  AccountCard,
  HomeFoot,
  LiveCard,
  SharingCard,
  WeekCard,
} from './home-lower';
import { EarlierTips, HomeActions, NoteCard, SetupCard } from './home-top';
import { HomeNoticeBox, HomeSub } from './home-words';
import { RisingMoney } from './rising-money';
import { TakeBackNotice } from './take-back';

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

const MONEY = ['tips.changed', 'withdrawals.changed'] as const;

/**
 * Home: the balance with one line and one notice, the jobs that matter, the newest note, and the week. The
 * reads and every rule are the website's Home's (dashboard-redesign/home.tsx); Withdraw and adding a bank
 * open over it.
 */
export function Home() {
  const t = useTheme();
  const { profile, attention, collect, collectKnown, paymentsNeedSetup } =
    useRecipient();
  const balance = usePanel<DashboardSummary>('/v1/me/dashboard', {
    live: MONEY,
  });
  const recent = usePanel<ActivityRow[]>('/v1/me/activity', { live: MONEY });
  const quote = useWithdrawalQuote(['withdrawals.changed']);
  const tips = usePanel<TipsPage>('/v1/me/tips?limit=10', {
    live: ['tips.changed'],
  });
  const noted = usePanel<TipsPage>(
    '/v1/me/tips?status=paid&note=with&limit=10',
    { live: ['tips.changed'] },
  );
  const hidden = useAmountsHidden();
  const online = useOnline();
  const studioOn = useStudioOn(profile.plan);
  const { share, shared } = useShareLink();
  useEffect(() => {
    if (shared) say(shared);
  }, [shared]);
  const [openedAt] = useState(() => new Date());
  const [open, setOpen] = useState<string | null>(null);
  const [money, setMoney] = useState<{ follow: string | null } | null>(null);

  const withdrawals = (recent.data ?? []).filter(
    (row) => row.kind === 'withdrawal',
  );
  useWithdrawalInFlight(() =>
    withdrawalInFlight(recent.data ? withdrawals : undefined),
  );
  useReadyByExpiry(balance.data?.arrivingReadyAt);

  const reads = useMemo(
    () => [balance, recent, quote, tips, noted],
    [balance, recent, quote, tips, noted],
  );
  // Money can move on another tab while Home stays where it is.
  useReturn(() => reads.forEach((read) => void read.reload()));

  const openMoney = (follow: string | null) => setMoney({ follow });
  const closeMoney = () => {
    // Money may have gone out: Home doesn't wait for the live signal to say so.
    void balance.reload();
    void recent.reload();
    void quote.reload();
    setMoney(null);
  };
  const [rose, setRose] = useState<{ minor: bigint; key: number } | null>(null);
  useMomentOnHome({
    addBank: () => setMoney({ follow: null }),
    landed: (minor) => setRose((was) => ({ minor, key: (was?.key ?? 0) + 1 })),
  });

  const top = <TopRow />;
  const hello = (
    <Txt weight={600} color={t.ink} accessibilityRole="header">
      {greeting(
        profile.displayName.split(/\s+/)[0] ?? profile.displayName,
        openedAt,
      ).replace(/\.$/, '')}
    </Txt>
  );
  const ok = balance.data ? readable(balance.data) : true;
  const summary = ok && recent.data ? balance.data : null;
  const pageOffline = profile.pageState === 'not_live' && !profile.suspended;
  const story = summary
    ? posterCopyState({ summary, activityCount: recent.data?.length ?? null })
    : 'loading';
  const first = story === 'new';
  const notices = homeNotices({
    withdrawals,
    attention,
    first,
    now: openedAt,
    disputeHeldMinor: collect?.disputeHeldMinor ?? '0',
    pauseOn: collect?.pauseOn ?? null,
  });
  const notice = notices[0] ?? null;
  const sheets = (
    <>
      <TipSheet
        tipId={open}
        onClose={() => setOpen(null)}
        onChanged={() => {
          void tips.reload();
          void noted.reload();
        }}
      />
      {money && <WithdrawSheet follow={money.follow} onClose={closeMoney} />}
    </>
  );
  const box = notice && <HomeNoticeBox notice={notice} onMoney={openMoney} />;

  if (balance.error === 'load' || recent.error === 'load' || !ok)
    return (
      <Screen root top={top} testID="home">
        <Banners home />
        {hello}
        {box}
        <LoadFailed
          onRetry={() => Promise.all([balance.reload(), recent.reload()])}
        />
      </Screen>
    );
  if (!summary)
    return (
      <Screen root top={top} testID="home">
        {hello}
        <Bones
          label="Loading your balance"
          on="ground"
          heights={[60, 20, 60, 84, 230, 180]}
        />
      </Screen>
    );

  // The same inputs the website's Home and Withdraw give, so the three never disagree.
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
        : withdraw.kind === 'no_destination'
          ? 'missing'
          : 'ready';
  const withdrawable =
    quoteNow !== null &&
    !blocked &&
    withdrawableNow({
      availableMinor,
      withdrawalsAvailable,
      quote: quoteNow,
      needsCheck: quote.needsCheck,
    }) > 0n;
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
  const payment = attention?.find(isPaymentAttention);
  const kind = homeSetup({ afterReset: profile.afterReset, firstDay: first });
  const list =
    kind === 'none'
      ? null
      : setupRows({
          profile,
          kind,
          bank,
          bankHref,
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
      onMoney={() => openMoney(null)}
    />
  );
  // The older of the two reads on screen, when a refresh of either failed.
  const lastRead = [balance, recent]
    .filter((panel) => panel.error === 'refresh' && panel.updatedAt)
    .map((panel) => panel.updatedAt as Date)
    .sort((a, b) => a.getTime() - b.getTime())[0];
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
  const account = (
    <AccountCard notices={notices.slice(1)} attention={attention} />
  );
  const foot = <HomeFoot summary={summary} plan={profile.plan} />;

  if (first)
    return (
      <Screen root top={top} reads={reads} testID="home">
        <Banners home />
        <TakeBackNotice />
        <View>
          {hello}
          <Txt
            kind="big"
            color={t.ink}
            accessibilityRole="header"
            style={{ marginTop: 4 }}
          >
            {pageOffline
              ? 'Put your page online to get your first tip'
              : 'Share your link to get your first tip'}
          </Txt>
          <Txt
            kind="strong"
            weight={600}
            color={t.ink}
            style={{ marginTop: 6 }}
          >
            {pageOffline
              ? 'Supporters can’t find you until you do.'
              : 'Start with one person who already likes your work.'}
          </Txt>
        </View>
        {box}
        {actions}
        <Columns>
          {setupCard}
          <Stack>
            <LiveCard profile={profile} />
            {account}
          </Stack>
        </Columns>
        {foot}
        {sheets}
      </Screen>
    );

  const note = newestNote(noted.data?.items);
  const others = tips.data?.items.filter((tip) => tip.tipId !== note?.tipId);
  return (
    <Screen root top={top} reads={reads} testID="home">
      <Banners home />
      <TakeBackNotice />
      <View>
        {hello}
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 12,
            marginTop: 4,
          }}
        >
          <Txt
            testID="balance"
            kind="balance"
            color={t.ink}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.5}
            style={{ flexShrink: 1 }}
          >
            <RisingMoney
              key={rose?.key ?? 0}
              minor={balances.totalMinor}
              by={rose?.minor ?? 0n}
            />
          </Txt>
          <IconButton
            icon={hidden ? 'eyeOff' : 'eye'}
            label="Hide amounts"
            selected={hidden}
            onPress={() => writeAmountsHidden(!hidden)}
          />
        </View>
        <HomeSub
          line={line}
          onCheck={() => quote.reload()}
          onMoney={openMoney}
        />
        {lastRead && (
          <Txt kind="strong" weight={600} color={t.ink}>
            {updatedLabel(lastRead)}
          </Txt>
        )}
      </View>
      {box}
      {actions}
      {/* Something to put right comes first. */}
      {!notice && <OfferAlerts />}
      {setupCard}
      <Columns>
        <Stack>
          {note && (
            <NoteCard note={note} now={openedAt.getTime()} onOpen={setOpen} />
          )}
          <EarlierTips
            title={note ? 'Earlier tips' : 'Latest tips'}
            tips={others?.slice(0, 4) ?? null}
            failed={tips.error === 'load'}
            now={openedAt.getTime()}
            onRetry={tips.reload}
            onOpen={setOpen}
          />
        </Stack>
        <Stack>
          <WeekCard summary={summary} now={openedAt} />
          <LiveCard profile={profile} />
        </Stack>
      </Columns>
      <Columns>
        <SharingCard pro={profile.plan === 'pro'} now={openedAt} />
        {account}
      </Columns>
      {foot}
      {sheets}
    </Screen>
  );
}
