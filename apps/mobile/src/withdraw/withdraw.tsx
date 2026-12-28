import { useRef, useState, type ReactNode, type RefObject } from 'react';
import { AccessibilityInfo, View } from 'react-native';
import type { OwnPayoutDestinationState } from '@tipme/contracts';
import {
  COLLECT_COPY,
  COLLECT_NAME_RECHECK_NOTICE,
} from '@tipme/contracts/copy';
import {
  useWithdraw,
  type WithdrawModel,
} from '@/app/dashboard/withdraw/use-withdraw';
import { useWithdrawalPin } from '@/components/dashboard-redesign/use-withdrawal-pin';
import { useShareLink } from '@/components/dashboard-poster/use-share-link';
import { usePanel } from '@/components/dashboard/use-panel';
import { usePaymentMode } from '@/components/payment-mode-context';
import { useOnline } from '@/components/use-online';
import { holderName } from '@/lib/bank-holder-name';
import { displaySettingsOf } from '@/lib/display-settings';
import type { MoneyBreakdown } from '@/lib/money-words';
import {
  PILOT_NOTICE_SUPPORT_EMAIL,
  PILOT_NOTICE_TEXT,
  pilotNoticeShown,
} from '@/lib/pilot';
import { posterWithdrawPhase } from '@/lib/poster-withdraw';
import { BACK, outKind, whenAt } from '@/lib/redesign-withdraw';
import { newAccountsBox, type NewAccountsBox } from '@/lib/withdraw-state';
import { useRelease } from '~/shell/release';
import type { InputHandle } from '~/ui/field';
import { Money, Sentence } from '~/ui/money';
import {
  Bones,
  Columns,
  LoadFailed,
  Notice,
  Panel,
  Slip,
  Stack,
} from '~/ui/parts';
import { Button } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { Sheet } from '~/ui/sheet';
import { useTheme } from '~/ui/theme';
import { say } from '~/ui/toast';
import { AmountForm } from './amount-form';
import { CollectBankForm } from './bank-form';
import { Confirm, type Sent } from './confirm';
import {
  rowOf,
  Withdrawal,
  WithdrawHistory,
  withdrawalTitle,
  type JustSent,
} from './history';
import {
  Acts,
  Disclosure,
  GoButton,
  Heading,
  LeaveSheet,
  Pairs,
  PanelLink,
  Quiet,
  Said,
  useNairaWords,
  useReadOut,
  useReturn,
  WhenSeen,
} from './parts';
import { PinPanel } from './pin-panel';

const GET_PAID = '/dashboard/settings#get-paid';
const LOADING = 'Loading what you can withdraw';
/** How long a sheet takes to slide away (ui/sheet.tsx). */
const SHEET_OUT_MS = 240;
/** By then a closed sheet is surely gone, and a field behind it can take the keyboard. */
const SHEET_GONE_MS = 420;

/** What stands over the amount: the last step, or one withdrawal. `n`: each opening starts afresh. */
type Step = { n: number } & (
  { kind: 'confirm' } | { kind: 'out'; payoutId: string }
);

/**
 * Withdraw, for its own screen and for the sheet over Home: every read, rule and request is
 * useWithdraw()'s, the hook the website's Withdraw calls too, and the PIN's rules are the server's.
 * `done`: the sheet about a withdrawal was closed.
 */
