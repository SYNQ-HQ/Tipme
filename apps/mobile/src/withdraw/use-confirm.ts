import { useRef, useState } from 'react';
import { wrongPinWords } from '@/lib/redesign-withdraw';
import { buzz } from '~/ui/press';
import type { Sent } from './confirm';
import type { AmountModel } from './model';

/**
 * Sending a withdrawal, without its drawing. One press, or the PIN's last digit, sends one request;
 * useWithdraw() keeps its key, so a second try after an answer that never came can't withdraw twice.
 */
export function useConfirm({
  model,
  needsPin,
  online,
  onClose,
  onSent,
  onPinRefused,
  onRefused,
  onTaken,
}: {
  model: Pick<AmountModel, 'send'>;
  needsPin: boolean;
  online: boolean;
  onClose: () => void;
  onSent: (result: Sent) => void;
  /** Not a wrong try: no PIN set, locked or waiting. The page shows that step instead. */
  onPinRefused: () => void;
  /** What was typed can't go on: the field takes the keyboard again. */
  onRefused?: () => void;
  /** The server took this PIN: the money has gone. */
  onTaken?: (pin: string) => void;
}) {
  const [pin, setPin] = useState('');
  const [problem, setProblem] = useState('');
  const sending = useRef(false);
  /**
   * `typed`: the four digits, when they are sent as the last one is typed. `onWrong`: they weren't typed, so
   * something else is said when they are wrong.
   */
  const submit = async (typed = pin, onWrong?: () => void) => {
    if (sending.current || !online) return;
    if (needsPin && typed.length !== 4) {
      setProblem('Enter all 4 digits.');
      return onRefused?.();
    }
    sending.current = true;
    setProblem('');
    const result = await model.send(needsPin ? typed : undefined);
    sending.current = false;
    if (needsPin && (result.kind === 'sent' || result.kind === 'gone'))
      onTaken?.(typed);
    switch (result.kind) {
      case 'sent':
        buzz.done();
        return onSent(result);
      case 'pin':
        setPin('');
        if (result.code !== 'WITHDRAWAL_PIN_WRONG') return onPinRefused();
        if (onWrong) return onWrong();
        setProblem(wrongPinWords(result.triesLeft));
        return onRefused?.();
      case 'refused':
        // With words, they show here (model.error); without, the page below says why.
        if (result.message) return;
        return onClose();
      default:
        return onClose();
    }
  };
  return {
    pin,
    problem,
    setPin: (digits: string) => {
      setPin(digits);
      setProblem('');
    },
    /** Its digits go, and what is wrong stays. */
    empty: () => setPin(''),
    submit,
  };
}
