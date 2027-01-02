import { useRouter } from 'expo-router';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import type { ActivityRow, DashboardSummary, MyTipRow } from '@tipme/contracts';
import { useRecipient } from '@/components/account/recipient-context';
import { usePanel } from '@/components/dashboard/use-panel';
import { useWithdrawalQuote } from '@/components/dashboard/use-withdrawal-quote';
import {
  useAmountsHidden,
  writeAmountsHidden,
} from '@/components/dashboard-poster/hidden-amount';
import { useShareLink } from '@/components/dashboard-poster/use-share-link';
import { useWithdrawalInFlight } from '@/components/live/live-provider';
import { usePaymentMode } from '@/components/payment-mode-context';
import { useOnline } from '@/components/use-online';
import { bankToSay, paymentToDo } from '@/lib/collect-move';
import { formatNaira } from '@/lib/demo-amount';
import { updatedLabel } from '@/lib/live-merge';
import {
  collectBlocksWithdraw,
  collectLimitNote,
  hasCollectLimits,
  moneyBreakdown,
  readyFromQuote,
} from '@/lib/money-words';
import { isPaymentAttention } from '@/lib/owner-attention';
import { paymentModeCopy } from '@/lib/payment-mode-copy';
import { posterCopyState } from '@/lib/poster-home';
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
  type HomeAction,
} from '@/lib/redesign-home';
import { suggestionMayShow } from '@/lib/redesign-suggestions';
import { whenAt } from '@/lib/redesign-withdraw';
import { homeSetup } from '@/lib/reset-setup';
import { useReadyByExpiry } from '@/lib/use-ready-by-expiry';
import { withdrawableNow, withdrawState } from '@/lib/withdraw-state';
import { useOffer } from '~/alerts/use-offer';
import { justFinished } from '~/collecting/finished';
import { useColumns, useRoom } from '~/pad/room';
import { useArrived } from '~/shell/arrivals';
import { Banners } from '~/shell/top';
import { HeroScreen } from '~/ui/hero-screen';
import { LockOffer } from '~/lock/offer';
import { Group, ListRow, Section } from '~/ui/list';
import { Money } from '~/ui/money';
import { Bone, LoadFailed, Notice, RowBones } from '~/ui/parts';
import { Button, IconButton, Pair, TextButton } from '~/ui/press';
import { BRAND, useTheme } from '~/ui/theme';
import { TipRow } from '~/ui/tip-row';
import { trialCardWaits } from '@/lib/trial-feedback';
import { say } from '~/ui/toast';
import { Txt } from '~/ui/type';
import { useReturn } from '~/withdraw/parts';
import { EasyToUse, useEasyToUse } from '~/feedback/easy-to-use';
import { CountingMoney } from './counting';
import { said } from './home-words';
import { GetReady } from './get-ready';
import { Moment } from './moment';
import { MoveCard, useCollectMove } from './move-card';
import { NoteCard } from './note-card';
import { activityWords, followPath, isMoving, NowCard } from './now-card';
import { Suggestion, useSuggested } from './suggestion';
import { TakeBackNotice } from './take-back';
import { Week } from './week';

const WITHDRAW = '/dashboard/withdraw';
const WHITE = BRAND.white;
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
 * Home, on both phones: the balance and the two things people do with it, one thing to know, the newest note,
 * what came in (the board, batches 20, 21 and 31). The reads and every rule are the website's.
 */
export const Home = () => (
  <>
    <Balances />
    <Moment />
    <LockOffer />
  </>
);

