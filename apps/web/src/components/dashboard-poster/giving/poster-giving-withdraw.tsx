'use client';
import { useEffect, useRef, type CSSProperties } from 'react';
import { GIVING_SETTLEMENT_COPY } from '@tipme/contracts/copy';
import { Skeleton } from '@tipme/ui';
import { useWithdrawSheet } from '@/app/dashboard/giving/settlement/use-giving-settlement';
import { Money } from '@/components/money';
import { formatNaira } from '@/lib/demo-amount';
import { partDot } from '@/lib/poster-giving-settlement';
import { amountWidthEm } from '@/lib/poster-withdraw';
import { NavIcon } from '../nav-icons';
import { Amount, Hideable } from '../hidden-amount';

// The withdraw sheet's body on the poster Settlement (the Giving board's G6, w-* states): L1 on the
// theme's colours, inside the shared PosterSheet (board Q8). Every step, check, refusal and request
// is today's (useWithdrawSheet, moved out of withdraw-sheet.tsx unchanged); only how it is drawn is
// the board's. No money act plays: nothing here confirms that the money arrived.

const W = GIVING_SETTLEMENT_COPY.withdraw;
const ON_ITS_WAY = GIVING_SETTLEMENT_COPY.withdrawals.status.on_the_way;
const PAID = GIVING_SETTLEMENT_COPY.withdrawals.status.paid;

/** The board's warning mark (GI.warn), beside an error line. */
function WarnIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M12 9v4M12 17h.01M10.3 3.9L2.4 18a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" />
    </svg>
  );
}

type Tone = '' | 'waiting' | 'error' | 'done';
const ICON = {
  '': 'info',
  waiting: 'clock',
  error: 'info',
  done: 'check',
} as const;

/** A slip (board .gslip) on the sheet: a mark by tone, a title, today's words. */
function Slip({
  tone,
  title,
  children,
  live = false,
  id,
}: {
  tone: Tone;
  /** For the closing button's description, so its outcome is read with it. */
  id?: string;
  title?: string;
  children?: React.ReactNode;
  /** Said when it appears (a step's outcome). */
  live?: boolean;
}) {
  return (
    <div
      id={id}
      className={`dpgs-slip${tone ? ` dpgs-slip-${tone}` : ''}`}
      role={live ? 'status' : undefined}
    >
      <span className="dpgs-slip-ic" aria-hidden="true">
        {tone === 'error' ? <WarnIcon /> : <NavIcon name={ICON[tone]} />}
      </span>
      <p className="dpgs-slip-t">
        {title && <b>{title}</b>}
        {children && <span>{children}</span>}
      </p>
    </div>
  );
}

/**
 * What can be withdrawn now, or why not: the organisation's own money, so its amount hides with
 * Hide balance on (G2 round 2, re-review I-C).
 */
export function WithdrawableNotice({
  canWithdraw,
  title,
  body,
}: {
  canWithdraw: boolean;
  title: string;
  body: string;
}) {
  return (
    <Slip tone={canWithdraw ? '' : 'waiting'} title={title}>
      <span className="money">
        <Hideable>{body}</Hideable>
      </span>
    </Slip>
  );
}

