'use client';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { withdrawalMinimumMinor } from '@tipme/domain';
import type { WithdrawModel } from '@/app/dashboard/withdraw/use-withdraw';
import { useAmountsHidden } from '@/components/dashboard-poster/hidden-amount';
import { formatNaira } from '@/lib/demo-amount';
import { amountHint, quickAmounts } from '@/lib/poster-withdraw';
import { arrivesLine, groupDigits } from '@/lib/redesign-withdraw';
import { bankLabel } from '@/lib/withdrawal-bank';
import { Money, Pair } from './parts';

/**
 * How much, and what that means: where it goes, the fee, what arrives and what is left. It opens on
 * everything that can go now; with amounts hidden it opens empty, so nothing gives the balance away.
 */
export function AmountForm({
  model,
  online,
  holder,
  sending,
  onContinue,
}: {
  model: WithdrawModel;
  online: boolean;
  holder: string | null;
  /** The last step is open: the amount must not move under it. */
  sending: boolean;
  onContinue: () => void;
}) {
  const hidden = useAmountsHidden();
  const [empty, setEmpty] = useState(false);
  // Chosen with a button while amounts are hidden: shown as dots, not digits.
  const [masked, setMasked] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  // The amount this form filled in by itself, until the person changes it.
  const filled = useRef<bigint | null>(null);
  const touched = useRef(false);
  const { derived, raw, choose, done } = model;
  const withdrawable = derived?.withdrawable ?? null;
  const chosen = derived?.chosen ?? null;
  // Sent: the form starts again on what is left.
  const lastDone = useRef(done);
  useEffect(() => {
    if (lastDone.current !== done) touched.current = false;
    lastDone.current = done;
    if (touched.current || sending || hidden || withdrawable === null) return;
    if (raw !== '' && chosen !== filled.current) return;
    if (chosen === withdrawable) return;
    filled.current = withdrawable;
    choose(withdrawable);
  }, [withdrawable, chosen, raw, sending, hidden, done, choose]);
  if (!derived) return null;
  const { ready, available, figures, tooSmall, firstNote, state } = derived;
  const total = BigInt(model.money?.totalMinor ?? available);
  const problem = empty
    ? 'Enter an amount to withdraw.'
    : (() => {
        const hint = amountHint({
          chosen,
          withdrawable: derived.withdrawable,
          available,
          tooSmallShown: model.checked && tooSmall,
          error: model.error,
        });
        // With amounts hidden, the refusal says so without the figure.
        if (!hint.bad) return '';
        return hidden && chosen !== null && chosen > derived.withdrawable
          ? 'That’s more than you can withdraw now.'
          : hint.text;
      })();
  const off = !online || !state.canWithdraw || model.busy;
  const fee = figures ?? ready;
  const pick = (minor: bigint) => {
    touched.current = true;
    setEmpty(false);
    setMasked(hidden);
    choose(minor);
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (off) return;
    if (chosen === null || chosen <= BigInt(0)) {
      setEmpty(true);
      input.current?.focus();
      return;
    }
    if (figures === null) {
      model.check();
      input.current?.focus();
      return;
    }
    touched.current = true;
    onContinue();
  };
  const problemId = `${model.id}-problem`;
  return (
    <form onSubmit={submit} noValidate>
      <label className="dr-amount">
        <span className="money" aria-hidden="true">
          ₦
        </span>
        <input
          ref={input}
          id={`${model.id}-amount`}
          inputMode="decimal"
          autoComplete="off"
          aria-label="Amount to withdraw, in naira"
          aria-describedby={problemId}
          aria-invalid={problem !== '' || undefined}
          placeholder="0"
          disabled={off}
          data-masked={(masked && hidden) || undefined}
          value={raw.replace(/^₦\s*/, '')}
          onChange={(event) => {
            const { value, selectionEnd } = event.target;
            touched.current = true;
            setEmpty(false);
            setMasked(false);
            // Commas go in only while typing at the end, so the caret never jumps.
            model.type(
              selectionEnd === value.length ? groupDigits(value) : value,
            );
          }}
          onBlur={model.check}
        />
      </label>
      <p id={problemId} className="dr-problem" role="status">
        {problem}
      </p>
      <div className="dr-quick" role="group" aria-label="Quick amounts">
        {quickAmounts(derived.withdrawable, withdrawalMinimumMinor()).map(
          (quick) => (
            <button
              key={quick.label}
              type="button"
              disabled={off}
              aria-pressed={chosen === quick.minor}
              onClick={() => pick(quick.minor)}
            >
              {quick.label}
            </button>
          ),
        )}
      </div>
      <dl className="dr-pairs">
        {ready && <Pair label="To">{bankLabel(ready.destination)}</Pair>}
        {holder && <Pair label="Name on account">{holder}</Pair>}
        {fee && (
          <Pair label="Transfer fee">
            {fee.feePaidBy === 'tipme' ? (
              'Free'
            ) : (
              <span className="money">{formatNaira(fee.feeMinor)}</span>
            )}
          </Pair>
        )}
        <Pair label="You’ll receive">
          <Money minor={figures?.receiveMinor ?? BigInt(0)} />
        </Pair>
        <Pair label="Left in your balance">
          <Money minor={figures && chosen !== null ? total - chosen : total} />
        </Pair>
        <Pair label="Arrives">{arrivesLine(firstNote !== null)}</Pair>
      </dl>
      <button
        type="submit"
        className="dr-btn dr-btn--black dr-btn--full"
        disabled={off}
      >
        {online ? 'Continue' : 'Withdraw when you’re back online'}
      </button>
    </form>
  );
}
