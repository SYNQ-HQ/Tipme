import { useState } from 'react';
import {
  isEasyWithdrawalPin,
  WITHDRAWAL_PIN_RESET_WAIT_MS,
} from '@tipme/contracts';
import type { WithdrawalPin } from '@/components/dashboard-redesign/use-withdrawal-pin';
import { pinSetWords } from '@/lib/redesign-withdraw';

export const WAIT_HOURS = WITHDRAWAL_PIN_RESET_WAIT_MS / 3_600_000;
/** The code itself was refused: the PIN they chose is kept, and the right code saves it. */
const CODE_REFUSED = ['CODE_INVALID', 'CODE_EXPIRED', 'SIGN_IN_LOCKED'];

/**
 * Setting the withdrawal PIN, without its drawing: the emailed code, the PIN, the PIN again, and what each
 * refusal says. Both phones draw the same steps (pin-panel.tsx, pin-pages.ios.tsx).
 */
export function usePinSteps({
  pin,
  onSaved,
  onNewCode,
  onRefused,
}: {
  pin: WithdrawalPin;
  /** Saved; `true` when withdrawals are open now. */
  onSaved: (open: boolean, pin: string) => void;
  /** Another code is on its way. */
  onNewCode: () => void;
  /** What was typed can't go on: the field takes the keyboard again. */
  onRefused?: () => void;
}) {
  const { step, setStep } = pin;
  const [code, setCode] = useState('');
  const [chosen, setChosen] = useState('');
  const [again, setAgain] = useState('');
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);

  const refuse = (words: string) => {
    setProblem(words);
    onRefused?.();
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
    if (step === 'code') onNewCode();
    else setStep('code');
  };
  const save = async (emailCode: string, value: string) => {
    if (busy) return;
    setBusy(true);
    setProblem('');
    const result = await pin.save(emailCode, value);
    setBusy(false);
    if (result.ok) return onSaved(result.data.withdrawalsFrom === null, value);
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
  // Each takes what was typed when it is sent on as the last digit is typed.
  const codeGiven = (typed = code) => {
    if (busy) return;
    if (typed.length !== 6)
      return refuse('Enter the 6-digit code from your email.');
    if (chosen && again === chosen) return void save(typed, chosen);
    return go('choose');
  };
  /** False when it can't be used, and why is said. */
  const pinChosen = (typed = chosen): boolean => {
    const no =
      typed.length !== 4
        ? 'Enter all 4 digits.'
        : isEasyWithdrawalPin(typed)
          ? 'That PIN is too easy to guess. Try another.'
          : null;
    if (no) refuse(no);
    else {
      setAgain('');
      go('again');
    }
    return no === null;
  };
  const pinRepeated = (typed = again) => {
    if (busy) return;
    if (typed.length !== 4) return refuse('Enter all 4 digits.');
    if (typed !== chosen) {
      setAgain('');
      return refuse('The two PINs don’t match. Try again.');
    }
    void save(code, typed);
  };
  const typed = (set: (digits: string) => void) => (digits: string) => {
    set(digits);
    setProblem('');
  };
  return {
    code,
    chosen,
    again,
    problem,
    busy,
    setCode: typed(setCode),
    setChosen: typed(setChosen),
    setAgain: typed(setAgain),
    /** The PIN chosen can't be used: its digits go, and why stays. */
    clearChosen: () => setChosen(''),
    go,
    sendCode,
    codeGiven,
    pinChosen,
    pinRepeated,
    /** Back to choosing, with nothing of the last one. */
    chooseAgain: () => {
      setChosen('');
      go('choose');
    },
  };
}
