import {
  useLocalSearchParams,
  useNavigation,
  useRouter,
  type Href,
} from 'expo-router';
import { useEffect, useState } from 'react';
import {
  COLLECT_COPY,
  COLLECT_NAME_RECHECK_NOTICE,
} from '@tipme/contracts/copy';
import type { WithdrawModel } from '@/app/dashboard/withdraw/use-withdraw';
import { useShareLink } from '@/components/dashboard-poster/use-share-link';
import { usePaymentMode } from '@/components/payment-mode-context';
import { displaySettingsOf } from '@/lib/display-settings';
import { formatNaira } from '@/lib/demo-amount';
import type { MoneyBreakdown } from '@/lib/money-words';
import {
  PILOT_NOTICE_SUPPORT_EMAIL,
  PILOT_NOTICE_TEXT,
  pilotNoticeShown,
} from '@/lib/pilot';
import { newAccountsBox, type NewAccountsBox } from '@/lib/withdraw-state';
import { Flow, type FlowPage } from '~/shell/flow';
import { useRelease } from '~/shell/release';
import { ListRow, Section, ValueRow } from '~/ui/list';
import { Money } from '~/ui/money';
import { LoadFailed, Notice, Slip } from '~/ui/parts';
import { Button } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { OnSheet } from '~/ui/theme';
import { Amount, AmountWait } from './amount';
import { BankHeld, useBankPages } from './bank-pages';
import { rowOf, type JustSent } from './history';
import { Out } from './out';
import { AWAY, One } from './page';
import { useReadOut } from './parts';
import { ConfirmPage, usePinPages } from './pin-pages';
import { useWithdrawal } from './use-withdrawal';

/**
 * Withdraw on the iPhone: one sheet from how much to how it went (the board, batches 20 and 23). Its steps
 * slide in inside it: the bank, setting a PIN, entering it. `?follow=` opens it on a withdrawal already made.
 */
export function Withdraw() {
  return (
    <OnSheet value>
      <Steps />
    </OnSheet>
  );
}

function Steps() {
  const { follow } = useLocalSearchParams<{ follow?: string }>();
  const router = useRouter();
  const navigation = useNavigation();
  const all = useWithdrawal();
  const { model, pin, online, own, phase, needsPin, holder, heldUntil } = all;
  const { rows } = model.history;
  const [following, setFollowing] = useState(follow ?? null);
  const [sent, setSent] = useState<JustSent | null>(null);
  const [confirming, setConfirming] = useState(false);
  const pins = usePinPages(pin);
  const noBank =
    phase === 'collect-bank' ||
    (phase === 'blocked' && model.derived?.state.kind === 'no_destination');
  const bank = useBankPages({
    collect: model.collect,
    reload: model.reloadCollect,
    own,
    wanted: noBank,
    onSaved: () => {
      model.reloadAll();
      void own.reload();
    },
  });

  // Nothing pulls the sheet down while money, a PIN or a bank is on its way to being saved.
  const held = model.busy || pins.busy || bank.busy;
  useEffect(() => {
    navigation.setOptions({ gestureEnabled: !held });
  }, [navigation, held]);
  const leave = () => {
    // Pressed twice, it must not leave Home too.
    if (!navigation.isFocused()) return;
    if (router.canGoBack()) router.back();
    else router.replace('/dashboard' as Href);
  };

  // A read that leaves nothing to confirm closes the last step, so it never comes back unasked.
  if (
    confirming &&
    !model.busy &&
    (phase !== 'amount' || pin.gate !== 'open' || !model.derived?.figures)
  )
    setConfirming(false);

  // The one asked for; one the list no longer has (or knows by its first part) is its newest one.
  const followed =
    following === null
      ? null
      : (rows?.find((row) => row.payoutId === following) ?? rows?.[0] ?? null);
  const finding = following !== null && rows === null;
  const out = sent ? rowOf(model, sent.row.payoutId, sent) : followed;
  const failed = out?.state === 'failed';
  const outPage: FlowPage | null = out && {
    key: 'out',
    title: 'Withdrawal',
    small: true,
    // It has been sent: there is no way back to sending it. One only looked at has nothing behind it.
    held: sent !== null,
    done: failed && !sent ? undefined : leave,
    body: (
      <Out
        model={model}
        row={out}
        sent={sent}
        holder={holder}
        onBank={() => {
          setFollowing(null);
          setSent(null);
          bank.open('account');
        }}
      />
    ),
  };

  const amount = phase === 'amount' && !pins.closed;
  const main: FlowPage = {
    key: 'main',
    title: 'Withdraw',
    small: true,
    body: finding ? (
      model.history.failed ? (
        <Broken onRetry={async () => model.reloadAll()} />
      ) : (
        <AmountWait />
      )
    ) : phase === 'failed' ? (
      <Broken onRetry={all.reload} />
    ) : all.waiting ? (
      <AmountWait />
    ) : noBank ? (
      <NoBank
        model={model}
        state={bank.state}
        rejected={own.data?.destination?.status === 'rejected'}
        heldUntil={heldUntil}
        onChoose={() => bank.open('banks')}
      />
    ) : phase === 'collect-coming' ? (
      <Coming model={model} questioned={all.questioned} />
    ) : phase === 'blocked' ? (
      <Blocked model={model} online={online} />
    ) : pins.closed ? (
      pins.closed(leave)
    ) : (
      <Amount
        model={model}
        online={online}
        sending={confirming}
        top={<First model={model} />}
        onBank={() => bank.open('account')}
        onContinue={() => setConfirming(true)}
      >
        <Beside
          model={model}
          questioned={all.questioned}
          onBank={() => bank.open('account')}
        />
      </Amount>
    ),
  };
  const confirm: FlowPage = {
    key: 'confirm',
    title: needsPin ? 'Enter PIN' : 'Check and confirm',
    small: true,
    held: model.busy,
    body: (
      <ConfirmPage
        model={model}
        holder={holder}
        needsPin={needsPin}
        online={online}
        asking={pins.busy}
        problem={pins.problem}
        onClose={() => setConfirming(false)}
        onPinRefused={() => {
          setConfirming(false);
          void pin.reload();
        }}
        onForgot={pins.forgot}
        onSent={(result) => setSent(all.rowFor(result))}
      />
    ),
  };
  const pages =
    outPage && !sent
      ? [outPage]
      : [
          main,
          ...bank.pages,
          ...(confirming && amount ? [confirm] : []),
          ...pins.pages,
          ...(outPage ? [outPage] : []),
        ];
  const back = () => {
    if (pins.pages.length > 0) pins.back();
    else if (confirming) setConfirming(false);
    else if (bank.pages.length > 0) bank.back();
  };
  return (
    <Flow
      pages={pages}
      onBack={back}
      leave={{ label: 'Close', icon: 'xmark', onPress: leave }}
    />
  );
}