function useSteps(done: () => void) {
  const model = useWithdraw();
  const pin = useWithdrawalPin();
  const online = useOnline();
  const naira = useNairaWords();
  const own = usePanel<OwnPayoutDestinationState>('/v1/me/payout-destination', {
    resync: false,
  });
  const input = useRef<InputHandle>(null);
  const focusAmount = () =>
    void setTimeout(() => input.current?.focus(), SHEET_GONE_MS);
  const [step, setStep] = useState<Step | null>(null);
  // What the sheet shows while it slides away, too.
  const [shown, setShown] = useState<Step | null>(null);
  if (step && step !== shown) setShown(step);
  const [sent, setSent] = useState<JustSent | null>(null);
  const { balance, collect, collecting, onItsWay, latest, derived } = model;
  const phase = posterWithdrawPhase({
    balanceFailed: balance.error === 'load',
    collectFailed: model.collectFailed,
    summaryRead: balance.data !== null,
    collectKnown: model.collectKnown,
    collecting: collect !== null && collecting,
    collectComing: collect !== null && onItsWay !== null,
    quoteSettled: Boolean(latest.data || latest.error || latest.needsCheck),
    readyWithMoney: derived?.readyWithMoney ?? false,
  });
  const settingPin = pin.gate !== 'open' || pin.step !== null;
  // A live re-read that leaves the amount closes the last step, so it never comes back unasked.
  if (step?.kind === 'confirm' && (phase !== 'amount' || settingPin))
    setStep(null);

  const open = (
    next: { kind: 'confirm' } | { kind: 'out'; payoutId: string },
  ) => setStep((was) => ({ ...next, n: ((was ?? shown)?.n ?? 0) + 1 }));
  const openOne = (payoutId: string) => open({ kind: 'out', payoutId });
  const onSent = (result: Sent) => {
    const row: JustSent['row'] = {
      payoutId: result.payoutId,
      requestedAt: new Date().toISOString(),
      paidAt: null,
      currency: 'NGN',
      amountMinor: result.receiveMinor.toString(),
      state: 'requested',
      bank: derived?.ready?.destination ?? null,
      parts: null,
    };
    setSent({ takenMinor: result.amountMinor, row });
    openOne(result.payoutId);
    // The same sheet now says something else: it is read out as a new one would be.
    AccessibilityInfo.announceForAccessibility(
      withdrawalTitle(row, naira(row.amountMinor)),
    );
  };

  const row = shown?.kind === 'out' ? rowOf(model, shown.payoutId, sent) : null;
  const needsPin = pin.state?.required ?? false;
  const close = () => {
    setStep(null);
    if (step?.kind === 'out') done();
  };
  const sheet = shown && (
    <Sheet
      open={step !== null}
      onClose={close}
      busy={model.busy}
      title={
        shown.kind === 'confirm'
          ? needsPin
            ? 'Enter your PIN'
            : 'Check and confirm'
          : row
            ? withdrawalTitle(row, naira(row.amountMinor))
            : 'Withdraw'
      }
    >
      {shown.kind === 'confirm' ? (
        <Confirm
          key={shown.n}
          model={model}
          needsPin={needsPin}
          online={online}
          onClose={close}
          onPinRefused={() => {
            setStep(null);
            void pin.reload();
          }}
          onForgot={() => {
            setStep(null);
            pin.setStep('forgot');
          }}
          onSent={onSent}
        />
      ) : (
        row && (
          <LeaveSheet value={close}>
            <Withdrawal
              model={model}
              row={row}
              sent={sent}
              onRetry={() => {
                setStep(null);
                focusAmount();
              }}
            />
          </LeaveSheet>
        )
      )}
    </Sheet>
  );
  const questioned = BigInt(
    collect?.disputeHeldMinor ?? balance.data?.disputeHeldMinor ?? '0',
  );
  const holder = holderName(
    collect ? collect.bank?.accountName : own.data?.destination?.accountName,
  );
  const panel = (hideTitle: boolean): ReactNode => (
    <WithdrawPanel
      {...{ model, pin, phase, settingPin, online, questioned, holder }}
      hideTitle={hideTitle}
      input={input}
      sending={step?.kind === 'confirm'}
      onContinue={() => open({ kind: 'confirm' })}
    />
  );
  return {
    model,
    phase,
    panel,
    sheet,
    openOne,
    focusAmount,
    questioned,
    /** Null once a bank can be changed again. */
    heldUntil: own.data?.bankChangesFrom ?? null,
    waiting: phase === 'loading' || (phase === 'amount' && !pin.known),
    reload: async () => {
      await (balance.error === 'load'
        ? balance.reload()
        : model.reloadCollect());
    },
    readAgain: () =>
      Promise.all([
        model.reloadAll(),
        model.reloadCollect(),
        own.reload(),
        pin.reload(),
      ]),
  };
}

/** Withdraw's own screen: how much, the PIN, where the money is, and every withdrawal so far. */
export const Withdraw = () => (
  <WhenSeen>
    <WithdrawScreen />
  </WhenSeen>
);

