import { useCallback, useRef, useState, type ReactNode } from 'react';
import { View } from 'react-native';
import type {
  AppEarningsView,
  AppEarningsWithdrawal,
  AppFeeLine,
} from '@tipme/contracts';
import { useWithdrawalPin } from '@/components/dashboard-redesign/use-withdrawal-pin';
import { useOnline } from '@/components/use-online';
import { formatNaira } from '@/lib/demo-amount';
import {
  appWithdrawFigures,
  appWithdrawRefusal,
  earningsState,
  feeLineNet,
  feeLineWhen,
} from '@/lib/developers/app-earnings-words';
import {
  APP_WITHDRAW_UNSURE,
  appWithdrawAmountChosen,
  appWithdrawAnswered,
  appWithdrawKey,
} from '@/lib/developers/app-withdraw-try';
import { developerAppsApi } from '@/lib/developers/developer-api';
import { developerHref } from '@/lib/developers/developer-paths';
import { groupDigits, wrongPinWords } from '@/lib/redesign-withdraw';
import { apiDownload } from '@/lib/session-client';
import { isPinRefusal } from '@/lib/withdraw-state';
import { SheetActs } from '~/business/sheets';
import { Price } from '~/settings/parts';
import { AmountField, type InputHandle } from '~/ui/field';
import { Money } from '~/ui/money';
import { Card, Empty, Row } from '~/ui/parts';
import { Button, TextButton } from '~/ui/press';
import { useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';
import { DigitsField } from '~/withdraw/digits-field';
import { LeaveSheet, Pairs } from '~/withdraw/parts';
import { PinPanel } from '~/withdraw/pin-panel';
import { Acts, Failed, Mark, Older, Soft, useRead, Wait, Wrong } from './parts';
import { Flow, Step } from './sheets';

const LINE: Record<
  AppFeeLine['state'],
  { tone: 'plain' | 'wait' | 'bad'; words: string } | null
> = {
  ready: null,
  waiting: { tone: 'plain', words: 'Waiting' },
  held: { tone: 'wait', words: 'Held' },
  refunded: { tone: 'plain', words: 'Tip refunded, fee kept' },
  charged_back: { tone: 'bad', words: 'Taken back by the bank' },
};
const BELOW = 'You can withdraw again once new fees cover what’s owed back.';

const bankWords = (bank: { name: string; last4: string }) =>
  `${bank.name} ••${bank.last4}`;
const some = (minor: string) => BigInt(minor) > 0n;

/** What the app's own fees have earned, apart from the person's tips. */
export function AppEarnings({ clientId }: { clientId: string }) {
  const t = useTheme();
  const online = useOnline();
  const { value, reload } = useRead(
    useCallback(() => developerAppsApi.earnings(clientId), [clientId]),
  );
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  if (value.kind === 'loading')
    return <Wait words="Loading what the app earned" />;
  if (value.kind === 'failed')
    return <Failed what="Your app earnings" onRetry={reload} />;
  const view = value.data;
  const state = earningsState(view);
  if (state === 'closed')
    return (
      <Empty
        title="App earnings aren’t open yet"
        body="You can’t add a fee to tips for now."
      />
    );
  if (state === 'empty')
    return (
      <Empty
        title="Nothing earned yet"
        body="Your fee on each tip shows here. Set it in Settings; it’s added for people who agree to it when they connect."
      />
    );
  return (
    <>
      <Card>
        <Txt color={t.cardQuiet}>Ready to withdraw</Txt>
        <Txt kind="big" color={t.cardInk}>
          <Money minor={view.readyMinor} />
        </Txt>
        {view.returned && (
          <>
            <Soft on="card">
              {`Your bank sent ${formatNaira(view.returned.amountMinor)} back. It’s here again, with the fee.`}
            </Soft>
            <TextButton
              label="Check your bank"
              href="/dashboard/settings#get-paid"
              color={t.link}
            />
          </>
        )}
        {view.belowZero ? (
          <Soft on="card">{BELOW}</Soft>
        ) : !view.payout.ready ? (
          <>
            <Soft on="card">
              Before your first withdrawal, we check who you are.
            </Soft>
            <Acts>
              <Button
                kind="white"
                label="Check who I am"
                href="/dashboard/withdraw"
              />
            </Acts>
          </>
        ) : BigInt(view.readyMinor) < BigInt(view.minimumMinor) ? (
          <Soft on="card">
            <>
              The smallest withdrawal is <Price minor={view.minimumMinor} />.
            </>
          </Soft>
        ) : (
          <Acts>
            <Button
              kind="white"
              label="Withdraw"
              disabled={!online}
              onPress={() => setOpen(true)}
            />
          </Acts>
        )}
        {some(view.waitingMinor) && (
          <Figure
            title="Not ready yet"
            small="Each fee is ready when its tip is"
            minor={view.waitingMinor}
          />
        )}
        {some(view.heldMinor) && (
          <Figure
            title="Held"
            small={
              view.held
                ? `A supporter’s bank is checking a tip to @${view.held.handle}`
                : 'A supporter’s bank is checking a tip'
            }
            minor={view.heldMinor}
          />
        )}
        {view.belowZero && (
          <Figure
            title="Owed back"
            small={
              view.belowZeroCause ? (
                <>
                  A bank took back a{' '}
                  <Money minor={view.belowZeroCause.tipAmountMinor} />
                  {` tip to @${view.belowZeroCause.handle}`}
                </>
              ) : (
                'A bank took back a tip'
              )
            }
            minor={view.balanceMinor.replace(/^-/, '')}
          />
        )}
      </Card>
      {view.latest.length > 0 && (
        <Card title="Latest">
          <Lines of={view.latest} />
          <Acts>
            <Button
              small
              kind="card"
              label="See every fee"
              href={`${developerHref.app(clientId, 'earnings')}&view=fees`}
            />
          </Acts>
        </Card>
      )}
      <LeaveSheet value={close}>
        <Flow
          onClose={close}
          step={
            open && (
              <Withdraw
                clientId={clientId}
                view={view}
                reload={reload}
                onClose={close}
              />
            )
          }
        />
      </LeaveSheet>
    </>
  );
}

function Figure({
  title,
  small,
  minor,
}: {
  title: string;
  small: ReactNode;
  minor: string;
}) {
  const t = useTheme();
  return (
    <Row
      title={title}
      small={small}
      lines={4}
      end={
        <Txt weight={700} color={t.cardInk}>
          <Money minor={minor} />
        </Txt>
      }
    />
  );
}

function Lines({ of }: { of: AppFeeLine[] }) {
  const t = useTheme();
  return of.map((line, i) => {
    const mark = LINE[line.state];
    const net = feeLineNet(line);
    return (
      <Row
        key={line.tip || line.at}
        first={i === 0}
        title={`@${line.handle}`}
        lines={3}
        small={
          <>
            {`${feeLineWhen(line.at)}, on a `}
            <Money minor={line.tipMinor} /> tip
          </>
        }
        end={
          <>
            <Txt weight={700} color={t.cardInk}>
              {net.minus && '−'}
              <Money minor={net.minus ? net.minor : line.feeMinor} />
            </Txt>
            {mark && (
              <Mark on="card" tone={mark.tone}>
                {mark.words}
              </Mark>
            )}
          </>
        }
      />
    );
  });
}

/** Every fee the app earned, tip by tip. */
export function EveryFee({ clientId }: { clientId: string }) {
  const { value, reload, set } = useRead(
    useCallback(
      () => developerAppsApi.earningsFees(clientId, null),
      [clientId],
    ),
  );
  const [more, setMore] = useState<'' | 'busy' | 'failed'>('');
  const [file, setFile] = useState<'' | 'busy' | 'failed'>('');
  if (value.kind === 'loading') return <Wait words="Loading your fees" />;
  if (value.kind === 'failed')
    return <Failed what="Your fees" onRetry={reload} />;
  const { lines, nextCursor } = value.data;
  if (lines.length === 0)
    return (
      <Empty
        title="Nothing earned yet"
        body="Your fee on each tip shows here."
      />
    );
  const older = async () => {
    if (more === 'busy') return;
    setMore('busy');
    const result = await developerAppsApi.earningsFees(clientId, nextCursor);
    if (!result.ok) return setMore('failed');
    setMore('');
    set({
      lines: [...lines, ...result.data.lines],
      nextCursor: result.data.nextCursor,
    });
  };
  const download = async () => {
    if (file === 'busy') return;
    setFile('busy');
    const result = await apiDownload(
      `/v1/me/developer/apps/${encodeURIComponent(clientId)}/earnings/fees.csv`,
      `tipme-app-fees-${new Date().toISOString().slice(0, 10)}.csv`,
    );
    setFile(result.ok ? '' : 'failed');
  };
  return (
    <Card>
      <Button
        small
        kind="card"
        label="Download"
        busy={file === 'busy'}
        onPress={() => void download()}
      />
      <Wrong
        text={file === 'failed' ? 'The file didn’t download. Try again.' : ''}
      />
      <Lines of={lines} />
      <Soft on="card">The cost of the payment comes out of each fee.</Soft>
      {nextCursor && <Older more={more} onPress={() => void older()} />}
    </Card>
  );
}

/** The same steps as every other withdrawal: the PIN set or unlocked first, then the amount. */
function Withdraw({
  clientId,
  view,
  reload,
  onClose,
}: {
  clientId: string;
  view: AppEarningsView;
  reload: () => Promise<void>;
  onClose: () => void;
}) {
  const t = useTheme();
  const online = useOnline();
  const pin = useWithdrawalPin();
  const [typed, setTyped] = useState('');
  const [typedPin, setTypedPin] = useState('');
  const [pinProblem, setPinProblem] = useState('');
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<AppEarningsWithdrawal | null>(null);
  const pinInput = useRef<InputHandle>(null);
  const sending = useRef(false);
  const { bank } = view.payout;

  if (sent)
    return (
      <Step title="On its way">
        <View accessible accessibilityLiveRegion="polite">
          <Txt kind="big" color={t.sheetInk}>
            <Money minor={sent.arrivesMinor} />
          </Txt>
          <Soft>{`To ${bankWords(sent.bank)}.`}</Soft>
        </View>
        <SheetActs main="Done" onMain={onClose} />
      </Step>
    );
  if (!pin.known)
    return (
      <Step title="Withdraw">
        <Soft>One moment…</Soft>
      </Step>
    );
  if (pin.gate !== 'open' || pin.step !== null)
    return (
      <Step title="Withdrawal PIN">
        <PinPanel pin={pin} onSaved={() => pin.setStep(null)} />
      </Step>
    );
  const figures = appWithdrawFigures(typed, view);
  const needsPin = pin.state?.required ?? false;
  const choose = (value: string) => {
    setProblem('');
    appWithdrawAmountChosen(clientId);
    setTyped(groupDigits(value));
  };
  const submit = async () => {
    if (sending.current || !online) return;
    if (figures.amountMinor === null)
      return setProblem(figures.error ?? 'Enter an amount.');
    if (figures.arrivesMinor === null) return;
    if (needsPin && typedPin.length !== 4) {
      setPinProblem('Enter all 4 digits.');
      return pinInput.current?.focus();
    }
    sending.current = true;
    setBusy(true);
    setProblem('');
    setPinProblem('');
    const result = await developerAppsApi.withdrawEarnings(
      clientId,
      figures.amountMinor,
      appWithdrawKey(clientId),
      needsPin ? typedPin : undefined,
    );
    sending.current = false;
    setBusy(false);
    const answer = appWithdrawAnswered(clientId, result);
    if (result.ok) {
      setSent(result.data);
      void reload();
      return;
    }
    setTypedPin('');
    if (isPinRefusal(result.code)) {
      if (result.code !== 'WITHDRAWAL_PIN_WRONG') return void pin.reload();
      setPinProblem(wrongPinWords(result.triesLeft));
      return pinInput.current?.focus();
    }
    void reload();
    if (answer === 'unsure') return setProblem(APP_WITHDRAW_UNSURE);
    const words = appWithdrawRefusal(result.code);
    setProblem(words === 'below' ? BELOW : words);
  };
  return (
    <Step title="Withdraw" busy={busy}>
      <AmountField
        label="Amount to withdraw, in naira"
        editable={!busy}
        problem={problem || figures.error}
        value={typed}
        onChangeText={choose}
      />
      <TextButton
        label={
          <>
            All of it, <Money minor={view.readyMinor} />
          </>
        }
        color={t.sheetLink}
        onPress={() => choose((BigInt(view.readyMinor) / 100n).toString())}
      />
      <Pairs
        rows={[
          bank ? ['To', bankWords(bank)] : null,
          [
            'Bank transfer fee',
            <Price key="fee" minor={view.withdrawalFeeMinor} />,
          ],
          figures.arrivesMinor
            ? ['You get', <Money key="get" minor={figures.arrivesMinor} />]
            : null,
        ]}
      />
      {needsPin && (
        <DigitsField
          ref={pinInput}
          label="Withdrawal PIN"
          length={4}
          secret
          value={typedPin}
          onChange={(digits) => {
            setTypedPin(digits);
            setPinProblem('');
          }}
          onSubmit={() => void submit()}
          problem={pinProblem}
        />
      )}
      <SheetActs
        main={
          !online
            ? 'Withdraw when you’re back online'
            : busy
              ? 'Sending…'
              : 'Withdraw'
        }
        other={needsPin ? 'Forgot PIN' : undefined}
        busy={busy}
        disabled={!online || !bank}
        onMain={() => void submit()}
        onOther={() => pin.setStep('forgot')}
      />
      <Soft kind="small">Once sent, a withdrawal can’t be cancelled.</Soft>
    </Step>
  );
}
