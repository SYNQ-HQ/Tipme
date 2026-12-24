'use client';
import Link from 'next/link';
import {
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type Ref,
} from 'react';
import {
  isEasyWithdrawalPin,
  WITHDRAWAL_PIN_RESET_WAIT_MS,
  WITHDRAWAL_PIN_TRIES,
} from '@tipme/contracts';
import { pinSetWords, whenAt } from '@/lib/redesign-withdraw';
import type { WithdrawalPin } from './use-withdrawal-pin';

const HELP = '/dashboard/help';
const WAIT_HOURS = WITHDRAWAL_PIN_RESET_WAIT_MS / 3_600_000;

/** A short number on its own line: the emailed code, or the PIN (never shown as typed). */
export function DigitsField({
  label,
  length,
  secret = false,
  value,
  onChange,
  problem,
  inputRef,
}: {
  label: string;
  length: number;
  secret?: boolean;
  value: string;
  onChange: (digits: string) => void;
  problem: string;
  inputRef?: Ref<HTMLInputElement>;
}) {
  const id = useId();
  return (
    <>
      <label className="dr-field dr-field--digits" htmlFor={id}>
        {label}
      </label>
      <input
        id={id}
        ref={inputRef}
        className="dr-input dr-input--digits"
        type={secret ? 'password' : 'text'}
        inputMode="numeric"
        autoComplete={secret ? 'off' : 'one-time-code'}
        // A password manager must not offer to save a withdrawal PIN.
        data-1p-ignore={secret || undefined}
        data-lpignore={secret || undefined}
        value={value}
        aria-invalid={problem !== '' || undefined}
        aria-describedby={`${id}-problem`}
        onChange={(event) =>
          onChange(event.target.value.replace(/\D/g, '').slice(0, length))
        }
      />
      <p id={`${id}-problem`} className="dr-problem" role="alert">
        {problem}
      </p>
    </>
  );
}

/**
 * Setting the withdrawal PIN, where the amount would be: why, the emailed code, the PIN, the PIN
 * again. Also the lock after five wrong tries, and the wait after a new one. The code is checked when
 * the PIN is saved, so a wrong code comes back to its step and the chosen PIN is kept.
 */