function Balances() {
  const router = useRouter();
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
  const suggested = useSuggested();
  const easy = useEasyToUse();
  const offer = useOffer();
  const older = useCollectMove(collectKnown && !collect);
  const hidden = useAmountsHidden();
  const online = useOnline();
  const room = useRoom();
  const columns = useColumns();
  const { share, shared } = useShareLink();
  useEffect(() => {
    if (shared) say(shared);
  }, [shared]);
  const [openedAt, setOpenedAt] = useState(() => new Date());
  const came = useArrived();
  // With its details hidden it has no card of its own: it is among the others, as on the website.
  const arrived = came?.detailsHidden ? null : came;
  const { footerNote } = paymentModeCopy(usePaymentMode());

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
  // Money can move in a sheet or another tab while Home stays where it is.
  useReturn(() => {
    setOpenedAt(new Date());
    reads.forEach((read) => void read.reload());
    void suggested.read.reload();
    void older.reload();
  });
  const go = (href: string) => router.push(href as never);
  const openTip = (tipId: string) => go(`/dashboard/tips/${tipId}`);

  const ok = balance.data ? readable(balance.data) : true;
  const summary = ok && recent.data ? balance.data : null;
  const pageOffline = profile.pageState === 'not_live' && !profile.suspended;
  const first =
    summary !== null &&
    posterCopyState({ summary, activityCount: recent.data?.length ?? null }) ===
      'new';
  // Someone nobody can tip, with an offer to move: the offer is their payment step. Its card says it, and once
  // put away the step leads there instead of to the older account.
  const toDo =
    attention?.flatMap((item) => {
      if (!isPaymentAttention(item)) return [item];
      if (older.offer && !older.offer.takingTips) return [];
      return [paymentToDo(item, older.move)];
    }) ?? null;
  // They moved here within the hour: whether their bank is ready.
  const moved =
    collect && justFinished(openedAt)
      ? collect.verified
        ? 'ready'
        : 'checking'
      : null;
  const notices = homeNotices({
    withdrawals,
    attention: toDo,
    first,
    now: openedAt,
    disputeHeldMinor: collect?.disputeHeldMinor ?? '0',
    pauseOn: collect?.pauseOn ?? null,
  });
  const moving = withdrawals.find(isMoving) ?? null;
  const above = (
    <>
      <Banners home />
      <TakeBackNotice />
    </>
  );

  if (balance.error === 'load' || recent.error === 'load' || !ok)
    return (
      <HeroScreen
        title="Home"
        testID="home"
        hero={
          <>
            <Txt color={WHITE}>Your balance</Txt>
            <Txt
              kind="balance"
              color={WHITE}
              accessibilityLabel="Not loaded"
              style={styles.balance}
            >
              —
            </Txt>
          </>
        }
      >
        {above}
        {notices.length > 0 && (
          <NowCard
            notices={notices}
            moving={null}
            offer={offer}
            now={openedAt}
          />
        )}
        <LoadFailed
          onRetry={() => Promise.all([balance.reload(), recent.reload()])}
        />
      </HeroScreen>
    );
  if (!summary)
    return (
      <HeroScreen
        title="Home"
        testID="home"
        hero={<HeroBones />}
        acts={<ButtonBones />}
        aside={null}
      >
        <View style={styles.waiting}>
          <Bone height={110} />
          <Group>
            <RowBones rows={4} faces label="Loading your tips" />
          </Group>
        </View>
      </HeroScreen>
    );

  // The same inputs the website's Home and Withdraw give, so they never disagree.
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
        : bankToSay(directBank(withdraw.kind), older.move);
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
  const money = moneyBreakdown({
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
  // What is on its way or came back has the card under this: here is only what the balance is.
  const line = homeLine({
    summary,
    money,
    withdrawals: withdrawals.filter((row) => !isMoving(row)),
    needsCheck,
    bank,
    failedShown: false,
  });
  // The sheet asks for a first bank itself.
  const bankHref = WITHDRAW;
  const LABEL: Record<HomeAction, string> = {
    withdraw: 'Withdraw',
    share: 'Share link',
    bank: 'Add bank',
    qr: 'Show QR',
    page: 'Edit page',
    live: 'Make my page live',
  };
  const action = (
    what: HomeAction,
  ): { href?: string; onPress?: () => void; disabled?: boolean } =>
    what === 'share'
      ? { onPress: () => void share() }
      : what === 'withdraw'
        ? { onPress: () => go(WITHDRAW), disabled: !online || needsCheck }
        : {
            href:
              what === 'bank'
                ? bankHref
                : what === 'qr'
                  ? '/dashboard/qr'
                  : '/dashboard/settings#page',
          };
  const { main, rest } = homeActions({
    first,
    pageOffline,
    bank,
    withdrawable,
    needsCheck,
  });
  const second = rest[0];
  const actions = !(settled && collectKnown) ? (
    <View accessible accessibilityLabel="Checking what you can withdraw">
      <ButtonBones />
    </View>
  ) : (
    <Pair lead>
      <Button full kind="onPurple" label={LABEL[main]} {...action(main)} />
      {second && (
        <Button
          full
          kind="onPurpleQuiet"
          label={LABEL[second]}
          {...action(second)}
        />
      )}
    </Pair>
  );
  const kind = homeSetup({ afterReset: profile.afterReset, firstDay: first });
  const payment = toDo?.find(isPaymentAttention);
  const list =
    kind === 'none'
      ? []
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
          // The big button already says these.
        }).filter((row) => row.id !== 'share' && !(first && row.id === 'live'));
  const setup = list.length > 0 && (
    <GetReady
      heading={kind === 'reset' ? 'Set up your page again' : 'Get ready'}
      rows={list}
    />
  );
  const moveCard = older.offer &&
    settled &&
    !offer.show &&
    !notices[0]?.urgent &&
    !needsCheck &&
    !profile.suspended && (
      <MoveCard offer={older.offer} onNotNow={older.notNow} />
    );
  // One question at a time: the phone's own about notifications comes first.
  const question = easy.ask && (
    <EasyToUse
      // An open sheet stays, with its answers, when a first tip changes what Home is.
      key="easy-to-use"
      putAway={easy.putAway}
      waits={
        offer.show ||
        Boolean(moveCard) ||
        moving !== null ||
        trialCardWaits({
          attention,
          collect,
          collectKnown,
          suspended: Boolean(profile.suspended),
          withdrawals,
          needsCheck,
          now: openedAt,
        })
      }
    />
  );
  // The older of the two reads on screen, when a refresh of either failed.
  const lastRead = [balance, recent]
    .filter((panel) => panel.error === 'refresh' && panel.updatedAt)
    .map((panel) => panel.updatedAt as Date)
    .sort((a, b) => a.getTime() - b.getTime())[0];
  const last = online && lastRead && (
    <Notice quiet icon="info" body={updatedLabel(lastRead)} />
  );
  // Said by TipMe itself while no money here is real.
  const mode = footerNote ? <Notice quiet body={footerNote} /> : null;

  if (first)
    return (
      <HeroScreen
        title="Home"
        reads={reads}
        testID="home"
        hero={
          <>
            <Txt
              kind="figure"
              color={WHITE}
              accessibilityRole="header"
              style={styles.start}
            >
              {pageOffline
                ? 'Put your page online to get your first tip'
                : 'Share your link to get your first tip'}
            </Txt>
            <Txt color={WHITE}>
              {pageOffline
                ? 'Supporters can’t find you until you do.'
                : 'Start with one person who already likes your work.'}
            </Txt>
          </>
        }
        acts={actions}
      >
        {last}
        {above}
        {(notices.length > 0 || moving || moved) && (
          <NowCard
            notices={notices}
            moving={moving}
            moved={moved}
            offer={offer}
            now={openedAt}
          />
        )}
        {moveCard}
        {setup}
        {question}
        {mode}
      </HeroScreen>
    );

  const note = arrived?.tip ?? newestNote(noted.data?.items);
  const others = tips.data?.items
    .filter((tip) => tip.tipId !== note?.tipId)
    // As many as there is room for: an upright iPad is long.
    .slice(0, !columns ? 4 : room === 'upright' ? 9 : 6);
  const ready =
    money.readyMinor !== null &&
    BigInt(money.readyMinor) > 0n &&
    BigInt(money.readyMinor) >= BigInt(money.totalMinor);
  const newestOut = withdrawals[0];
  const roomToSuggest =
    settled &&
    collectKnown &&
    moving === null &&
    suggestionMayShow({
      notices: notices.length + (moved ? 1 : 0),
      setup: list.length > 0,
      needsCheck,
      asked: offer.show || easy.ask,
      suspended: Boolean(profile.suspended),
      pageOffline,
    });
  const aside = (
    <>
      <Section
        heading="This week"
        more="Earnings"
        onHeading={() => go('/dashboard/earnings')}
        bare
      >
        <Week summary={summary} now={openedAt} />
      </Section>
      {newestOut && (
        <Section
          heading="Withdrawals"
          onHeading={() => go('/dashboard/withdrawals')}
        >
          <ListRow
            title={<Money minor={newestOut.amountMinor} />}
            small={whenAt(newestOut.at)}
            value={<OutState row={newestOut} />}
            href={followPath(newestOut.id)}
            role="button"
          />
        </Section>
      )}
      {mode}
    </>
  );
  return (
    <HeroScreen
      title={hidden ? 'Home' : formatNaira(money.totalMinor)}
      reads={reads}
      testID="home"
      hero={
        <>
          <Balance
            totalMinor={money.totalMinor}
            line={line}
            ready={ready}
            known={settled && collectKnown}
            onCheck={() => quote.reload()}
          />
        </>
      }
      acts={actions}
      aside={aside}
    >
      {last}
      {above}
      <NowCard
        notices={notices}
        moving={moving}
        moved={moved}
        offer={offer}
        now={openedAt}
      />
      {setup}
      {/* Where nobody has to scroll to it (owner, 1 Jan 2027): it only shows with nothing else here. */}
      {moveCard || (roomToSuggest && <Suggestion suggested={suggested} />)}
      {note && (
        <NoteCard
          tip={note}
          arrived={arrived}
          now={openedAt.getTime()}
          onOpen={openTip}
        />
      )}
      <Section
        heading="Recent tips"
        onHeading={() => go('/dashboard/tips')}
        inset="face"
        testID="home-recent"
        bare={!others}
      >
        {others ? (
          others.length > 0 ? (
            others.map((tip) => (
              <TipRow
                key={tip.tipId}
                tip={tip}
                now={openedAt.getTime()}
                onOpen={openTip}
              />
            ))
          ) : (
            <ListRow title="Your next tips will show here" ink="quiet" />
          )
        ) : tips.error === 'load' ? (
          <Notice
            body="Your tips didn’t load."
            action={{ label: 'Try again', onPress: () => void tips.reload() }}
          />
        ) : (
          <RowBones rows={4} faces label="Loading your tips" />
        )}
      </Section>
      {question}
    </HeroScreen>
  );
}

