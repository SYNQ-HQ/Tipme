'use client';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { WITHDRAW_SPLIT_COPY } from '@tipme/contracts/copy';
import type {
  SendResult,
  WithdrawModel,
} from '@/app/dashboard/withdraw/use-withdraw';
import { PosterSheet } from '@/components/dashboard-poster/poster-sheet';
import { arrivesLine, wrongPinWords } from '@/lib/redesign-withdraw';
import { FEE_DIFFERENCE_NOTE } from '@/lib/withdraw-state';
import { bankLabel } from '@/lib/withdrawal-bank';
import { Money, Pair } from './parts';
import { DigitsField } from './withdraw-pin';

/**
 * The last step before money moves: where it goes, what arrives, and the withdrawal PIN when one is
 * needed. One press sends one request; useWithdraw() keeps its key, so a second try after an answer
 * that never came can't withdraw twice.
 */
export function ConfirmWithdrawal({
  model,
  needsPin,
  online,
  onClose,
  onSent,
  onPinRefused,
  onForgot,
}: {
  model: WithdrawModel;
  needsPin: boolean;
  online: boolean;
  onClose: () => void;
  onSent: (result: Extract<SendResult, { kind: 'sent' }>) => void;
  /** Not a wrong try: no PIN set, locked or waiting. The page shows that step instead. */
  onPinRefused: () => void;
  onForgot: () => void;
}) {
  const titleId = useId();
  const [pin, setPin] = useState('');
  const [problem, setProblem] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const sending = useRef(false);
  useEffect(() => {
    input.current?.focus();
  }, []);
  const { derived, busy, error } = model;
  if (!derived?.figures || derived.chosen === null) return null;
  const { figures, ready, chosen, firstNote, state } = derived;
  const parts = state.partsFor(chosen);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (sending.current || !online) return;
    if (needsPin && pin.length !== 4) {
      setProblem('Enter all 4 digits.');
      input.current?.focus();
      return;
    }
    sending.current = true;
    setProblem('');
    const result = await model.send(needsPin ? pin : undefined);
    sending.current = false;
    switch (result.kind) {
      case 'sent':
        return onSent(result);
      case 'pin':
        setPin('');
        if (result.code !== 'WITHDRAWAL_PIN_WRONG') return onPinRefused();
        setProblem(wrongPinWords(result.triesLeft));
        return input.current?.focus();
      case 'refused':
        // With words, they show here (model.error); without, the page below says why.
        if (result.message) return;
        return onClose();
      default:
        return onClose();
    }
  };

  return (
    <PosterSheet
      open
      onClose={onClose}
      title={needsPin ? 'Enter your PIN' : 'Check and confirm'}
      labelledBy={titleId}
      busy={busy}
      testId="withdraw-confirm"
    >
      <dl className="dr-pairs">
        {ready && <Pair label="To">{bankLabel(ready.destination)}</Pair>}
        <Pair label="You’ll receive">
          <Money minor={figures.receiveMinor} />
        </Pair>
        {!needsPin && (
          <Pair label="Arrives">{arrivesLine(firstNote !== null)}</Pair>
        )}
      </dl>
      <form onSubmit={(event) => void submit(event)} noValidate>
        {needsPin && (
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
        )}
        {error && (
          <p className="dr-problem" role="alert">
            {error}
          </p>
        )}
        <button
          type="submit"
          className="dr-btn dr-btn--black dr-btn--full"
          aria-busy={busy}
          disabled={!online}
        >
          {!online ? (
            'Withdraw when you’re back online'
          ) : busy ? (
            'Sending…'
          ) : (
            <span>
              Withdraw <Money minor={chosen} />
            </span>
          )}
        </button>
        <p className="dr-fine">Once sent, a withdrawal can’t be cancelled.</p>
        {parts > 1 && (
          <p className="dr-fine">{WITHDRAW_SPLIT_COPY.mayArrive(parts)}</p>
        )}
        {figures.feePaidBy === 'user' && (
          <p className="dr-fine">{FEE_DIFFERENCE_NOTE}</p>
        )}
      </form>
      <div className={needsPin ? 'dr-pairbtns' : undefined}>
        <button
          type="button"
          className="dr-btn dr-btn--quiet dr-btn--full"
          disabled={busy}
          onClick={onClose}
        >
          Change amount
        </button>
        {needsPin && (
          <button
            type="button"
            className="dr-btn dr-btn--quiet dr-btn--full"
            disabled={busy}
            onClick={onForgot}
          >
            Forgot PIN
          </button>
        )}
      </div>
    </PosterSheet>
  );
}
