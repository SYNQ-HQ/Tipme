'use client';
import { useEffect, useRef } from 'react';
import type { MyTipDetail, TipState } from '@tipme/contracts';
import { FEE_WAIVER_RECIPIENT_COPY } from '@tipme/contracts/copy';
import { PROCESSING_INCLUDED_FEE_VERSIONS } from '@tipme/domain';
import { MessageControls } from '@/components/dashboard/message-controls';
import { usePanel } from '@/components/dashboard/use-panel';
import { Amount } from '../hidden-amount';
import { usePaymentMode } from '@/components/payment-mode-context';
import { feeLine, followsCurrentRule } from '@/lib/fee-line';
import { paymentModeCopy } from '@/lib/payment-mode-copy';
import { noteWhen } from '@/lib/poster-home';
import { appReversalSlip, sheetRows, tipSteps } from '@/lib/poster-tip-sheet';
import { Pill } from '../pill';
import { PosterSheet } from '../poster-sheet';

// The tag beside the amount: the reference's Paid / Checking, and today's words for the rest (plan
// flag F5: no tip state is "held").
const TAG: Record<TipState, { text: string; tone: string; dot?: boolean }> = {
  paid: { text: 'Paid', tone: 'dp-ok' },
  confirming: { text: 'Checking', tone: 'dp-warn', dot: true },
  failed: { text: 'Declined', tone: 'dp-bad' },
  cancelled: { text: 'Expired', tone: 'dp-bad' },
};

const lagos = (iso: string) =>
  new Date(iso).toLocaleString('en-NG', {
    timeZone: 'Africa/Lagos',
    dateStyle: 'medium',
    timeStyle: 'short',
  });

const Tick = ({ cross = false }: { cross?: boolean }) => (
  <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
    <path d={cross ? 'M7 7l10 10M17 7L7 17' : 'M5 12.5l4.5 4.5L19 7'} />
  </svg>
);

/**
 * The tip's sheet (reference tipSheet 1461–1477, COMPONENTS §15): who tipped, the amount and its
 * state, the note on paper, the figures, the three steps and a way to say something is wrong. It
 * reads /v1/me/tips/<id> and keeps today's note controls (flag F7), fine print and Reference row.
 * A tip that is not there closes the sheet (`onMissing` says so); any other failed read stays in
 * the sheet with Try again. Never names the payment provider: that field of the detail is not read.
 */
export function TipSheet({
  tipId,
  onClose,
  onMissing,
  onChanged,
}: {
  tipId: string;
  onClose: () => void;
  /** The tip does not exist: the page closes the sheet and says so. */
  onMissing?: () => void;
  /** The note was hidden or reported: the page's own list and tape must read again. */
  onChanged?: (tipId: string) => void;
}) {
  const copy = paymentModeCopy(usePaymentMode());
  const {
    data: tip,
    error,
    failedStatus,
    reload,
  } = usePanel<MyTipDetail>(`/v1/me/tips/${encodeURIComponent(tipId)}`, {
    live: ['tips.changed'],
  });
  const missing =
    error === 'load' && !tip && (failedStatus === 404 || failedStatus === 400);
  useEffect(() => {
    if (missing) onMissing?.();
  }, [missing, onMissing]);

  const failed = error === 'load' && !tip && !missing;
  return (
    <PosterSheet open onClose={onClose} title="Tip" className="dpt-sheet">
      {tip ? (
        <Body
          tip={tip}
          fineNote={copy.tipFineNote}
          reload={async () => {
            await reload();
            onChanged?.(tipId);
          }}
        />
      ) : failed ? (
        <div className="dpt-sheet-fail">
          <p>That didn’t load.</p>
          <Pill tone="black" onClick={() => void reload()}>
            Try again
          </Pill>
        </div>
      ) : (
        <div className="dpt-sheet-load" aria-busy="true" />
      )}
      {error === 'refresh' && tip && (
        <p className="dpt-sfine" role="status">
          Couldn’t refresh
        </p>
      )}
    </PosterSheet>
  );
}