function OutState({ row }: { row: ActivityRow }) {
  const t = useTheme();
  const { tag } = activityWords(row);
  return tag.tone === 'bad' ? <Txt color={t.bad}>{tag.text}</Txt> : tag.text;
}

/** How long the balance can be read before what is ready of it: said sooner, it would come and go. */
const LAG_MS = 1_200;

/** The balance and what it is. Under it, only what the figure alone doesn't say. */
function Balance({
  totalMinor,
  line,
  ready,
  known,
  onCheck,
}: {
  totalMinor: string;
  line: ReturnType<typeof homeLine>;
  /** All of it can go now. */
  ready: boolean;
  /** What can go has been read once. */
  known: boolean;
  onCheck: () => Promise<void>;
}) {
  const hidden = useAmountsHidden();
  const columns = useColumns();
  const partly =
    known && (line?.kind === 'part' || line?.kind === 'none-ready');
  const [before, setBefore] = useState<{ ready: boolean; partly: boolean }>();
  const waits = before !== undefined && before.ready && partly;
  useEffect(() => {
    if (!known) return;
    const timer = setTimeout(
      () => setBefore({ ready, partly }),
      waits ? LAG_MS : 0,
    );
    return () => clearTimeout(timer);
  }, [known, ready, partly, waits]);
  return (
    <>
      <Txt color={WHITE}>
        {line?.kind === 'kept'
          ? 'Kept for you'
          : ready || waits
            ? 'Ready to withdraw'
            : 'Your balance'}
      </Txt>
      <View style={[styles.line, columns ? styles.beside : null]}>
        <Txt
          testID="balance"
          kind="balance"
          color={WHITE}
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.5}
          style={[styles.balance, columns ? styles.large : null]}
        >
          <CountingMoney minor={totalMinor} />
        </Txt>
        <IconButton
          plain
          icon={hidden ? 'eyeOff' : 'eye'}
          label="Hide amounts"
          color={WHITE}
          selected={hidden}
          onPress={() => writeAmountsHidden(!hidden)}
        />
      </View>
      {!waits && <Under line={line} onCheck={onCheck} />}
    </>
  );
}