function WithdrawScreen() {
  const steps = useSteps(() => undefined);
  useReturn(() => void steps.readAgain());
  const { model, phase, questioned, heldUntil } = steps;
  if (phase === 'failed')
    return (
      <Screen root title="Withdraw" testID="withdraw">
        <LoadFailed onRetry={steps.reload} />
      </Screen>
    );
  if (steps.waiting)
    return (
      <Screen root title="Withdraw" testID="withdraw">
        <Panel>
          <Bones on="sheet" label={LOADING} heights={[24, 62, 44, 150, 56]} />
        </Panel>
      </Screen>
    );
  const newest = model.history.rows?.[0] ?? null;
  return (
    <Screen
      root
      title="Withdraw"
      testID="withdraw"
      reads={[{ reload: steps.readAgain }]}
    >
      {newest && outKind(newest) === 'failed' && (
        <Notice
          title={
            <>
              <Money minor={newest.amountMinor} /> didn’t reach your bank
            </>
          }
          body={BACK}
          action={{
            label: 'See why',
            onPress: () => steps.openOne(newest.payoutId),
          }}
        />
      )}
      {heldUntil && (
        <Notice
          title="Bank changes are paused for now"
          body={`You changed your sign-in email recently, so for your security your bank account can’t be added or changed until ${whenAt(heldUntil)}.`}
        />
      )}
      {questioned > 0n && (
        <Notice
          title="A payment to you is being questioned"
          body={
            <>
              We’ve held <Money minor={questioned} /> until it’s settled.
            </>
          }
        />
      )}
      {model.collect?.paused && <Notice body={COLLECT_COPY.pausedRecipient} />}
      <Said text={model.allSet ? COLLECT_COPY.verified : ''} />
      <Columns>
        <Panel>
          {steps.panel(false)}
          <PilotNotice />
        </Panel>
        <Stack>
          <WithdrawHistory model={model} onOpen={steps.openOne} />
          <Disclosure question="Why is money sometimes held?">
            If something needs a second look, or we need to confirm who you are,
            a withdrawal can wait. Your money stays safe in your balance.
          </Disclosure>
        </Stack>
      </Columns>
      {steps.sheet}
    </Screen>
  );
}

/**
 * The same steps over Home. `follow` is a withdrawal to show instead of the amount ("See why"), until
 * "Try again" goes on to the amount. One the list no longer has (or knows by its first part) is its
 * newest one.
 */
export function WithdrawSheet({
  follow,
  onClose,
}: {
  follow: string | null;
  onClose: () => void;
}) {
  const t = useTheme();
  const naira = useNairaWords();
  const [leaving, setLeaving] = useState(false);
  const leave = () => {
    if (leaving) return;
    setLeaving(true);
    setTimeout(onClose, SHEET_OUT_MS);
  };
  // Sent from Home: done, so its sheet goes with the withdrawal's.
  const steps = useSteps(leave);
  const { model, phase } = steps;
  const [following, setFollowing] = useState(follow);
  const { rows } = model.history;
  const followed =
    following === null
      ? null
      : (rows?.find((row) => row.payoutId === following) ?? rows?.[0] ?? null);
  // The withdrawal to follow isn't known yet: never the amount for a moment first.
  const finding = following !== null && rows === null;
  const failed = phase === 'failed';
  const loading = steps.waiting || finding;
  return (
    <LeaveSheet value={leave}>
      <Sheet
        open={!leaving}
        onClose={leave}
        busy={model.busy}
        testID="withdraw-sheet"
        title={
          followed
            ? withdrawalTitle(followed, naira(followed.amountMinor))
            : !failed && !loading && phase === 'collect-bank'
              ? 'Add my bank'
              : 'Withdraw'
        }
      >
        {followed ? (
          <Withdrawal
            model={model}
            row={followed}
            sent={null}
            onRetry={() => {
              setFollowing(null);
              steps.focusAmount();
            }}
          />
        ) : failed ? (
          <View accessibilityLiveRegion="polite">
            <Quiet>
              That didn’t load. Your money is safe. Check your connection and
              try again.
            </Quiet>
            <Acts>
              <Button
                full
                label="Try again"
                onPress={() => void steps.reload()}
              />
            </Acts>
          </View>
        ) : loading ? (
          <Bones on="sheet" label={LOADING} heights={[62, 44, 150, 56]} />
        ) : (
          <>
            <Said
              text={model.allSet ? COLLECT_COPY.verified : ''}
              color={t.sheetInk}
            />
            {steps.panel(true)}
            <PanelLink label="See all withdrawals" href="/dashboard/withdraw" />
          </>
        )}
        {/* Inside this sheet: a phone shows a second one only over the first. */}
        {steps.sheet}
      </Sheet>
    </LeaveSheet>
  );
}

