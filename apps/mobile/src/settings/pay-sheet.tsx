import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { useOnline } from '@/components/use-online';
import { useWithdrawalPin } from '@/components/dashboard-redesign/use-withdrawal-pin';
import { formatNaira } from '@/lib/demo-amount';
import { monthBought, payWords } from '@/lib/redesign-pro';
import { wrongPinWords } from '@/lib/redesign-withdraw';
import type { InputHandle } from '~/ui/field';
import { Choices, Pair, Problem, SwitchRow } from '~/ui/parts';
import { Button } from '~/ui/press';
import { Sheet } from '~/ui/sheet';
import { useNairaWords } from '~/withdraw/parts';
import { DigitsField } from '~/withdraw/digits-field';
import { PinPanel } from '~/withdraw/pin-panel';
import { Acts, Price, Soft } from './parts';
import type { Plan } from './plan-notices';

/**
 * Paying for a month of Pro: what it buys, how, and the withdrawal PIN when it comes from the balance.
 * Every request is useProPlan()'s. A card or bank transfer goes on to the payment's own page; a payment
 * from the balance is answered here.
 */
export function PaySheet({
  plan,
  open,
  onClose,
}: {
  plan: Plan;
  open: boolean;
  onClose: () => void;
}) {
  const online = useOnline();
  const own = useNairaWords();
  const pin = useWithdrawalPin();
  const [method, setMethod] = useState<'card' | 'balance'>('card');
  const [asking, setAsking] = useState(false);
  const { price, pro, busy, problem, following } = plan;
  // Back from the payment's page: the plan above says how it went.
  const wasFollowing = useRef(following);
  useEffect(() => {
    if (following && !wasFollowing.current) onClose();
    wasFollowing.current = following;
  }, [following, onClose]);
  if (!price) return null;

  const settingPin = asking && (pin.gate !== 'open' || pin.step !== null);
  const back = () => {
    pin.setStep(null);
    setAsking(false);
  };
  const fromBalance = async (typed?: string) => {
    const result = await plan.buyFromBalance(typed);
    if (!result) return;
    if (result.ok) return onClose();
    if (!result.pin) return setAsking(false);
    // The PIN's own refusals are said at the PIN, not as a problem with paying.
    plan.clearProblem();
    if (result.pin.code === 'WITHDRAWAL_PIN_WRONG')
      return wrongPinWords(result.pin.triesLeft);
    await pin.reload();
    setAsking(true);
  };
  const submit = () => {
    if (busy || !online) return;
    plan.clearProblem();
    if (method === 'card') return void plan.buy();
    if (pin.state?.required) return setAsking(true);
    void fromBalance();
  };
  const month = monthBought(pro?.current ?? null, new Date());
  const ready = plan.balanceMinor === null ? null : own(plan.balanceMinor);
  return (
    <Sheet
      open={open}
      title={
        settingPin
          ? 'Withdrawal PIN'
          : asking
            ? 'Enter your PIN'
            : payWords(plan.onPro, plan.grace)
      }
      busy={busy}
      onClose={onClose}
      testID="pro-pay"
    >
      {settingPin ? (
        <>
          <PinPanel pin={pin} onSaved={() => pin.setStep(null)} />
          <Acts>
            <Button label="Pay another way" kind="quiet" full onPress={back} />
          </Acts>
        </>
      ) : asking ? (
        <AskPin
          priceMinor={price.amountMinor}
          busy={busy}
          online={online}
          onPay={fromBalance}
          onBack={back}
          onForgot={() => pin.setStep('forgot')}
        />
      ) : (
        <>
          <Pair first label="One month of Pro">
            <Price minor={price.amountMinor} />
          </Pair>
          <Pair label="From">{month.from}</Pair>
          <Pair label="Until">{month.until}</Pair>
          <View pointerEvents={busy ? 'none' : 'auto'}>
            <Choices
              label="Pay with"
              value={method}
              onChange={setMethod}
              options={[
                { id: 'card', label: 'Card or bank transfer' },
                ...(pro?.methods.includes('balance')
                  ? [
                      {
                        id: 'balance' as const,
                        label: 'My TipMe balance',
                        small: `${ready ? `${ready} ready. ` : ''}${plan.balanceOn ? 'Paid at once.' : 'That’s less than the price.'}`,
                        disabled: !plan.balanceOn,
                      },
                    ]
                  : []),
              ]}
            />
          </View>
          {method === 'card' && plan.renewOffered && (
            <SwitchRow
              on="sheet"
              label="Renew on this card each month"
              small="If you pay by card, it’s charged a day before your month ends. Turn it off any time."
              value={plan.renew}
              disabled={busy}
              onChange={plan.setRenew}
            />
          )}
          <Problem>{problem}</Problem>
          <Acts>
            <Button
              label={
                !online
                  ? 'Pay when you’re back online'
                  : busy
                    ? method === 'card'
                      ? 'Taking you to payment…'
                      : 'Paying…'
                    : method === 'card'
                      ? 'Continue to payment'
                      : `Pay ${formatNaira(price.amountMinor)} from my balance`
              }
              full
              busy={busy}
              disabled={!online}
              onPress={submit}
            />
          </Acts>
          <Soft>
            {method === 'card'
              ? 'Nothing is taken until you pay on the next page.'
              : pin.state?.required
                ? 'You’ll enter your withdrawal PIN next.'
                : 'It’s taken from your balance when you tap.'}
          </Soft>
        </>
      )}
    </Sheet>
  );
}

/** The last step of paying from the balance: the PIN, the same one a withdrawal takes. */
function AskPin({
  priceMinor,
  busy,
  online,
  onPay,
  onBack,
  onForgot,
}: {
  priceMinor: string;
  busy: boolean;
  online: boolean;
  /** Answers the words for a wrong PIN; nothing when the sheet moves on. */
  onPay: (pin: string) => Promise<string | void>;
  onBack: () => void;
  onForgot: () => void;
}) {
  const [pin, setPin] = useState('');
  const [problem, setProblem] = useState('');
  const input = useRef<InputHandle>(null);
  const sending = useRef(false);
  useEffect(() => {
    input.current?.focus();
  }, []);
  const submit = async () => {
    if (sending.current || !online) return;
    if (pin.length !== 4) {
      setProblem('Enter all 4 digits.');
      return input.current?.focus();
    }
    sending.current = true;
    const wrong = await onPay(pin);
    sending.current = false;
    if (!wrong) return;
    setPin('');
    setProblem(wrong);
    input.current?.focus();
  };
  return (
    <>
      <Pair first label="One month of Pro">
        <Price minor={priceMinor} />
      </Pair>
      <Pair label="From">My TipMe balance</Pair>
      <DigitsField
        ref={input}
        label="Withdrawal PIN"
        length={4}
        secret
        value={pin}
        onChange={(digits) => {
          setPin(digits);
          setProblem('');
        }}
        onSubmit={() => void submit()}
        problem={problem}
      />
      <Acts>
        <Button
          label={
            !online
              ? 'Pay when you’re back online'
              : busy
                ? 'Paying…'
                : `Pay ${formatNaira(priceMinor)}`
          }
          full
          busy={busy}
          disabled={!online}
          onPress={() => void submit()}
        />
      </Acts>
      <Soft>It’s the same PIN you use to withdraw.</Soft>
      <Acts>
        <Button
          label="Go back"
          kind="quiet"
          full
          disabled={busy}
          onPress={onBack}
        />
        <Button
          label="Forgot PIN"
          kind="quiet"
          full
          disabled={busy}
          onPress={onForgot}
        />
      </Acts>
    </>
  );
}
