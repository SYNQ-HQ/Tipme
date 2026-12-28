import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type { OwnPayoutDestinationState } from '@tipme/contracts';
import { WITHDRAW_SPLIT_COPY } from '@tipme/contracts/copy';
import { withdrawalMinimumMinor } from '@tipme/domain';
import {
  useBusinessMoney,
  type BusinessMoneyModel,
} from '@/app/dashboard/business/sections/use-business-money';
import { useAmountsHidden } from '@/components/dashboard-poster/hidden-amount';
import { useWithdrawalPin } from '@/components/dashboard-redesign/use-withdrawal-pin';
import { usePanel } from '@/components/dashboard/use-panel';
import { useOnline } from '@/components/use-online';
import { holderName } from '@/lib/bank-holder-name';
import { formatNaira } from '@/lib/demo-amount';
import { groupDigits, wrongPinWords } from '@/lib/redesign-withdraw';
import { bankLabel } from '@/lib/withdrawal-bank';
import { AmountField, type InputHandle } from '~/ui/field';
import { Icon } from '~/ui/icon';
import { Money, Sentence } from '~/ui/money';
import {
  Bones,
  Card,
  LoadFailed,
  Panel,
  Problem,
  Row,
  Slip,
  Steps,
  Tag,
} from '~/ui/parts';
import { Button, buzz } from '~/ui/press';
import { BRAND, RADIUS, useTheme } from '~/ui/theme';
import { say } from '~/ui/toast';
import { Txt } from '~/ui/type';
import { DirectBankForm } from '~/withdraw/bank-form';
import { DigitsField } from '~/withdraw/digits-field';
import { LeaveSheet, Pairs, Quiet, useNairaWords } from '~/withdraw/parts';
import { PinPanel } from '~/withdraw/pin-panel';
import { usePull } from './again';
import type { PartProps } from './page';
import { Lead, PanelBones, Priced } from './parts';
import { Flow, SheetActs, Step } from './sheets';

/**
 * The business's share of tips, its bank and its withdrawals. Owners only. Every read, rule and request
 * is useBusinessMoney()'s.
 */
export function BusinessMoney({ business }: PartProps) {
  // Back from our payment partner's page: read afresh, as the website's own page is.
  const [visit, setVisit] = useState(0);
  useEffect(() => {
    const back = () => setVisit((n) => n + 1);
    window.addEventListener('pageshow', back);
    return () => window.removeEventListener('pageshow', back);
  }, []);
  return <MoneyPart key={visit} businessId={business.id} />;
}

function MoneyPart({ businessId }: { businessId: string }) {
  const t = useTheme();
  const money = useBusinessMoney(businessId);
  const online = useOnline();
  const [withdrawing, setWithdrawing] = useState(false);
  const { loaded, state, load, payoutSteps } = money;
  usePull(load);
  if (loaded.kind === 'loading')
    return (
      <PanelBones
        label="Loading the business’s balance"
        heights={[24, 56, 56]}
      />
    );
  if (loaded.kind === 'failed') return <LoadFailed onRetry={load} />;
  if (loaded.kind === 'off')
    return (
      <Lead
        title="Sharing isn’t open yet"
        body="The business’s share of tips shows here once it is."
      />
    );
  const { balance, quote } = loaded;
  const needsAccount =
    balance.payoutAccount === 'needed' ||
    balance.payoutAccount === 'setting_up';
  const onTheWay = BigInt(balance.onTheWayMinor);
  const heldBack = BigInt(balance.heldBackMinor);
  const quiet = (text: string) => (
    <Txt key={text} color={t.cardQuiet} style={styles.under}>
      <Sentence text={text} />
    </Txt>
  );
  const close = () => {
    money.setRaw('');
    setWithdrawing(false);
  };
  return (
    <>
      <Card testID="business-balance">
        <Txt color={t.cardQuiet}>
          {state.canWithdraw ? 'Ready to withdraw' : 'Balance'}
        </Txt>
        <Txt kind="big" color={t.cardInk}>
          <Money
            minor={
              state.canWithdraw ? state.withdrawableMinor : balance.balanceMinor
            }
          />
        </Txt>
        {state.canWithdraw ? (
          <Button
            label="Withdraw"
            kind="white"
            disabled={!online}
            onPress={() => setWithdrawing(true)}
            style={styles.gap}
          />
        ) : balance.balanceMinor === '0' ? (
          quiet('The business’s share of tips shows here.')
        ) : (
          // The steps below say what to do about an account or a bank.
          !payoutSteps && quiet(state.notice.body)
        )}
        {(onTheWay > 0n || heldBack > 0n) && (
          <View style={styles.gap}>
            {onTheWay > 0n && (
              <Row
                title="On its way in"
                small="Shares of tips that haven’t arrived yet"
                end={
                  <Txt weight={700} color={t.cardInk}>
                    <Money minor={onTheWay} />
                  </Txt>
                }
              />
            )}
            {heldBack > 0n && (
              <Row
                title="Held back"
                small="A tip was refunded after you withdrew its share. It comes out of your next shares."
                end={
                  <Txt weight={700} color={t.cardInk}>
                    <Money minor={heldBack} />
                  </Txt>
                }
              />
            )}
          </View>
        )}
        {state.extraNotices.map((notice) => quiet(notice.body))}
        {quote?.inReview &&
          quiet('A withdrawal is being checked by our payment partner.')}
      </Card>
      {payoutSteps && (
        <Panel title="Where should your share go?">
          <Steps
            steps={payoutSteps.map((step) => ({
              label: step.title,
              small: step.body,
              state: step.status === 'done' ? 'done' : 'next',
            }))}
          />
          {needsAccount && (
            <>
              <Quiet>
                They ask for the business’s registered name and a bank account
                in that name.
              </Quiet>
              <Problem>{money.setupError}</Problem>
              <Button
                full
                kind="purple"
                label={
                  balance.payoutAccount === 'setting_up'
                    ? 'Finish setting it up'
                    : 'Set up the payout account'
                }
                busy={money.settingUp}
                disabled={!online}
                onPress={() => void money.setUpAccount()}
                style={styles.gap}
              />
            </>
          )}
        </Panel>
      )}
      {!needsAccount && (
        <Bank
          path={`${money.base}/payout-destination`}
          bankWord={state.bankWord}
          onSaved={() => void load()}
        />
      )}
      <Flow
        onClose={close}
        step={
          withdrawing && (
            <Withdraw money={money} online={online} onClose={close} />
          )
        }
      />
    </>
  );
}