const Broken = ({ onRetry }: { onRetry: () => Promise<unknown> }) => (
  <Screen testID="withdraw" offline={AWAY}>
    <LoadFailed onRetry={onRetry} />
  </Screen>
);

/** What came of the last thing done, before the amount. */
function First({ model }: { model: WithdrawModel }) {
  const { unsure, allSet } = model;
  useReadOut(unsure ? `${unsure.title}. ${unsure.body}` : '');
  return (
    <>
      {unsure && <Notice title={unsure.title} body={unsure.body} />}
      {allSet && <Notice quiet icon="check" body={COLLECT_COPY.verified} />}
    </>
  );
}

/** Beside a usable amount: what part of the balance can't go now, and why. */
function Beside({
  model,
  questioned,
  onBank,
}: {
  model: WithdrawModel;
  questioned: bigint;
  onBank: () => void;
}) {
  const { derived } = model;
  const box = newAccountsBox(model.collect, {
    availableMinor: model.balance.data?.availableMinor ?? '0',
  });
  return (
    <>
      <Questioned minor={questioned} />
      {model.collect?.paused && <Notice body={COLLECT_COPY.pausedRecipient} />}
      {derived?.state.review && (
        <Notice
          quiet
          icon="clock"
          body={`A withdrawal is being checked. ${derived.state.review}`}
        />
      )}
      {derived?.state.extraNotices.map((notice) => (
        <Notice
          key={notice.body}
          title={notice.title}
          body={notice.body}
          action={
            notice.href && notice.linkLabel
              ? notice.href.endsWith('#get-paid')
                ? { label: notice.linkLabel, onPress: onBank }
                : { label: notice.linkLabel, href: notice.href }
              : undefined
          }
        />
      ))}
      <NewAccounts box={box} />
      <Pilot />
    </>
  );
}

const Questioned = ({ minor }: { minor: bigint }) =>
  minor > 0n && (
    <Notice
      title="A payment to you is being questioned"
      body={`We’ve held ${formatNaira(minor)} until it’s settled.`}
    />
  );

/** A new account's rules, in one box. */
const NewAccounts = ({ box }: { box: NewAccountsBox | null }) =>
  box && (
    <Slip title={box.title}>
      {box.lines.map((line) => `• ${line}`).join('\n')}
    </Slip>
  );

/** The balance and what it is made of, when that is more than one thing. */
const MoneyParts = ({ money }: { money: MoneyBreakdown | null }) =>
  money &&
  money.totalMinor !== '0' && (
    <Section testID="money-parts">
      <ValueRow label="Your balance">
        <Money minor={money.totalMinor} />
      </ValueRow>
      {money.parts.length > 1 &&
        money.parts.map((part) => (
          <ListRow
            key={part.key}
            title={part.label}
            small={part.note}
            value={<Money minor={part.minor} />}
          />
        ))}
    </Section>
  );