function WithdrawPanel({
  model,
  pin,
  phase,
  settingPin,
  online,
  questioned,
  holder,
  hideTitle,
  input,
  sending,
  onContinue,
}: {
  model: WithdrawModel;
  pin: ReturnType<typeof useWithdrawalPin>;
  phase: ReturnType<typeof posterWithdrawPhase>;
  settingPin: boolean;
  online: boolean;
  questioned: bigint;
  holder: string | null;
  /** In a sheet, whose title says it. */
  hideTitle: boolean;
  input: RefObject<InputHandle | null>;
  sending: boolean;
  onContinue: () => void;
}) {
  const { onItsWay, money } = model;
  useReadOut(model.unsure ? `${model.unsure.title}. ${model.unsure.body}` : '');
  const box =
    phase === 'collect-coming'
      ? (onItsWay?.newAccounts ?? null)
      : newAccountsBox(model.collect, {
          availableMinor: model.balance.data?.availableMinor ?? '0',
        });
  return (
    <>
      {model.unsure && (
        <Slip title={model.unsure.title}>{model.unsure.body}</Slip>
      )}
      {phase === 'collect-bank' && (
        <AddBank model={model} hideTitle={hideTitle} />
      )}
      {phase === 'collect-coming' && onItsWay && (
        <>
          <MoneyParts money={money} />
          {onItsWay.warning ? (
            <>
              <Heading>{onItsWay.warning.title}</Heading>
              <Quiet>{onItsWay.warning.body}</Quiet>
            </>
          ) : (
            <NothingYet
              words={onItsWay.lamp?.text ?? 'Your next tip will be ready here.'}
            />
          )}
          {onItsWay.lines
            // The questioned payment is already said above.
            .filter((line) => questioned === 0n || !/questioned/.test(line))
            .map((line) => (
              <Quiet key={line} small>
                {line}
              </Quiet>
            ))}
          <NewAccounts box={box} />
          {onItsWay.bank && <Quiet small>{`${onItsWay.bank}.`}</Quiet>}
        </>
      )}
      {phase === 'blocked' && <Blocked model={model} online={online} />}
      {phase === 'amount' &&
        (settingPin ? (
          <PinPanel
            pin={pin}
            onSaved={(isOpen) => {
              if (isOpen) say('PIN saved');
            }}
          />
        ) : (
          <>
            <Heading>How much?</Heading>
            {(money?.parts.length ?? 0) > 1 ? (
              <MoneyParts money={money} />
            ) : (
              money?.readyLine && <Quiet>{money.readyLine}</Quiet>
            )}
            <AmountForm
              model={model}
              online={online}
              holder={holder}
              sending={sending}
              input={input}
              onContinue={onContinue}
            />
            <PanelLink label="Change bank account" href={GET_PAID} />
            <Notices model={model} />
            <NewAccounts box={box} />
          </>
        ))}
    </>
  );
}

/** The balance and what it is made of, only the parts there are. */
function MoneyParts({ money }: { money: MoneyBreakdown | null }) {
  if (!money || money.totalMinor === '0') return null;
  const parts = money.parts.length > 1 ? money.parts : [];
  return (
    <Pairs
      testID="money-parts"
      rows={[
        ['Your balance', <Money key="total" minor={money.totalMinor} />],
        ...parts.map(
          (part) =>
            [
              part.note
                ? `${part.label} (${part.note.toLowerCase()})`
                : part.label,
              <Money key={part.key} minor={part.minor} />,
            ] as const,
        ),
      ]}
    />
  );
}

/** A new account's rules, in one box. */
function NewAccounts({ box }: { box: NewAccountsBox | null }) {
  if (!box) return null;
  return (
    <Slip title={box.title}>
      <Sentence text={box.lines.map((line) => `• ${line}`).join('\n')} />
    </Slip>
  );
}

