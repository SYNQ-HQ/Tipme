'use client';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { PosterSheet } from '@/components/dashboard-poster/poster-sheet';
import { formatNaira } from '@/lib/demo-amount';
import { monthBought, payWords } from '@/lib/redesign-pro';
import { wrongPinWords } from '@/lib/redesign-withdraw';
import { Money, Pair } from './parts';
import type { Plan } from './pro-notices';
import { useWithdrawalPin } from './use-withdrawal-pin';
import { DigitsField, PinPanel } from './withdraw-pin';

/** A price: never the person's own money, so the eye on Home does not hide it. */
export const Price = ({ minor }: { minor: string }) => (
  <span className="money">{formatNaira(minor)}</span>
);

/**
 * Paying for a month of Pro: what it buys, how, and the withdrawal PIN when it comes from the balance
 * (owner, 24 Dec 2026). Every request is useProPlan()'s, so today's Settings and this pay one way. A
 * card or bank transfer goes on to the payment itself; a payment from the balance is answered here.
 */
export function PaySheet({
  plan,
  online,
  onClose,
}: {
  plan: Plan;
  online: boolean;
  onClose: () => void;
}) {
  const titleId = useId();
  const pin = useWithdrawalPin();
  const [method, setMethod] = useState<'card' | 'balance'>('card');
  const [asking, setAsking] = useState(false);
  const { price, pro, busy, problem } = plan;
  if (!price) return null;

  const settingPin = pin.gate !== 'open' || pin.step !== null;
  const title = payWords(plan.onPro, plan.grace);
  const offered = pro?.methods.includes('balance') ?? false;
  const month = monthBought(pro?.current ?? null, new Date());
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
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (busy || !online) return;
    plan.clearProblem();
    if (method === 'card') return void plan.buy();
    if (pin.state?.required) return setAsking(true);
    void fromBalance();
  };

  if (asking && settingPin)
    return (
      <PosterSheet
        open
        onClose={onClose}
        title="Withdrawal PIN"
        className="dr-wdsheet"
      >
        <PinPanel pin={pin} onSaved={() => pin.setStep(null)} />
        <button
          type="button"
          className="dr-btn dr-btn--quiet dr-btn--full"
          onClick={back}
        >
          Pay another way
        </button>
      </PosterSheet>
    );
  if (asking)
    return (
      <AskPin
        titleId={titleId}
        priceMinor={price.amountMinor}
        busy={busy}
        online={online}
        onPay={fromBalance}
        onBack={back}
        onForgot={() => pin.setStep('forgot')}
        onClose={onClose}
      />
    );
  return (
    <PosterSheet
      open
      onClose={onClose}
      title={title}
      labelledBy={titleId}
      busy={busy}
      testId="pro-pay"
    >
      <dl className="dr-pairs">
        <Pair label="One month of Pro">
          <Price minor={price.amountMinor} />
        </Pair>
        <Pair label="From">{month.from}</Pair>
        <Pair label="Until">{month.until}</Pair>
      </dl>
      <form onSubmit={submit}>
        <fieldset className="dr-pay" disabled={busy}>
          <legend>Pay with</legend>
          <label>
            <input
              type="radio"
              name="pro-pay"
              checked={method === 'card'}
              onChange={() => setMethod('card')}
            />
            <span>Card or bank transfer</span>
          </label>
          {offered && (
            <label data-off={!plan.balanceOn || undefined}>
              <input
                type="radio"
                name="pro-pay"
                checked={method === 'balance'}
                disabled={!plan.balanceOn}
                onChange={() => setMethod('balance')}
              />
              <span>
                My TipMe balance
                <small>
                  {plan.balanceMinor !== null && (
                    <>
                      <Money minor={plan.balanceMinor} /> ready.{' '}
                    </>
                  )}
                  {plan.balanceOn
                    ? 'Paid at once.'
                    : 'That’s less than the price.'}
                </small>
              </span>
            </label>
          )}
        </fieldset>
        {method === 'card' && plan.renewOffered && (
          <button
            type="button"
            role="switch"
            className="dr-switch"
            aria-checked={plan.renew}
            disabled={busy}
            onClick={() => plan.setRenew(!plan.renew)}
          >
            <span>
              Renew on this card each month
              <small>
                If you pay by card, it’s charged a day before your month ends.
                Turn it off any time.
              </small>
            </span>
            <i aria-hidden="true" />
          </button>
        )}
        <p className="dr-problem" role="alert">
          {problem}
        </p>
        <button
          type="submit"
          className="dr-btn dr-btn--black dr-btn--full"
          aria-busy={busy}
          disabled={!online}
        >
          {!online ? (
            'Pay when you’re back online'
          ) : busy ? (
            method === 'card' ? (
              'Taking you to payment…'
            ) : (
              'Paying…'
            )
          ) : method === 'card' ? (
            'Continue to payment'
          ) : (
            <span>
              Pay <Price minor={price.amountMinor} /> from my balance
            </span>
          )}
        </button>
      </form>
      <p className="dr-fine">
        {method === 'card'
          ? 'Nothing is taken until you pay on the next page.'
          : pin.state?.required
            ? 'You’ll enter your withdrawal PIN next.'
            : 'It’s taken from your balance when you tap.'}
      </p>
    </PosterSheet>
  );
}

/** The last step of paying from the balance: the PIN, the same one a withdrawal takes. */
function AskPin({
  titleId,
  priceMinor,
  busy,
  online,
  onPay,
  onBack,
  onForgot,
  onClose,
}: {
  titleId: string;
  priceMinor: string;
  busy: boolean;
  online: boolean;
  /** Answers the words for a wrong PIN; nothing when the sheet moves on. */
  onPay: (pin: string) => Promise<string | void>;
  onBack: () => void;
  onForgot: () => void;
  onClose: () => void;
}) {
  const [pin, setPin] = useState('');
  const [problem, setProblem] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const sending = useRef(false);
  useEffect(() => {
    input.current?.focus();
  }, []);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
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
    <PosterSheet
      open
      onClose={onClose}
      title="Enter your PIN"
      labelledBy={titleId}
      busy={busy}
      testId="pro-pin"
    >
      <dl className="dr-pairs">
        <Pair label="One month of Pro">
          <Price minor={priceMinor} />
        </Pair>
        <Pair label="From">My TipMe balance</Pair>
      </dl>
      <form onSubmit={(event) => void submit(event)} noValidate>
        <DigitsField
          label="Withdrawal PIN"
          length={4}
          secret
          value={pin}
          onChange={(digits) => {
            setPin(digits);
            setProblem('');
          }}
          problem={problem}
          inputRef={input}
        />
        <button
          type="submit"
          className="dr-btn dr-btn--black dr-btn--full"
          aria-busy={busy}
          disabled={!online}
        >
          {!online ? (
            'Pay when you’re back online'
          ) : busy ? (
            'Paying…'
          ) : (
            <span>
              Pay <Price minor={priceMinor} />
            </span>
          )}
        </button>
        <p className="dr-fine">It’s the same PIN you use to withdraw.</p>
      </form>
      <div className="dr-pairbtns">
        <button
          type="button"
          className="dr-btn dr-btn--quiet dr-btn--full"
          disabled={busy}
          onClick={onBack}
        >
          Go back
        </button>
        <button
          type="button"
          className="dr-btn dr-btn--quiet dr-btn--full"
          disabled={busy}
          onClick={onForgot}
        >
          Forgot PIN
        </button>
      </div>
    </PosterSheet>
  );
}