const STATUS = {
  usable: 'Usable',
  pending_review: 'Being checked',
  rejected: 'Rejected',
} as const;

/** The business's own bank: Withdraw's form, with the business's address and only the bank's own name. */
function Bank({
  path,
  bankWord,
  onSaved,
}: {
  path: string;
  /** What it waits for, while TipMe holds it back. */
  bankWord: string | null;
  onSaved: () => void;
}) {
  const t = useTheme();
  const own = usePanel<OwnPayoutDestinationState>(path, { resync: false });
  usePull(own.reload);
  const [changing, setChanging] = useState(false);
  if (!own.data)
    return (
      <Panel title="Bank account">
        {own.error ? (
          <>
            <Slip title="Couldn’t load your bank account">
              Please try again.
            </Slip>
            <Button
              full
              kind="quiet"
              label="Try again"
              onPress={() => void own.reload()}
              style={styles.gap}
            />
          </>
        ) : (
          <Bones
            on="sheet"
            label="Checking your bank account"
            heights={[72, 56]}
          />
        )}
      </Panel>
    );
  const { destination, bankChangesFrom } = own.data;
  // While changes are paused, the form says so and until when.
  const form =
    Boolean(bankChangesFrom) ||
    changing ||
    !destination ||
    destination.status === 'rejected';
  const holder = holderName(destination?.accountName);
  return (
    <Panel title="Bank account" testID="business-bank">
      <Quiet>
        The business’s own account, in the business’s name. Changing it takes a
        code from your email, and withdrawals wait 24 hours after a change.
      </Quiet>
      {destination && (
        <View
          accessible
          style={[styles.bank, { backgroundColor: t.sheetTile }]}
        >
          <View style={styles.face}>
            <Icon name="bank" color={BRAND.white} size={20} />
          </View>
          <View style={styles.words}>
            <Txt kind="strong" color={t.sheetInk}>
              {bankLabel(destination)}
            </Txt>
            {holder && (
              <Txt kind="tiny" color={t.sheetQuiet}>
                {holder}
              </Txt>
            )}
            <View style={styles.tag}>
              <Tag
                on="sheet"
                tone={
                  bankWord !== null || destination.status !== 'usable'
                    ? 'wait'
                    : 'good'
                }
              >
                {bankWord ?? STATUS[destination.status]}
              </Tag>
            </View>
          </View>
        </View>
      )}
      {destination?.status === 'pending_review' && (
        <Quiet>
          You can withdraw once it’s confirmed. We’ll keep checking.
        </Quiet>
      )}
      {form ? (
        <DirectBankForm
          path={path}
          nameFromBank
          onCancel={() => setChanging(false)}
          onSaved={() => {
            setChanging(false);
            void own.reload();
            onSaved();
            say('Bank account saved');
          }}
        />
      ) : (
        <Button
          full
          kind="quiet"
          label="Change bank account"
          onPress={() => setChanging(true)}
          style={styles.gap}
        />
      )}
    </Panel>
  );
}