export function PinPanel({
  pin,
  onSaved,
}: {
  pin: WithdrawalPin;
  /** Saved; `true` when withdrawals are open now. */
  onSaved: (open: boolean) => void;
}) {
  const { step, setStep, gate, state } = pin;
  const [code, setCode] = useState('');
  const [chosen, setChosen] = useState('');
  const [again, setAgain] = useState('');
  const [problem, setProblem] = useState('');
  const [said, setSaid] = useState('');
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const view = step ?? gate;
  // Each step's own field takes focus as it appears; a step without one, its heading. Not on the
  // first draw: the page has only just opened.
  const seen = useRef(step === null ? view : '');
  useEffect(() => {
    if (seen.current !== view) (input.current ?? heading.current)?.focus();
    seen.current = view;
  }, [view]);

  const refuse = (words: string) => {
    setProblem(words);
    input.current?.focus();
  };
  const go = (next: typeof step) => {
    setProblem('');
    setSaid('');
    setStep(next);
  };
  const sendCode = async () => {
    if (busy) return;
    setBusy(true);
    setProblem('');
    setSaid('');
    const result = await pin.requestCode();
    setBusy(false);
    if (!result.ok) return setProblem(pinSetWords(result));
    setCode('');
    if (step === 'code') setSaid('We’ve sent a new code.');
    else setStep('code');
  };
  const save = async (value: string) => {
    if (busy) return;
    setBusy(true);
    setProblem('');
    const result = await pin.save(code, value);
    setBusy(false);
    if (result.ok) {
      onSaved(result.data.withdrawalsFrom === null);
      return;
    }
    if (result.code === 'WITHDRAWAL_PIN_TOO_EASY') {
      setChosen('');
      setAgain('');
      setStep('choose');
    } else if (
      ['CODE_INVALID', 'CODE_EXPIRED', 'SIGN_IN_LOCKED'].includes(result.code)
    ) {
      // The PIN they chose is kept: the right code saves it.
      setCode('');
      setStep('code');
    }
    setProblem(pinSetWords(result));
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    if (step === 'code') {
      if (code.length !== 6)
        return refuse('Enter the 6-digit code from your email.');
      if (chosen && again === chosen) return void save(chosen);
      return go('choose');
    }
    if (step === 'choose') {
      if (chosen.length !== 4) return refuse('Enter all 4 digits.');
      if (isEasyWithdrawalPin(chosen))
        return refuse('That PIN is too easy to guess. Try another.');
      setAgain('');
      return go('again');
    }
    if (again.length !== 4) return refuse('Enter all 4 digits.');
    if (again !== chosen) {
      setAgain('');
      return refuse('The two PINs don’t match. Try again.');
    }
    void save(again);
  };

  const title = (words: string) => (
    <h2 ref={heading} tabIndex={-1}>
      {words}
    </h2>
  );
  const email = pin.held ? (
    <p className="dr-slip">{pin.held}</p>
  ) : (
    <>
      <p className="dr-problem" role="alert">
        {problem}
      </p>
      <button
        type="button"
        className="dr-btn dr-btn--black dr-btn--full"
        aria-busy={busy}
        onClick={() => void sendCode()}
      >
        Email me a code
      </button>
    </>
  );
  const notMe = (
    <Link className="dr-btn dr-btn--quiet dr-btn--full" href={HELP}>
      This wasn’t me
    </Link>
  );

  if (view === 'intro')
    return (
      <>
        {title('Set a withdrawal PIN')}
        <p className="dr-soft">
          You’ll enter this 4-digit PIN each time you withdraw. First we’ll
          email you a code to check it’s you.
        </p>
        {email}
      </>
    );
  if (view === 'forgot')
    return (
      <>
        {title('Set a new PIN')}
        <p className="dr-soft">
          We’ll email you a code to check it’s you. After you set a new PIN,
          withdrawals wait {WAIT_HOURS} hours.
        </p>
        {email}
        <button
          type="button"
          className="dr-btn dr-btn--quiet dr-btn--full"
          onClick={() => go(null)}
        >
          Keep my PIN
        </button>
      </>
    );
  if (view === 'lock')
    return (
      <>
        {title('Withdrawals are locked')}
        <p className="dr-soft">
          The wrong PIN was entered {WITHDRAWAL_PIN_TRIES} times. Your balance
          is safe. Set a new PIN to withdraw again.
        </p>
        {email}
        {notMe}
      </>
    );
  if (view === 'wait')
    return (
      <>
        {title(
          `Withdrawals open ${whenAt(state?.withdrawalsFrom ?? new Date().toISOString())}`,
        )}
        <p className="dr-soft">
          You set a new PIN, so withdrawals wait {WAIT_HOURS} hours. This
          protects your money if someone else changed it.
        </p>
        {notMe}
      </>
    );
  if (view === 'code')
    return (
      <>
        {title('Check your email')}
        <p className="dr-soft">
          We’ve sent a code to your email. Enter it to set your PIN.
        </p>
        <form onSubmit={submit} noValidate>
          <DigitsField
            key="code"
            label="6-digit code"
            length={6}
            value={code}
            onChange={(digits) => {
              setCode(digits);
              setProblem('');
            }}
            problem={problem}
            inputRef={input}
          />
          <button
            type="submit"
            className="dr-btn dr-btn--black dr-btn--full"
            aria-busy={busy}
          >
            Continue
          </button>
        </form>
        <button
          type="button"
          className="dr-btn dr-btn--quiet dr-btn--full"
          disabled={busy}
          onClick={() => void sendCode()}
        >
          New code
        </button>
        <p className="dr-fine" role="status">
          {said}
        </p>
      </>
    );
  if (view === 'choose')
    return (
      <>
        {title('Choose your PIN')}
        <p className="dr-soft">
          Pick 4 digits that are hard to guess. Don’t use your bank card PIN.
        </p>
        <form onSubmit={submit} noValidate>
          <DigitsField
            key="choose"
            label="New PIN"
            length={4}
            secret
            value={chosen}
            onChange={(digits) => {
              setChosen(digits);
              setProblem('');
            }}
            problem={problem}
            inputRef={input}
          />
          <button type="submit" className="dr-btn dr-btn--black dr-btn--full">
            Continue
          </button>
        </form>
      </>
    );
  return (
    <>
      {title('Enter it again')}
      <p className="dr-soft">This makes sure you typed the PIN you meant.</p>
      <form onSubmit={submit} noValidate>
        <DigitsField
          key="again"
          label="Repeat your PIN"
          length={4}
          secret
          value={again}
          onChange={(digits) => {
            setAgain(digits);
            setProblem('');
          }}
          problem={problem}
          inputRef={input}
        />
        <button
          type="submit"
          className="dr-btn dr-btn--black dr-btn--full"
          aria-busy={busy}
        >
          Save PIN
        </button>
      </form>
      <button
        type="button"
        className="dr-btn dr-btn--quiet dr-btn--full"
        disabled={busy}
        onClick={() => {
          setChosen('');
          go('choose');
        }}
      >
        Choose a different PIN
      </button>
    </>
  );
}
