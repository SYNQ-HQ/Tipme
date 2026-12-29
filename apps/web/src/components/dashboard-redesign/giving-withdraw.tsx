'use client';
import {
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react';
import { GIVING_SETTLEMENT_COPY } from '@tipme/contracts/copy';
import { useWithdrawSheet } from '@/app/dashboard/giving/settlement/use-giving-settlement';
import { useAmountsHidden } from '@/components/dashboard-poster/hidden-amount';
import { formatNaira } from '@/lib/demo-amount';
import {
  amountProblem,
  cantWithdraw,
  whyLess,
} from '@/lib/redesign-giving-money';
import { groupDigits } from '@/lib/redesign-withdraw';
import { withdrawSummary } from '@/lib/withdraw-state';
import { bankLabel } from '@/lib/withdrawal-bank';
import type { Asking } from './giving-money';
import { Bone, Money, Pair, Sentence } from './parts';
import { Main, Quiet, SetSheet } from './settings-parts';
import { DigitsField } from './withdraw-pin';

const REFUSALS = GIVING_SETTLEMENT_COPY.withdraw.refusals;
/** What the shared words say when no answer came; about a code, that would be untrue. */
const codeWords = (words: string) =>
  words === REFUSALS.fallback
    ? 'We couldn’t send your code. Check your connection and try again.'
    : words;

/**
 * Withdrawing: how much, the emailed code, on its way. Every step, check, limit and request is
 * today's hook, with its one key for one request.
 */
export function GivingWithdraw({
  organisationId,
  online,
  askingRef,
  onClose,
  onAsked,
  onSee,
}: {
  organisationId: string;
  online: boolean;
  /** A request with no answer yet: it outlives this sheet. */
  askingRef: RefObject<Asking>;
  onClose: () => void;
  /** To the withdrawals, read again. */
  onSee: () => void;
  /** Asked for, or it may have been: the page reads its money again. */
  onAsked: () => void;
}) {
  const id = useId();
  const hidden = useAmountsHidden();
  const {
    quote,
    step,
    raw,
    code,
    error,
    codeError,
    note,
    busy,
    unsure,
    state,
    amount,
    chosen,
    toCode,
    newCode,
    withdraw,
    typeAmount,
    everything,
    typeCode,
    back,
  } = useWithdrawSheet({ organisationId, onAsked, askingRef });
  // Filled in here, not typed: dots, not digits, while amounts are hidden.
  const [masked, setMasked] = useState(true);
  const all = () => {
    setMasked(true);
    everything();
  };
  // All of it, until they type another amount; never while amounts are hidden.
  const started = useRef(false);
  const start = (node: HTMLFormElement | null) => {
    if (!node || started.current) return;
    started.current = true;
    if (!hidden) everything();
  };

  let title: string;
  let body: ReactNode;
  // Which of its faces it shows: a new one takes the focus, as the last one's button is gone.
  let face: string = step.kind;
  const words = (said: ReactNode, button = 'Done', go = onClose) => (
    <>
      {said}
      <Main type="button" onClick={go}>
        {button}
      </Main>
    </>
  );
  const stop = quote === undefined ? null : cantWithdraw(quote);
  if (step.kind === 'done') {
    title = 'On its way';
    body = words(
      <>
        <p className="dr-biz__big dr-biz__big--sheet">
          <Sentence text={step.amount} />
        </p>
        <p className="dr-soft">
          To {step.account}.{' '}
          {step.parts &&
            step.parts.length > 1 &&
            `It may arrive as ${step.parts.length} payments. `}
          We’ll tell you when it lands.
        </p>
      </>,
    );
  } else if (step.kind === 'refused') {
    title = GIVING_SETTLEMENT_COPY.withdraw.refusedTitle;
    body = words(<p className="dr-soft">{step.words}</p>);
  } else if (
    unsure &&
    (codeError === REFUSALS.fallback ||
      codeError === REFUSALS.IDEMPOTENCY_CONFLICT)
  ) {
    face = 'unsure';
    title = 'We’re not sure it went through';
    body = words(
      <p className="dr-soft">
        Look at your withdrawals before you try again, so you don’t send it
        twice.
      </p>,
      'See withdrawals',
      onSee,
    );
  } else if (step.kind === 'code') {
    title = 'Check your email';
    body = (
      <>
        <p className="dr-soft">
          Enter the 6 digits we sent you to withdraw{' '}
          <Money minor={amount ?? 0} />.
        </p>
        <form noValidate onSubmit={(event) => void withdraw(event)}>
          <CodeInput
            value={code}
            onChange={typeCode}
            problem={codeWords(codeError)}
          />
          <Main busy={busy} disabled={!online}>
            {!online ? (
              'Withdraw when you’re back online'
            ) : busy ? (
              'Sending…'
            ) : (
              <span>
                Withdraw <Money minor={amount ?? 0} />
              </span>
            )}
          </Main>
        </form>
        <p className="dr-fine" role="status">
          {note}
        </p>
        <p className="dr-fine">Once sent, a withdrawal can’t be cancelled.</p>
        <div className="dr-pairbtns">
          <Quiet disabled={busy} onClick={back}>
            Change amount
          </Quiet>
          <Quiet disabled={busy || !online} onClick={() => void newCode()}>
            New code
          </Quiet>
        </div>
      </>
    );
  } else if (quote === undefined) {
    face = 'loading';
    title = 'Withdraw';
    body = (
      <div role="status" className="dr-bones">
        <span className="sr-only">Checking what you can withdraw</span>
        <Bone height={54} />
        <Bone height={24} width="70%" />
        <Bone height={56} />
      </div>
    );
  } else if (stop || quote?.state !== 'ready') {
    face = 'stop';
    title = stop?.title ?? 'Withdraw';
    body = words(
      <p className="dr-soft">
        <Sentence text={error || (stop?.words ?? '')} />
      </p>,
    );
  } else {
    title = 'Withdraw';
    const most = state.withdrawableMinor;
    const ready = BigInt(quote.ledgerMinor);
    const summary =
      chosen !== null && chosen > BigInt(0)
        ? withdrawSummary(quote, chosen)
        : null;
    const wrong = amountProblem(chosen, {
      most,
      ready,
      fee: quote.feePaidBy === 'user' ? BigInt(quote.feeMinor) : BigInt(0),
    });
    const problem = error
      ? codeWords(error)
      : hidden && chosen !== null && chosen > most
        ? 'That’s more than you can withdraw now.'
        : wrong;
    body = (
      <form ref={start} noValidate onSubmit={(event) => void toCode(event)}>
        <label className="dr-amount">
          <span className="money" aria-hidden="true">
            ₦
          </span>
          <input
            inputMode="decimal"
            autoComplete="off"
            aria-label="Amount to withdraw, in naira"
            aria-describedby={`${id}-problem`}
            aria-invalid={problem !== '' || undefined}
            placeholder="0"
            disabled={busy}
            data-masked={(masked && hidden) || undefined}
            value={raw.replace(/^₦\s*/, '')}
            onChange={(event) => {
              const { value, selectionEnd } = event.target;
              setMasked(false);
              // Commas go in only while typing at the end, so the caret never jumps.
              typeAmount(
                selectionEnd === value.length ? groupDigits(value) : value,
              );
            }}
          />
        </label>
        <p id={`${id}-problem`} className="dr-problem" role="alert">
          <Sentence text={problem} />
        </p>
        <div className="dr-quick">
          <button
            type="button"
            disabled={busy}
            aria-pressed={chosen === most}
            onClick={all}
          >
            Everything, <Money minor={most} />
          </button>
        </div>
        <dl className="dr-pairs">
          <Pair label="To">{bankLabel(quote.destination)}</Pair>
          <Pair label="Bank transfer fee">
            {(summary ?? quote).feePaidBy === 'tipme' ? (
              'TipMe pays it'
            ) : (
              <span className="money">
                {formatNaira(summary?.feeMinor ?? quote.feeMinor)}
              </span>
            )}
          </Pair>
          {summary && !wrong && (
            <Pair label="You get">
              <Money minor={summary.receiveMinor} />
            </Pair>
          )}
        </dl>
        <Main busy={busy} disabled={!online || wrong !== ''}>
          {!online
            ? 'Continue when you’re back online'
            : busy
              ? 'Sending…'
              : 'Continue'}
        </Main>
        <p className="dr-fine">
          Next, we email you a code to confirm it’s you. {whyLess(quote)}
        </p>
      </form>
    );
  }

  const top = useRef<HTMLDivElement>(null);
  const last = useRef(face);
  useEffect(() => {
    if (last.current === face) return;
    last.current = face;
    // The code's own box takes it there.
    if (face !== 'code') top.current?.focus();
  }, [face]);
  return (
    <SetSheet title={title} busy={busy} onClose={onClose}>
      <div ref={top} tabIndex={-1} className="dr-give__step">
        {body}
      </div>
    </SetSheet>
  );
}

function CodeInput(props: {
  value: string;
  onChange: (digits: string) => void;
  problem: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    input.current?.focus();
  }, []);
  return (
    <DigitsField {...props} label="6-digit code" length={6} inputRef={input} />
  );
}