export function PosterGivingWithdraw({
  organisationId,
  onClose,
  onAsked,
  onBusy,
}: {
  organisationId: string;
  /** A request is in flight: the page holds the sheet open (Escape, backdrop, Close) till it ends. */
  onBusy?: (busy: boolean) => void;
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

  useEffect(() => {
    onBusy?.(busy);
  }, [busy, onBusy]);
  useEffect(() => () => onBusy?.(false), [onBusy]);

  // Focus follows the steps (as today's sheet's does), so a keyboard or screen reader never lands
  // on a part that has gone: the code field on the code step, the amount field back on the first,
  // and the closing button once it ends. The sheet's own opening focus is the dialog's.
  const amountField = useRef<HTMLInputElement>(null);
  const codeField = useRef<HTMLInputElement>(null);
  const finish = useRef<HTMLButtonElement>(null);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (step.kind === 'code') codeField.current?.focus();
    else if (step.kind === 'amount') amountField.current?.focus();
    else finish.current?.focus();
  }, [step.kind]);

  if (quote === undefined) return <Skeleton label={W.loading} />;

  if (step.kind === 'refused')
    return (
      <>
        <Slip tone="error" title={W.refusedTitle} live id={`${id}-outcome`}>
          {step.words}
        </Slip>
        <button
          ref={finish}
          aria-describedby={`${id}-outcome`}
          type="button"
          className="dp-pill dpgs-ghost"
          onClick={onClose}
        >
          {W.close}
        </button>
      </>
    );

  if (step.kind === 'done') {
    // The paper's tag agrees with the parts below it: Paid only when every part already is.
    const allPaid =
      !!step.parts?.length && step.parts.every((part) => part.tone === 'green');
    return (
      <>
        <Slip tone="done" title={W.doneTitle} live id={`${id}-outcome`}>
          <span className="money">{W.done(step.amount, step.account)}</span>
        </Slip>
        <div
          className="dp-paper dpgs-paper dpgs-donepaper"
          style={{ '--r': '2deg' } as CSSProperties}
          aria-hidden="true"
        >
          <small>{step.account}</small>
          <b className="dpgs-a">{step.amount}</b>
          {allPaid ? (
            <span className="dpgs-tag dpgs-tag-ok">{PAID}</span>
          ) : (
            <span className="dpgs-tag dpgs-tag-warn">
              <i />
              {ON_ITS_WAY}
            </span>
          )}
        </div>
        {step.parts && (
          <>
            <p className="dpgs-p">{W.doneParts(String(step.parts.length))}</p>
            <ul className="dpgs-gparts" aria-label="Payments">
              {step.parts.map((part, index) => (
                <li key={index}>
                  <i
                    className={`dpgs-dot-${partDot(part.tone)}`}
                    aria-hidden="true"
                  />
                  <Amount minor={part.amountMinor} /> {part.words}
                </li>
              ))}
            </ul>
          </>
        )}
        <button
          ref={finish}
          aria-describedby={`${id}-outcome`}
          type="button"
          className="dp-pill dpgs-ghost"
          onClick={onClose}
        >
          {W.doneClose}
        </button>
      </>
    );
  }

  if (step.kind === 'code')
    return (
      <form className="dpgs-form" onSubmit={withdraw} noValidate>
        <Slip tone="" title={W.codeTitle}>
          <span className="money">{W.codeSent(formatNaira(amount ?? 0))}</span>
        </Slip>
        <div className="dpgs-field">
          <label htmlFor={`${id}-code`}>{W.codeLabel}</label>
          <input
            ref={codeField}
            id={`${id}-code`}
            className="dpgs-inp"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            value={code}
            aria-invalid={codeError ? true : undefined}
            aria-describedby={codeError ? `${id}-code-err` : undefined}
            onChange={(event) => typeCode(event.target.value)}
          />
          {codeError && (
            <p id={`${id}-code-err`} className="dpgs-err" role="alert">
              <WarnIcon />
              {codeError}
            </p>
          )}
        </div>
        {lines && (
          <p className="dpgs-hint money" data-testid="giving-withdraw-fee">
            {lines.fee} · {lines.reaches}
          </p>
        )}
        <button
          type="submit"
          className="dp-pill dpgs-block"
          disabled={busy}
          aria-busy={busy}
        >
          {busy ? W.withdrawing : W.confirm(formatNaira(amount ?? 0))}
        </button>
        <div className="dpgs-btns">
          <button
            type="button"
            className="dp-pill dpgs-ghost dpgs-sm"
            disabled={busy}
            onClick={() => void newCode()}
          >
            {W.sendNewCode}
          </button>
          <button
            type="button"
            className="dp-pill dpgs-ghost dpgs-sm"
            disabled={busy}
            onClick={back}
          >
            {W.back}
          </button>
        </div>
        <p className="dpgs-hint" role="status">
          {note}
        </p>
        <p className="dpgs-hint">{W.cannotCancel}</p>
      </form>
    );

  const shown = raw.replace(/^₦\s*/, '');
  return (
    <>
      <WithdrawableNotice
        canWithdraw={state.canWithdraw}
        title={state.notice.title}
        body={state.notice.body}
      />
      {quote?.inReview && <Slip tone="waiting">{W.inReview}</Slip>}
      <form className="dpgs-form" onSubmit={toCode} noValidate>
        <div className="dpgs-field">
          <label htmlFor={`${id}-amount`}>{W.amountLabel}</label>
          {/* The giant amount (board .gwamt): typed into, with a caret and an underline to say so. */}
          <div
            className={`dpgs-amt${state.canWithdraw ? '' : ' dpgs-lock'}${error ? ' dpgs-amt-bad' : ''}`}
          >
            <span aria-hidden="true">₦</span>
            <input
              ref={amountField}
              id={`${id}-amount`}
              className="money"
              inputMode="decimal"
              autoComplete="off"
              placeholder="0"
              value={shown}
              disabled={!state.canWithdraw}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? `${id}-amount-err` : undefined}
              style={{ width: `${amountWidthEm(shown || '0')}em` }}
              onChange={(event) => typeAmount(event.target.value)}
            />
          </div>
          {error && (
            <p id={`${id}-amount-err`} className="dpgs-err" role="alert">
              <WarnIcon />
              {error}
            </p>
          )}
        </div>
        {state.canWithdraw && (
          <div className="dpgs-btns">
            <button
              type="button"
              className="dp-pill dpgs-ghost dpgs-sm"
              aria-pressed={chosen === state.withdrawableMinor}
              onClick={everything}
            >
              {W.everything}
            </button>
          </div>
        )}
        {state.canWithdraw && (
          // Kept on the page, so the fee and what reaches the bank are said as they change.
          <div aria-live="polite">
            {lines && (
              <div className="dpgs-fee" data-testid="giving-withdraw-fee">
                <span className="money">{lines.fee}</span>
                <b className="money">{lines.reaches}</b>
              </div>
            )}
          </div>
        )}
        <button
          type="submit"
          className="dp-pill dpgs-block"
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
        </button>
        <p className="dpgs-hint">{W.limits}</p>
        <p className="dpgs-hint">{W.cannotCancel}</p>
      </form>
    </>
  );
}