/** Beside a usable amount: what part of the balance can't go now, and a withdrawal being checked. */
function Notices({ model }: { model: WithdrawModel }) {
  const { derived } = model;
  if (!derived) return null;
  return (
    <>
      {derived.state.review && (
        <Quiet small>
          {`A withdrawal is being checked. ${derived.state.review}`}
        </Quiet>
      )}
      {derived.state.extraNotices.map((notice) => (
        <View key={notice.body}>
          <Slip title={notice.title}>{notice.body}</Slip>
          {notice.href && notice.linkLabel && (
            <PanelLink label={notice.linkLabel} href={notice.href} />
          )}
        </View>
      ))}
    </>
  );
}

function NothingYet({ words }: { words: string }) {
  const { share } = useShareLink();
  return (
    <>
      <Heading>Nothing to withdraw yet</Heading>
      <Quiet>{words}</Quiet>
      <Acts>
        <Button
          kind="purple"
          label="Share my link"
          onPress={() => void share()}
        />
      </Acts>
    </>
  );
}

/** You collect: adding the bank here, and waiting while it is checked. */
function AddBank({
  model,
  hideTitle,
}: {
  model: WithdrawModel;
  hideTitle: boolean;
}) {
  const { collect } = model;
  if (!collect) return null;
  const bank = collect.readdBank ? null : collect.bank;
  return (
    <>
      <MoneyParts money={model.money} />
      {bank && bank.state !== 'verified' ? (
        <Heading>Checking your bank</Heading>
      ) : (
        !hideTitle && <Heading>Where should your money go?</Heading>
      )}
      {collect.readdBank && (
        <Quiet>{COLLECT_NAME_RECHECK_NOTICE.formLine}</Quiet>
      )}
      <CollectBankForm
        bank={bank}
        read={collect}
        bankList={model.bankList}
        onRetryBanks={model.retryBanks}
        onCheckAgain={model.reloadCollect}
        onAdded={(state) => {
          void model.reloadCollect();
          if (state === 'verified') model.reloadAll();
        }}
      />
    </>
  );
}

/** Why nothing can go now, and the one thing to do about it. */
function Blocked({ model, online }: { model: WithdrawModel; online: boolean }) {
  const [busy, setBusy] = useState(false);
  const { derived, money, latest } = model;
  if (!derived) return null;
  const { state, quote, notice } = derived;
  if (state.kind === 'ready') {
    const empty = quote?.state === 'ready' && quote.ledgerMinor === '0';
    return (
      <>
        {!empty && <MoneyParts money={money} />}
        <NothingYet
          words={empty ? 'Your next tip will be ready here.' : notice.body}
        />
        <Notices model={model} />
      </>
    );
  }
  const byStaff = quote?.state === 'paused' && quote.reason !== 'switched_off';
  const again =
    state.kind === 'needs_check' || state.kind === 'provider_unavailable';
  return (
    <>
      <MoneyParts money={money} />
      <Heading>{notice.title}</Heading>
      <Quiet>
        {byStaff
          ? 'Withdrawals are paused while support checks your account.'
          : notice.body}
      </Quiet>
      <Acts>
        {again ? (
          <Button
            full
            label={online ? 'Check again' : 'Check when you’re back online'}
            disabled={!online}
            busy={busy}
            onPress={() => {
              setBusy(true);
              void latest.reload().finally(() => setBusy(false));
            }}
          />
        ) : byStaff ? (
          <GoButton label="Ask support" href="/dashboard/help" />
        ) : (
          notice.href &&
          notice.linkLabel && (
            <GoButton
              kind="black"
              label={notice.linkLabel}
              href={notice.href}
            />
          )
        )}
      </Acts>
      {state.review && <Quiet small>{state.review}</Quiet>}
    </>
  );
}

/** One quiet line where money moves, while TipMe is a closed pilot with real payments (lib/pilot.ts). */
function PilotNotice() {
  const release = useRelease();
  const mode = usePaymentMode();
  if (!pilotNoticeShown(displaySettingsOf(release), {}, mode)) return null;
  return (
    <View testID="pilot-notice">
      <Quiet small>{PILOT_NOTICE_TEXT}</Quiet>
      <PanelLink
        label={PILOT_NOTICE_SUPPORT_EMAIL}
        href={`mailto:${PILOT_NOTICE_SUPPORT_EMAIL}`}
      />
    </View>
  );
}
