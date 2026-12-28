import { useEffect, useRef, useState } from 'react';
import {
  isEasyWithdrawalPin,
  WITHDRAWAL_PIN_RESET_WAIT_MS,
  WITHDRAWAL_PIN_TRIES,
} from '@tipme/contracts';
import type { WithdrawalPin } from '@/components/dashboard-redesign/use-withdrawal-pin';
import { pinSetWords, whenAt } from '@/lib/redesign-withdraw';
import type { InputHandle } from '~/ui/field';
import { Problem, Slip } from '~/ui/parts';
import { Button } from '~/ui/press';
import { say } from '~/ui/toast';
import { readFrom, type TextHandle } from '~/ui/type';
import { DigitsField } from './digits-field';
import { Acts, GoButton, Heading, Quiet } from './parts';

const HELP = '/dashboard/help';
const WAIT_HOURS = WITHDRAWAL_PIN_RESET_WAIT_MS / 3_600_000;
/** The code itself was refused: the PIN they chose is kept, and the right code saves it. */
const CODE_REFUSED = ['CODE_INVALID', 'CODE_EXPIRED', 'SIGN_IN_LOCKED'];

/**
 * Setting the withdrawal PIN, where the amount would be: why, the emailed code, the PIN, the PIN again.
 * Also the lock after five wrong tries, and the wait after a new one (withdraw-pin.tsx on the website).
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
  const [busy, setBusy] = useState(false);
  const input = useRef<InputHandle>(null);
  const heading = useRef<TextHandle>(null);
  const view = step ?? gate;
  // Each step's own field takes the keyboard as it appears; a step without one is read from its heading.
  // Not on the first draw: the page has only just opened.
  const seen = useRef(step === null ? view : '');
  useEffect(() => {
    if (seen.current !== view) {
      if (input.current) input.current.focus();
      else readFrom(heading.current);
    }
    seen.current = view;
  }, [view]);

  const refuse = (words: string) => {
    setProblem(words);
    input.current?.focus();
  };
  const go = (next: typeof step) => {
    setProblem('');
    setStep(next);
  };
  const sendCode = async () => {
    if (busy) return;
    setBusy(true);
    setProblem('');
    const result = await pin.requestCode();
    setBusy(false);
    if (!result.ok) return setProblem(pinSetWords(result));
    setCode('');
    if (step === 'code') say('We’ve sent a new code.');
    else setStep('code');
  };
  const save = async (value: string) => {
    if (busy) return;
    setBusy(true);
    setProblem('');
    const result = await pin.save(code, value);
    setBusy(false);
    if (result.ok) return onSaved(result.data.withdrawalsFrom === null);
    if (result.code === 'WITHDRAWAL_PIN_TOO_EASY') {
      setChosen('');
      setAgain('');
      setStep('choose');
    } else if (CODE_REFUSED.includes(result.code)) {
      setCode('');
      setStep('code');
    }
    setProblem(pinSetWords(result));
  };
  const submit = () => {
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

  const typed = (set: (digits: string) => void) => (digits: string) => {
    set(digits);
    setProblem('');
  };
  const email = pin.held ? (
    <Slip>{pin.held}</Slip>
  ) : (
    <>
      <Problem>{problem}</Problem>
      <Button
        full
        label="Email me a code"
        busy={busy}
        onPress={() => void sendCode()}
      />
    </>
  );
  const notMe = <GoButton label="This wasn’t me" href={HELP} />;

  if (view === 'intro')
    return (
      <>
        <Heading ref={heading}>Set a withdrawal PIN</Heading>
        <Quiet>
          You’ll enter this 4-digit PIN each time you withdraw. First we’ll
          email you a code to check it’s you.
        </Quiet>
        <Acts>{email}</Acts>
      </>
    );
  if (view === 'forgot')
    return (
      <>
        <Heading ref={heading}>Set a new PIN</Heading>
        <Quiet>
          {`We’ll email you a code to check it’s you. After you set a new PIN, withdrawals wait ${WAIT_HOURS} hours.`}
        </Quiet>
        <Acts>
          {email}
          <Button
            full
            kind="quiet"
            label="Keep my PIN"
            onPress={() => go(null)}
          />
        </Acts>
      </>
    );
  if (view === 'lock')
    return (
      <>
        <Heading ref={heading}>Withdrawals are locked</Heading>
        <Quiet>
          {`The wrong PIN was entered ${WITHDRAWAL_PIN_TRIES} times. Your balance is safe. Set a new PIN to withdraw again.`}
        </Quiet>
        <Acts>
          {email}
          {notMe}
        </Acts>
      </>
    );
  if (view === 'wait')
    return (
      <>
        <Heading ref={heading}>
          {`Withdrawals open ${whenAt(state?.withdrawalsFrom ?? new Date().toISOString())}`}
        </Heading>
        <Quiet>
          {`You set a new PIN, so withdrawals wait ${WAIT_HOURS} hours. This protects your money if someone else changed it.`}
        </Quiet>
        <Acts>{notMe}</Acts>
      </>
    );
  if (view === 'code')
    return (
      <>
        <Heading ref={heading}>Check your email</Heading>
        <Quiet>
          We’ve sent a code to your email. Enter it to set your PIN.
        </Quiet>
        <DigitsField
          key="code"
          ref={input}
          label="6-digit code"
          length={6}
          value={code}
          onChange={typed(setCode)}
          onSubmit={submit}
          problem={problem}
        />
        <Acts>
          <Button full label="Continue" busy={busy} onPress={submit} />
          <Button
            full
            kind="quiet"
            label="New code"
            disabled={busy}
            onPress={() => void sendCode()}
          />
        </Acts>
      </>
    );
  if (view === 'choose')
    return (
      <>
        <Heading ref={heading}>Choose your PIN</Heading>
        <Quiet>
          Pick 4 digits that are hard to guess. Don’t use your bank card PIN.
        </Quiet>
        <DigitsField
          key="choose"
          ref={input}
          label="New PIN"
          length={4}
          secret
          value={chosen}
          onChange={typed(setChosen)}
          onSubmit={submit}
          problem={problem}
        />
        <Acts>
          <Button full label="Continue" onPress={submit} />
        </Acts>
      </>
    );
  return (
    <>
      <Heading ref={heading}>Enter it again</Heading>
      <Quiet>This makes sure you typed the PIN you meant.</Quiet>
      <DigitsField
        key="again"
        ref={input}
        label="Repeat your PIN"
        length={4}
        secret
        value={again}
        onChange={typed(setAgain)}
        onSubmit={submit}
        problem={problem}
      />
      <Acts>
        <Button full label="Save PIN" busy={busy} onPress={submit} />
        <Button
          full
          kind="quiet"
          label="Choose a different PIN"
          disabled={busy}
          onPress={() => {
            setChosen('');
            go('choose');
          }}
        />
      </Acts>
    </>
  );
}
