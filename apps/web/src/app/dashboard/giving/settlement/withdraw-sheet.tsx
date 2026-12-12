'use client';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import type { WithdrawalQuoteResponse } from '@tipme/contracts';
import { GIVING_SETTLEMENT_COPY } from '@tipme/contracts/copy';
import { Button, InputField, Skeleton, Slip, Surface } from '@tipme/ui';
import { PartList } from '@/components/dashboard/withdraw-parts';
import { Money } from '@/components/money';
import { businessCanSend } from '@/lib/business/money-state';
import { formatNaira } from '@/lib/demo-amount';
import {
  loadOrganisationQuote,
  requestOrganisationWithdrawal,
  sendWithdrawalCode,
} from '@/lib/giving/giving-settlement-api';
import {
  refusalStep,
  withdrawFeeLines,
  withdrawRefusalWords,
  withdrawSheetState,
} from '@/lib/giving/giving-settlement-view';
import { parseNaira } from '@/lib/money';
import {
  partsView,
  requestParts,
  withdrawSummary,
  type PartView,
} from '@/lib/withdraw-state';

const W = GIVING_SETTLEMENT_COPY.withdraw;

type Step =
  | { kind: 'amount' }
  | { kind: 'code' }
  | { kind: 'done'; amount: string; account: string; parts: PartView[] | null }
  /** This person may not withdraw (any more): the sheet ends here, with no form. */
  | { kind: 'refused'; words: string };

/**
 * The organisation's withdraw sheet (spec §8), after a business's withdraw: the amount, its fee
 * and what reaches the bank (from the quote: the web never works a fee out), then a code emailed
 * to the asker, then done. With TipMe paying the fee (a waiver), the fee line says so and the whole
 * amount reaches the bank. One idempotency key per request, so a double tap never withdraws twice.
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
  const id = useId();
  const [quote, setQuote] = useState<
    WithdrawalQuoteResponse | null | undefined
  >(undefined);
  const [step, setStep] = useState<Step>({ kind: 'amount' });
  const [raw, setRaw] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [codeError, setCodeError] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const key = useRef<string | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);

  // Focus follows the sheet: to its heading when it opens and at each step, and to the code field
  // on the code step, so a keyboard or screen reader never lands on a part that has gone.
  useEffect(() => {
    if (step.kind === 'code') document.getElementById(`${id}-code`)?.focus();
    else heading.current?.focus();
  }, [step.kind, id]);

  const load = useCallback(async () => {
    const result = await loadOrganisationQuote(organisationId);
    setQuote(result.ok ? result.data : null);
  }, [organisationId]);
  useEffect(() => {
    void (async () => {
      await load();
    })();
  }, [load]);

  const state = withdrawSheetState(quote ?? null);
  const amount = parseNaira(raw.replace(/^₦\s*/, '').trim());
  const chosen = amount === null ? null : BigInt(amount);
  const lines =
    chosen !== null && chosen > BigInt(0)
      ? withdrawFeeLines(quote ?? null, chosen)
      : null;
  const userFee =
    quote?.state === 'ready' && quote.feePaidBy === 'user'
      ? BigInt(quote.feeMinor)
      : BigInt(0);
  const account =
    quote?.state === 'ready'
      ? `${quote.destination.bankName} ••${quote.destination.last4}`
      : '';

  /** The amount's own problem, before anything is sent. */
  const amountProblem = (): string => {
    if (chosen === null || chosen <= BigInt(0)) return W.amountMissing;
    if (chosen > state.withdrawableMinor)
      return W.refusals.INSUFFICIENT_BALANCE;
    if (!businessCanSend(chosen, state.withdrawableMinor, userFee))
      return chosen <= userFee
        ? W.refusals.WITHDRAWAL_BELOW_FEE
        : W.refusals.WITHDRAWAL_TOO_SMALL;
    if (!lines) return W.refusals.WITHDRAWAL_BELOW_FEE;
    return '';
  };

  const askCode = async (): Promise<boolean> => {
    const result = await sendWithdrawalCode(organisationId);
    if (result.ok) return true;
    const words = withdrawRefusalWords(result.code, result.message);
    if (refusalStep(result.code) === 'refused')
      setStep({ kind: 'refused', words });
    else setError(words);
    return false;
  };

  const toCode = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const problem = amountProblem();
    if (problem) {
      setError(problem);
      return;
    }
    setBusy(true);
    setError('');
    const sent = await askCode();
    setBusy(false);
    if (!sent) return;
    setCode('');
    setCodeError('');
    setNote('');
    setStep({ kind: 'code' });
  };

  const newCode = async () => {
    if (busy) return;
    setBusy(true);
    setCodeError('');
    const result = await sendWithdrawalCode(organisationId);
    setBusy(false);
    if (result.ok) setNote(W.newCode);
    else {
      const words = withdrawRefusalWords(result.code, result.message);
      if (refusalStep(result.code) === 'refused')
        setStep({ kind: 'refused', words });
      else setCodeError(words);
    }
  };

  const withdraw = async (event: FormEvent) => {
    event.preventDefault();
    if (busy || amount === null || !lines) return;
    if (!/^\d{6}$/.test(code)) {
      setCodeError(W.codeShort);
      return;
    }
    setBusy(true);
    setCodeError('');
    setNote('');
    key.current ??= crypto.randomUUID();
    const result = await requestOrganisationWithdrawal(
      organisationId,
      {
        amountMinor: String(amount),
        feePaidBy: lines.feePaidBy,
        emailCode: code,
      },
      key.current,
    );
    setBusy(false);
    if (result.ok) {
      key.current = null;
      const summary = withdrawSummary(quote ?? null, BigInt(amount));
      setStep({
        kind: 'done',
        amount: formatNaira(summary?.receiveMinor ?? amount),
        account,
        parts: partsView(requestParts(result.data.parts ?? []))?.parts ?? null,
      });
      setRaw('');
      setCode('');
      onAsked();
      return;
    }
    const words = withdrawRefusalWords(result.code, result.message);
    switch (refusalStep(result.code)) {
      case 'code':
        // A wrong or locked code: the request was never made.
        setCodeError(words);
        return;
      case 'refused':
        key.current = null;
        setStep({ kind: 'refused', words });
        return;
      case 'amount':
        // Refused before anything was recorded: a new request needs a new key and a new code.
        key.current = null;
        setStep({ kind: 'amount' });
        setError(words);
        await load();
        return;
      case 'unsure':
        // It may have followed a request that arrived: the key stays, so asking again with the same
        // amount can't withdraw twice, and the list is read again so "check your withdrawals" is true.
        setCodeError(words);
        onAsked();
        return;
    }
  };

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
            onChange={(event) => {
              setCode(event.target.value.replace(/\D/g, ''));
              setCodeError('');
            }}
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
            <Button
              variant="quiet"
              disabled={busy}
              onClick={() => {
                key.current = null;
                setStep({ kind: 'amount' });
              }}
            >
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
              onChange={(event) => {
                setRaw(event.target.value);
                setError('');
                key.current = null;
              }}
              error={error || undefined}
            />
            {state.canWithdraw && (
              <Button
                variant="secondary"
                aria-pressed={chosen === state.withdrawableMinor}
                onClick={() => {
                  setRaw(formatNaira(state.withdrawableMinor));
                  setError('');
                  key.current = null;
                }}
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