function Under({
  line,
  onCheck,
}: {
  line: ReturnType<typeof homeLine>;
  onCheck: () => Promise<void>;
}): ReactNode {
  const [busy, setBusy] = useState(false);
  if (!line || line.kind === 'ready' || line.kind === 'kept' || 'id' in line)
    return null;
  if (line.kind === 'check-again')
    return (
      <TextButton
        color={WHITE}
        label="Something changed. Check again"
        onPress={() => {
          if (busy) return;
          setBusy(true);
          void onCheck().finally(() => setBusy(false));
        }}
      />
    );
  return (
    <Txt kind="small" color={WHITE} testID="home-line">
      {said(line)}
    </Txt>
  );
}

const ButtonBones = () => (
  <Pair>
    <Bone height={50} on="purple" round />
    <Bone height={50} on="purple" round />
  </Pair>
);
const HeroBones = () => (
  <View accessible accessibilityLabel="Loading your balance">
    <View style={styles.bones}>
      <Bone height={16} width={130} on="purple" />
      <Bone height={46} width={220} on="purple" />
    </View>
  </View>
);

const styles = StyleSheet.create({
  line: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  balance: { flexShrink: 1, letterSpacing: -0.96 },
  beside: { justifyContent: 'flex-start' },
  large: { fontSize: 60, lineHeight: 70 },
  start: { marginBottom: 6 },
  bones: { gap: 10 },
  waiting: { gap: 26 },
});