function Withdraw({
  money,
  online,
  onClose,
}: {
  money: BusinessMoneyModel;
  online: boolean;
  onClose: () => void;
}) {
  const t = useTheme();
  const naira = useNairaWords();
  const pin = useWithdrawalPin();
  const hidden = useAmountsHidden();
  const [typedPin, setTypedPin] = useState('');
  const [pinProblem, setPinProblem] = useState('');
  const [sent, setSent] = useState<{
    amount: string;
    to: string | null;
    parts: number;
  } | null>(null);
  const pinInput = useRef<InputHandle>(null);
  const sending = useRef(false);
  // All of it, until they type another amount; never while amounts are hidden.
  const started = useRef(false);
  const { loaded, state, chosen, summary, busy, error, raw, everything } =
    money;
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    if (!hidden && raw === '') everything();
  }, [hidden, raw, everything]);
  const quote =
    loaded.kind === 'ready' && loaded.quote?.state === 'ready'
      ? loaded.quote
      : null;

  if (sent)
    return (
      <Step title="On its way">
        <Txt kind="big" color={t.sheetInk}>
          <Sentence text={sent.amount} />
        </Txt>
        <Quiet>
          {`To ${sent.to ?? 'the business’s bank'}.${sent.parts > 1 ? ` ${WITHDRAW_SPLIT_COPY.mayArrive(sent.parts)}` : ''}`}
        </Quiet>
        <SheetActs main="Done" onMain={onClose} />
      </Step>
    );
  if (!pin.known)
    return (
      <Step title="Withdraw">
        <Bones on="sheet" label="Loading" heights={[62, 56]} />
      </Step>
    );
  // The same PIN as the person's own withdrawals: set, locked or waiting, it stands first.
  if (pin.gate !== 'open' || pin.step !== null)
    return (
      <Step title="Withdrawal PIN">
        <LeaveSheet value={onClose}>
          <PinPanel pin={pin} onSaved={() => pin.setStep(null)} />
        </LeaveSheet>
      </Step>
    );
  // Read again after a refusal, and nothing can go now: the page behind says why.
  if (!quote || !state.canWithdraw)
    return (
      <Step title={state.notice.title}>
        <Quiet>{state.notice.body}</Quiet>
        <SheetActs main="Close" onMain={onClose} />
      </Step>
    );

  const problem =
    error ||
    (chosen === null || summary
      ? ''
      : chosen > state.withdrawableMinor
        ? 'That’s more than you have ready.'
        : `The smallest withdrawal is ${formatNaira(withdrawalMinimumMinor())}, or everything you have.`);
  const needsPin = pin.state?.required ?? false;
  const submit = async () => {
    if (sending.current || !online) return;
    if (chosen === null)
      return money.setError('Enter an amount, like 1000 or 1,000.50.');
    if (!summary) return;
    if (needsPin && typedPin.length !== 4) {
      setPinProblem('Enter all 4 digits.');
      return pinInput.current?.focus();
    }
    sending.current = true;
    setPinProblem('');
    const to = bankLabel(quote.destination);
    const result = await money.send(needsPin ? typedPin : undefined);
    sending.current = false;
    if (result.kind === 'sent') {
      buzz.done();
      return setSent({
        amount: result.sent.amount,
        to,
        parts: result.sent.parts?.length ?? 1,
      });
    }
    setTypedPin('');
    if (result.kind === 'refused') return;
    if (result.code !== 'WITHDRAWAL_PIN_WRONG') return void pin.reload();
    setPinProblem(wrongPinWords(result.triesLeft));
    pinInput.current?.focus();
  };
  const amount = chosen === null ? null : naira(chosen);
  const shown = raw.replace(/^₦\s*/, '');
  return (
    <Step title="Withdraw" busy={busy}>
      <AmountField
        testID="business-amount"
        label="Amount to withdraw, in naira"
        problem={problem}
        keyboardType="decimal-pad"
        inputMode="decimal"
        editable={!busy}
        value={shown}
        onChangeText={(text) => {
          // Commas go in only while typing at the end, so the caret never jumps.
          const atEnd = text.startsWith(shown) || shown.startsWith(text);
          money.setRaw(atEnd ? groupDigits(text) : text);
        }}
      />
      <Pairs
        rows={[
          ['To', bankLabel(quote.destination)],
          [
            'Bank transfer fee',
            quote.feePaidBy === 'tipme' ? (
              'TipMe pays it'
            ) : (
              <Priced
                key="fee"
                of={formatNaira(summary?.feeMinor ?? quote.feeMinor)}
              />
            ),
          ],
          summary && [
            'You get',
            <Money key="get" minor={summary.receiveMinor} />,
          ],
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
              : amount
                ? `Withdraw ${amount}`
                : 'Withdraw'
        }
        busy={busy}
        disabled={!online}
        onMain={() => void submit()}
      />
      <Quiet small>
        {`Once sent, a withdrawal can’t be cancelled.${money.payments > 1 ? ` ${WITHDRAW_SPLIT_COPY.mayArrive(money.payments)}` : ''}`}
      </Quiet>
      {needsPin && (
        <Button
          full
          kind="quiet"
          label="Forgot PIN"
          disabled={busy}
          onPress={() => pin.setStep('forgot')}
          style={styles.gap}
        />
      )}
    </Step>
  );
}

const styles = StyleSheet.create({
  under: { marginTop: 8 },
  gap: { marginTop: 14 },
  bank: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginTop: 14,
    padding: 14,
    borderRadius: RADIUS.slip,
    borderCurve: 'continuous',
  },
  face: {
    alignItems: 'center',
    justifyContent: 'center',
    width: 44,
    height: 44,
    borderRadius: 14,
    borderCurve: 'continuous',
    backgroundColor: BRAND.purple,
  },
  words: { flex: 1, minWidth: 0 },
  tag: { flexDirection: 'row', marginTop: 4 },
});
