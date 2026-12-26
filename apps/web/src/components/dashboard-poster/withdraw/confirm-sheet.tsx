'use client';
import { useEffect, useRef } from 'react';
import { WITHDRAW_SPLIT_COPY } from '@tipme/contracts/copy';
import { useHold } from '@/app/dashboard/use-hold';
import type {
  SendResult,
  WithdrawModel,
} from '@/app/dashboard/withdraw/use-withdraw';
import { Money } from '@/components/money';
import { formatNaira } from '@/lib/demo-amount';
import {
  confirmRows,
  type ConfirmRow,
  WITHDRAW_HOLD_MS,
  WITHDRAW_TIMING,
} from '@/lib/poster-withdraw';
import { OFFLINE_WITHDRAW } from '@/lib/poster-home';
import { FEE_DIFFERENCE_NOTE, PIN_NOT_ASKED_HERE } from '@/lib/withdraw-state';
import { bankLabel } from '@/lib/withdrawal-bank';
import { buzz } from '../effects';
import { Amount } from '../hidden-amount';
import { PosterSheet } from '../poster-sheet';
import { playSound } from '../sound-toggle';
import { ghostHold, hintDone, HintTip, useHint } from '../hints';
import { HINT_WORDS } from '@/lib/dashboard-hints';

/**
 * "Check and confirm" (reference withdrawReview, COMPONENTS §15): what is withdrawn, where it goes,
 * when, the fee and what is left, then a 1.1 s hold. One completed hold calls useWithdraw().send()
 * once (a `sending` ref blocks a second); a retry after "Not confirmed" reuses today's key, which
 * the hook keeps. A refusal with words stays in the sheet; everything else closes it.
 */
export function ConfirmSheet({
  open,
  onClose,
  model,
  online,
  holder,
  onSent,
  onBlocked,
}: {
  open: boolean;
  onClose: () => void;
  model: WithdrawModel;
  online: boolean;
  /** The account holder's name, when one is stored (a "Name on account" row). */
  holder?: string | null;
  onSent: (result: Extract<SendResult, { kind: 'sent' }>) => void;
  /** Nothing could be sent (empty or too small): the sheet closes and the field takes focus. */
  onBlocked: () => void;
}) {
  const { derived, busy, error } = model;
  // One completed hold, one send: a second completion while the first is on its way does nothing.
  const sending = useRef(false);
  useEffect(() => {
    if (!open) sending.current = false;
  }, [open]);

  const canHold =
    open &&
    online &&
    !busy &&
    derived !== null &&
    derived.state.canWithdraw &&
    derived.figures !== null;

  const finish = async () => {
    if (sending.current) return;
    sending.current = true;
    buzz([14, 40, 22]);
    playSound('whoosh');
    const result = await model.send();
    sending.current = false;
    if (result.kind === 'sent') {
      onSent(result);
      onClose();
      return;
    }
    // Refused with words (useWithdraw set them as today's field error): said here, the bar reset.
    if (result.kind === 'refused' && result.message) return;
    // Only the redesigned dashboard can ask for the withdrawal PIN.
    if (result.kind === 'pin') return model.setError(PIN_NOT_ASKED_HERE);
    onClose();
    if (result.kind === 'blocked') onBlocked();
  };

  const { attach, holding, handlers } = useHold(
    () => {
      // H8's move: a completed hold. Only the hint's record; the send below is today's.
      hintDone('H8');
      void finish();
    },
    canHold,
    {
      ms: WITHDRAW_HOLD_MS,
      keys: 'hold',
    },
  );
  // H8 (hints board): just above the bar; it hides the moment the bar is pressed. Its row keeps
  // its place through a send, a refusal or going offline (hidden, never removed), so nothing jumps.
  const h8 = useHint(
    'H8',
    open &&
      derived !== null &&
      derived.state.canWithdraw &&
      derived.figures !== null,
  );

  if (!derived || derived.chosen === null || derived.figures === null)
    return null;
  const { chosen, figures, ready, available, firstNote, smallest, state } =
    derived;
  const rows = confirmRows({
    bank: ready ? (bankLabel(ready.destination) ?? '') : '',
    holder,
    arrives: firstNote ?? WITHDRAW_TIMING,
    feeMinor: figures.feeMinor,
    feePaidBy: figures.feePaidBy,
    receiveMinor: figures.receiveMinor,
    leftMinor: available - chosen,
  }).filter((row) => !('text' in row.value) || row.value.text !== '');
  const parts = state.partsFor(chosen);

  return (
    <PosterSheet
      open={open}
      onClose={onClose}
      title="Check and confirm"
      className="dpw-sheet"
    >
      <div className="dpw-sum">
        <span className="dpw-mute">You’re withdrawing</span>
        <div className="dpw-sum-amt">
          <Money minor={chosen} />
        </div>
      </div>
      <ConfirmRowsList rows={rows} />
      {parts > 1 && (
        <p className="dpw-note" data-testid="withdraw-split-hint">
          {WITHDRAW_SPLIT_COPY.mayArrive(parts)}
        </p>
      )}
      {firstNote && (
        <p className="dpw-note" data-testid="first-withdrawal-note">
          {firstNote}
        </p>
      )}
      {error && (
        <p className="dpw-alert" role="alert">
          {error}
        </p>
      )}
      {h8 && (
        <div className="dphx-center">
          <HintTip
            id="H8"
            text={HINT_WORDS.H8}
            hide={holding || busy || !online}
            nudge={() =>
              ghostHold(
                document.querySelector<HTMLElement>('dialog[open] .dpw-hold'),
                0.2,
                1000,
              )
            }
          />
        </div>
      )}
      <button
        ref={attach}
        type="button"
        className="dpw-hold"
        aria-label={`Press and hold to withdraw ${formatNaira(chosen)}${
          online ? '' : `. ${OFFLINE_WITHDRAW}`
        }`}
        title={online ? undefined : OFFLINE_WITHDRAW}
        aria-describedby={h8 ? 'dphx-H8' : undefined}
        aria-busy={busy || undefined}
        disabled={!canHold}
        {...handlers}
      >
        <span>Hold to withdraw</span>
      </button>
      {figures.feePaidBy === 'user' && (
        <p className="dpw-note">{FEE_DIFFERENCE_NOTE}</p>
      )}
      <p className="dpw-note">
        Once sent, a withdrawal can’t be cancelled. The smallest withdrawal is{' '}
        <span className="money">{smallest}</span>, or your whole balance if it’s
        less.
      </p>
    </PosterSheet>
  );
}

/**
 * The confirm sheet's rows. What the person chose (what they'll receive, its fee) stays so they can
 * check it before money moves; what is left in the balance hides with Hide balance on, as it tells
 * the balance (G2 round 2).
 */
export function ConfirmRowsList({ rows }: { rows: ConfirmRow[] }) {
  return (
    <dl className="dpw-kv">
      {rows.map((row) => (
        <div className="dpw-kv-row" key={row.label}>
          <dt>{row.label}</dt>
          <dd>
            {'minor' in row.value ? (
              row.balance ? (
                <Amount minor={row.value.minor} />
              ) : (
                <Money minor={row.value.minor} />
              )
            ) : (
              row.value.text
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}