/** Nowhere for the money to go yet, or a bank that is still being checked. */
function NoBank({
  model,
  state,
  rejected,
  heldUntil,
  onChoose,
}: {
  model: WithdrawModel;
  state: ReturnType<typeof useBankPages>['state'];
  /** The account there was can't be paid to. */
  rejected: boolean;
  heldUntil: string | null;
  onChoose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const { collect, money } = model;
  if (state === 'checking' || state === 'manual_review')
    return (
      <One
        icon="clock"
        title="Checking your bank"
        body={
          state === 'checking'
            ? COLLECT_COPY.checking
            : COLLECT_COPY.manualCheck
        }
        foot={
          state === 'checking' && (
            <Button
              full
              kind="purple"
              label="Check again"
              busy={busy}
              onPress={() => {
                setBusy(true);
                void model.reloadCollect().finally(() => setBusy(false));
              }}
            />
          )
        }
      >
        <MoneyParts money={money} />
      </One>
    );
  return (
    <One
      icon="bank"
      title="Where should your money go?"
      body={
        collect?.readdBank
          ? COLLECT_NAME_RECHECK_NOTICE.formLine
          : rejected
            ? 'Our payment partner can’t pay to your last account. Please add another.'
            : COLLECT_COPY.withdrawOwnName
      }
      foot={
        !heldUntil && (
          <Button full kind="purple" label="Choose bank" onPress={onChoose} />
        )
      }
    >
      {heldUntil && <BankHeld until={heldUntil} />}
      <MoneyParts money={money} />
    </One>
  );
}

/** Nothing to withdraw: when there will be, and the one thing that helps. */
function Nothing({
  words,
  title = 'Nothing to withdraw yet',
  children,
}: {
  words: string;
  title?: string;
  children?: React.ReactNode;
}) {
  const { share } = useShareLink();
  return (
    <One
      icon="bank"
      title={title}
      body={words}
      foot={
        <Button
          full
          kind="purple"
          label="Share link"
          onPress={() => void share()}
        />
      }
    >
      {children}
    </One>
  );
}

/** Where TipMe collects: money that is still arriving. */
function Coming({
  model,
  questioned,
}: {
  model: WithdrawModel;
  questioned: bigint;
}) {
  const { onItsWay, money } = model;
  if (!onItsWay) return null;
  const { warning, lamp, lines, newAccounts, bank } = onItsWay;
  return (
    <Nothing
      title={warning?.title}
      words={warning?.body ?? lamp?.text ?? 'Your next tip will be ready here.'}
    >
      <MoneyParts money={money} />
      <Questioned minor={questioned} />
      {lines
        // The questioned payment is already said above.
        .filter((line) => questioned === 0n || !/questioned/.test(line))
        .map((line) => (
          <Notice key={line} quiet icon="clock" body={line} />
        ))}
      <NewAccounts box={newAccounts} />
      {bank && <Notice quiet icon="bank" body={`${bank}.`} />}
    </Nothing>
  );
}

/** Why nothing can go now, and the one thing to do about it. */
function Blocked({ model, online }: { model: WithdrawModel; online: boolean }) {
  const [busy, setBusy] = useState(false);
  const { derived, money, latest } = model;
  if (!derived) return <AmountWait />;
  const { state, quote, notice } = derived;
  if (state.kind === 'ready') {
    const empty = quote?.state === 'ready' && quote.ledgerMinor === '0';
    return (
      <Nothing
        words={empty ? 'Your next tip will be ready here.' : notice.body}
      >
        {!empty && <MoneyParts money={money} />}
        <Beside model={model} questioned={0n} onBank={() => undefined} />
      </Nothing>
    );
  }
  const byStaff = quote?.state === 'paused' && quote.reason !== 'switched_off';
  const again =
    state.kind === 'needs_check' || state.kind === 'provider_unavailable';
  return (
    <One
      icon={state.kind === 'paused' ? 'pause' : again ? 'warn' : 'clock'}
      title={notice.title}
      body={
        byStaff
          ? 'Withdrawals are paused while support checks your account.'
          : notice.body
      }
      foot={
        again ? (
          <Button
            full
            kind="purple"
            label="Check again"
            disabled={!online}
            busy={busy}
            onPress={() => {
              setBusy(true);
              void latest.reload().finally(() => setBusy(false));
            }}
          />
        ) : byStaff ? (
          <Button
            full
            kind="purple"
            label="Ask support"
            href="/dashboard/help"
          />
        ) : (
          notice.href &&
          notice.linkLabel && (
            <Button
              full
              kind="purple"
              label={notice.linkLabel}
              href={notice.href}
            />
          )
        )
      }
    >
      <MoneyParts money={money} />
      {state.review && <Notice quiet icon="clock" body={state.review} />}
    </One>
  );
}

/** One quiet line where money moves, while TipMe is a closed pilot with real payments (lib/pilot.ts). */
function Pilot() {
  const release = useRelease();
  const mode = usePaymentMode();
  if (!pilotNoticeShown(displaySettingsOf(release), {}, mode)) return null;
  return (
    <Section testID="pilot-notice" foot={PILOT_NOTICE_TEXT}>
      <ListRow
        title={PILOT_NOTICE_SUPPORT_EMAIL}
        href={`mailto:${PILOT_NOTICE_SUPPORT_EMAIL}`}
      />
    </Section>
  );
}