function Body({
  tip,
  fineNote,
  reload,
}: {
  tip: MyTipDetail;
  fineNote: string | null;
  reload: () => Promise<void>;
}) {
  const who = tip.supporterLabel ?? 'Anonymous supporter';
  const first = tip.supporterLabel ?? 'Anonymous';
  const tag = TAG[tip.state];
  const steps = tipSteps(tip.state);
  const fee = feeLine(
    tip.platformFeeMinor,
    tip.providerFeeMinor,
    tip.grossMinor,
    followsCurrentRule(tip.feePolicyVersion, PROCESSING_INCLUDED_FEE_VERSIONS),
  );
  const rows = sheetRows(tip, fee);
  // Board F7: a tip through an app that was refunded or taken back.
  const reversal = appReversalSlip(tip, fee);
  const shown = reversal
    ? {
        text: reversal.tag,
        tone: reversal.tone === 'done' ? 'dp-warn' : 'dp-bad',
        dot: false,
      }
    : tag;
  // Hiding or reporting removes the focused button: focus moves to the line that says what happened.
  const hidden = useRef<HTMLParagraphElement>(null);
  const wasHidden = useRef(tip.messageHidden);
  useEffect(() => {
    if (tip.messageHidden && !wasHidden.current) hidden.current?.focus();
    wasHidden.current = tip.messageHidden;
  }, [tip.messageHidden]);
  const sentWhen = noteWhen(tip.at, new Date());
  return (
    <>
      <div className="dpt-tamt">
        <span className="dpt-smute">{who} tipped you</span>
        <span className="dpt-samt">
          <Amount minor={tip.grossMinor} />
        </span>
        <span className={`dp-tag ${shown.tone}`}>
          {shown.dot && <i className="dp-d" />}
          {shown.text}
        </span>
      </div>
      {tip.message ? (
        <div className="dp-paper dpt-snote">
          <q>{tip.message}</q>
          <small>— {first}</small>
        </div>
      ) : tip.messageHidden ? (
        <p className="dpt-shidden" role="status" tabIndex={-1} ref={hidden}>
          {tip.messageReported
            ? 'You reported this note. It is hidden, and TipMe is reviewing it.'
            : 'You hid this note.'}
        </p>
      ) : null}
      {tip.message && (
        <MessageControls tipId={tip.tipId} onChanged={() => void reload()} />
      )}
      <dl className="dpt-kv">
        {rows.map((row) => (
          <div className="dpt-kv-row" key={row.label}>
            <dt>{row.label}</dt>
            <dd>
              {row.minor !== undefined ? (
                // One unit: the minus never wraps away from its amount on a phone.
                <span className="dpt-kv-money">
                  {row.minus && '−'}
                  <Amount minor={row.minor} />
                </span>
              ) : (
                row.value
              )}
            </dd>
          </div>
        ))}
      </dl>
      {reversal && (
        <div className={`dpt-aslip ${reversal.tone}`} role="status">
          <b>{reversal.title}</b>
          <span>{reversal.say}</span>
        </div>
      )}
      {tip.feeCoveredByTipMe && (
        <p className="dpt-sfine" data-testid="fee-covered">
          {FEE_WAIVER_RECIPIENT_COPY.tipCovered}
        </p>
      )}
      {steps.length > 0 && (
        <div className="dpt-stepcard">
          <ol className="dpt-steps">
            {steps.map((step, i) => (
              <li
                key={step.label}
                className={`${step.on ? '' : 'dpt-off'}${step.bad ? ' dpt-bad' : ''}`.trim()}
              >
                <i>
                  <Tick cross={step.bad} />
                </i>
                <span>
                  <b>{step.label}</b>
                  <span className="dp-sr">
                    {step.bad
                      ? '. Did not go through'
                      : step.on
                        ? '. Done'
                        : '. Not yet'}
                  </span>
                  <small>{i === 0 ? sentWhen : step.small}</small>
                </span>
              </li>
            ))}
          </ol>
        </div>
      )}
      <p className="dpt-sfine">
        {tip.proof.verified
          ? `Confirmed by our payment partner${tip.proof.verifiedAt ? ` on ${lagos(tip.proof.verifiedAt)}` : ''}. `
          : 'Still being confirmed by our payment partner. It is not in your balance yet. '}
        {fineNote}
      </p>
      <Pill tone="outline" href="/dashboard/help">
        Something wrong with this tip?
      </Pill>
    </>
  );
}
