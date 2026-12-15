'use client';
import { useEffect, useRef } from 'react';
import { GIVING_SETTLEMENT_COPY } from '@tipme/contracts/copy';
import { Button, InputField, Skeleton, Slip, Surface } from '@tipme/ui';
import { PartList } from '@/components/dashboard/withdraw-parts';
import { Money } from '@/components/money';
import { formatNaira } from '@/lib/demo-amount';
import { useWithdrawSheet } from './use-giving-settlement';

const W = GIVING_SETTLEMENT_COPY.withdraw;

/**
 * The organisation's withdraw sheet (spec §8), after a business's withdraw: the amount, its fee
 * and what reaches the bank (from the quote: the web never works a fee out), then a code emailed
 * to the asker, then done. With TipMe paying the fee (a waiver), the fee line says so and the whole
 * amount reaches the bank. One idempotency key per request, so a double tap never withdraws twice.
 * Every step, check and request is the shared hook's (useWithdrawSheet, moved out unchanged).
 */
export function WithdrawSheet({
  organisationId,
  onClose,
  onAsked,
}: {
  organisationId: string;
  onClose: () => void;
  /** A withdrawal was asked for: the page reads its totals and list again. */
  onAsked: () => void;
}) {
  const {
    id,
    quote,
    step,
    raw,
    code,
    error,
    codeError,
    note,
    busy,
    state,
    amount,
    chosen,
    lines,
    toCode,
    newCode,
    withdraw,
    typeAmount,
    everything,
    typeCode,
    back,
  } = useWithdrawSheet({ organisationId, onAsked });
  const heading = useRef<HTMLHeadingElement>(null);

  // Focus follows the sheet: to its heading when it opens and at each step, and to the code field
  // on the code step, so a keyboard or screen reader never lands on a part that has gone.
  useEffect(() => {
    if (step.kind === 'code') document.getElementById(`${id}-code`)?.focus();
    else heading.current?.focus();
  }, [step.kind, id]);

  return (
    <Surface
      material="paper"
      className="giving-withdraw"
      role="region"
      aria-labelledby={`${id}-title`}
      data-testid="giving-withdraw-sheet"
    >
      <div className="giving-withdraw__head">
        <h2 id={`${id}-title`} ref={heading} tabIndex={-1}>
          {W.title}
        </h2>
        <Button variant="quiet" onClick={onClose}>
          {W.close}
        </Button>
      </div>
      {quote === undefined ? (
        <Skeleton label={W.loading} />
      ) : step.kind === 'refused' ? (
        <>
          <Slip tone="error" title={W.refusedTitle}>
            {step.words}
          </Slip>
          <Button variant="secondary" onClick={onClose}>
            {W.close}
          </Button>
        </>
      ) : step.kind === 'done' ? (
        <>
          <Slip tone="done" title={W.doneTitle}>
            <span className="money">{W.done(step.amount, step.account)}</span>
            {step.parts && (
              <>
                <span className="withdraw__split">
                  {W.doneParts(String(step.parts.length))}
                </span>
                <PartList parts={step.parts} />
              </>
            )}
          </Slip>
          <Button variant="secondary" onClick={onClose}>
            {W.doneClose}
          </Button>
        </>
      ) : step.kind === 'code' ? (
        <form className="withdraw__form" onSubmit={withdraw} noValidate>
          <Slip title={W.codeTitle}>
            <span className="money">
              {W.codeSent(formatNaira(amount ?? 0))}
            </span>
          </Slip>
          <InputField
            id={`${id}-code`}
            label={W.codeLabel}
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            value={code}
            onChange={(event) => typeCode(event.target.value)}
            error={codeError || undefined}
          />
          {lines && (
            <p className="tm-hint money" data-testid="giving-withdraw-fee">
              {lines.fee} · {lines.reaches}
            </p>
          )}
          <Button
            type="submit"
            variant="continue"
            disabled={busy}
            aria-busy={busy}
          >
            {busy ? (
              W.withdrawing
            ) : (
              <span className="money">
                {W.confirm(formatNaira(amount ?? 0))}
              </span>
            )}
          </Button>
          <div className="giving-withdraw__keys">
            <Button variant="quiet" disabled={busy} onClick={newCode}>
              {W.sendNewCode}
            </Button>
            <Button variant="quiet" disabled={busy} onClick={back}>
              {W.back}
            </Button>
          </div>
          {note && (
            <p className="tm-hint" role="status">
              {note}
            </p>
          )}
          <p className="tm-hint">{W.cannotCancel}</p>
        </form>
      ) : (
        <>
          <Slip
            tone={state.canWithdraw ? 'neutral' : 'waiting'}
            title={state.notice.title}
          >
            <span className="money">{state.notice.body}</span>
          </Slip>
          {quote?.inReview && <Slip title={W.inReview} />}
          <form className="withdraw__form" onSubmit={toCode} noValidate>
            <InputField
              id={`${id}-amount`}
              className="money"
              label={W.amountLabel}
              inputMode="decimal"
              autoComplete="off"
              value={raw}
              disabled={!state.canWithdraw}
              onChange={(event) => typeAmount(event.target.value)}
              error={error || undefined}
            />
            {state.canWithdraw && (
              <Button
                variant="secondary"
                aria-pressed={chosen === state.withdrawableMinor}
                onClick={everything}
              >
                {W.everything}
              </Button>
            )}
            {lines && (
              <div
                className="giving-withdraw__fee"
                data-testid="giving-withdraw-fee"
              >
                <p className="money">{lines.fee}</p>
                <p className="money">
                  <strong>{lines.reaches}</strong>
                </p>
              </div>
            )}
            <Button
              type="submit"
              variant="continue"
              disabled={busy || !state.canWithdraw}
              aria-busy={busy}
            >
              {busy ? (
                W.sending
              ) : amount ? (
                <span>
                  {W.continue} · <Money minor={amount} />
                </span>
              ) : (
                W.continue
              )}
            </Button>
            <p className="tm-hint">{W.limits}</p>
            <p className="tm-hint">{W.cannotCancel}</p>
          </form>
        </>
      )}
    </Surface>
  );
}
