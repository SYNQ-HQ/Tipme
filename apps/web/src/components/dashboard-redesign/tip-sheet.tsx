'use client';
import Link from 'next/link';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import type { MyTipDetail } from '@tipme/contracts';
import { FEE_WAIVER_RECIPIENT_COPY } from '@tipme/contracts/copy';
import { PROCESSING_INCLUDED_FEE_VERSIONS } from '@tipme/domain';
import { NavIcon } from '@/components/dashboard-poster/nav-icons';
import { PosterSheet } from '@/components/dashboard-poster/poster-sheet';
import { usePanel } from '@/components/dashboard/use-panel';
import { usePaymentMode } from '@/components/payment-mode-context';
import { feeLine, followsCurrentRule } from '@/lib/fee-line';
import { paymentModeCopy } from '@/lib/payment-mode-copy';
import { noteWhen } from '@/lib/poster-home';
import { appReversalSlip, sheetRows } from '@/lib/poster-tip-sheet';
import { tipSteps, tipTag } from '@/lib/redesign-tips';
import { apiFetch } from '@/lib/session-client';
import { Bone, Money, Pair, Tag } from './parts';

type View = 'tip' | 'hide' | 'report';

const REASONS = [
  ['abusive', 'Abusive or threatening'],
  ['spam', 'Spam or advertising'],
  ['other', 'Something else'],
] as const;

/**
 * One tip, in the shared sheet: who sent it and how much, their note, the figures, how far the money
 * got, and what can be done with the note. Hiding asks first, because a hidden note can't be
 * brought back yet. Never names the payment partner.
 */
export function TipSheet({
  tipId,
  onClose,
  onChanged,
}: {
  tipId: string;
  onClose: () => void;
  /** The note was hidden or reported: the lists on the page read again. */
  onChanged: (tipId: string) => void;
}) {
  const titleId = useId();
  const {
    data: tip,
    error,
    failedStatus,
    reload,
  } = usePanel<MyTipDetail>(`/v1/me/tips/${encodeURIComponent(tipId)}`, {
    live: ['tips.changed'],
  });
  const [view, setView] = useState<View>('tip');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  // The part of the sheet on show. A change of view takes away the button that was pressed, so
  // focus moves to the new view rather than being lost.
  const part = useRef<HTMLDivElement>(null);
  const seen = useRef<View>('tip');
  useEffect(() => {
    if (seen.current !== view) part.current?.focus();
    seen.current = view;
  }, [view]);

  const go = (next: View) => {
    setFailed(false);
    setView(next);
  };
  const act = async (action: 'hide' | 'report', body: object) => {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    const result = await apiFetch(
      `/v1/me/tips/${encodeURIComponent(tipId)}/message/${action}`,
      { method: 'POST', body },
    );
    if (result.ok) {
      await reload();
      onChanged(tipId);
      setView('tip');
    } else setFailed(true);
    setBusy(false);
  };

  const missing =
    !tip && error === 'load' && (failedStatus === 404 || failedStatus === 400);
  let title: ReactNode = 'One tip';
  let body: ReactNode = (
    <div role="status" className="dr-bones">
      <span className="sr-only">Loading this tip</span>
      <Bone height={90} />
      {[1, 2, 3, 4].map((n) => (
        <Bone key={n} height={44} />
      ))}
    </div>
  );
  if (missing) {
    title = 'We couldn’t find that tip';
    body = (
      <>
        <p className="dr-soft">
          The link may be old, or the tip belongs to another account.
        </p>
        <button
          type="button"
          className="dr-btn dr-btn--black dr-btn--full"
          onClick={onClose}
        >
          See all tips
        </button>
      </>
    );
  } else if (!tip && error === 'load') {
    title = 'That didn’t load.';
    body = (
      <>
        <p className="dr-soft" role="alert">
          Check your connection and try again.
        </p>
        <button
          type="button"
          className="dr-btn dr-btn--black dr-btn--full"
          onClick={() => void reload()}
        >
          Try again
        </button>
      </>
    );
  } else if (tip && view === 'hide') {
    title = 'Hide this note?';
    body = (
      <>
        <p className="dr-soft">
          It disappears from your dashboard. You can’t bring it back yet.
        </p>
        <NotDone shown={failed} />
        <button
          type="button"
          className="dr-btn dr-btn--black dr-btn--full"
          aria-busy={busy}
          onClick={() => void act('hide', {})}
        >
          Hide it
        </button>
        <button
          type="button"
          className="dr-btn dr-btn--quiet dr-btn--full"
          disabled={busy}
          onClick={() => go('tip')}
        >
          Keep it
        </button>
      </>
    );
  } else if (tip && view === 'report') {
    title = 'What’s wrong with it?';
    body = (
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const reason = new FormData(event.currentTarget).get('reason');
          void act('report', { reason });
        }}
      >
        <fieldset className="dr-choices" disabled={busy}>
          <legend className="sr-only">What’s wrong with it?</legend>
          {REASONS.map(([value, label], i) => (
            <label key={value}>
              <input
                type="radio"
                name="reason"
                value={value}
                defaultChecked={i === 0}
              />
              {label}
            </label>
          ))}
        </fieldset>
        <p className="dr-soft">
          It disappears from your dashboard, and TipMe reviews it privately.
        </p>
        <NotDone shown={failed} />
        <button
          type="submit"
          className="dr-btn dr-btn--black dr-btn--full"
          aria-busy={busy}
        >
          Report it
        </button>
        <button
          type="button"
          className="dr-btn dr-btn--quiet dr-btn--full"
          disabled={busy}
          onClick={() => go('tip')}
        >
          Go back
        </button>
      </form>
    );
  } else if (tip) {
    title = (
      <>
        {tip.supporterLabel ?? 'Anonymous'} tipped you{' '}
        <Money minor={tip.grossMinor} />
      </>
    );
    body = <Detail tip={tip} onView={go} />;
  }

  return (
    <PosterSheet
      open
      onClose={onClose}
      title={title}
      labelledBy={titleId}
      busy={busy}
      className="dr-tip"
      testId="tip-sheet"
    >
      <div
        ref={part}
        className="dr-tip__part"
        role="group"
        aria-labelledby={titleId}
        tabIndex={-1}
      >
        {body}
        {tip && error === 'refresh' && (
          <p className="dr-fine" role="status">
            Couldn’t refresh
          </p>
        )}
      </div>
    </PosterSheet>
  );
}

function NotDone({ shown }: { shown: boolean }) {
  return (
    <p className="dr-problem" role="alert">
      {shown ? 'That didn’t work. Please try again.' : ''}
    </p>
  );
}

function Detail({
  tip,
  onView,
}: {
  tip: MyTipDetail;
  onView: (view: View) => void;
}) {
  const copy = paymentModeCopy(usePaymentMode());
  const fee = feeLine(
    tip.platformFeeMinor,
    tip.providerFeeMinor,
    tip.grossMinor,
    followsCurrentRule(tip.feePolicyVersion, PROCESSING_INCLUDED_FEE_VERSIONS),
  );
  const reversal = appReversalSlip(tip, fee);
  const paid = tip.state === 'paid';
  // What is kept and the fee are facts of a paid tip only: nothing was kept of one that never was.
  const rows = sheetRows(tip, fee).filter(
    (row) => paid || row.minor === undefined,
  );
  const tag = reversal
    ? ({
        text: reversal.tag,
        tone: reversal.tone === 'done' ? 'wait' : 'bad',
      } as const)
    : (tipTag(tip.state) ?? ({ text: 'Paid', tone: 'good' } as const));
  // Hiding or reporting takes away the button that had focus: it moves to the line that says so.
  const hidden = useRef<HTMLParagraphElement>(null);
  const wasHidden = useRef(tip.messageHidden);
  useEffect(() => {
    if (tip.messageHidden && !wasHidden.current) hidden.current?.focus();
    wasHidden.current = tip.messageHidden;
  }, [tip.messageHidden]);
  return (
    <>
      <Tag tone={tag.tone}>{tag.text}</Tag>
      {tip.messageHidden ? (
        <p className="dr-slip" role="status" tabIndex={-1} ref={hidden}>
          {tip.messageReported
            ? 'You reported this note. It is hidden, and TipMe is reviewing it.'
            : 'You hid this note.'}
        </p>
      ) : (
        tip.message && <p className="dr-said">{tip.message}</p>
      )}
      {reversal && (
        <p className="dr-slip">
          <b>{reversal.title}</b>
          {reversal.say}
        </p>
      )}
      <dl className="dr-pairs">
        {rows.map((row) => (
          <Pair key={row.label} label={row.label}>
            {row.minor !== undefined ? <Money minor={row.minor} /> : row.value}
          </Pair>
        ))}
      </dl>
      {tip.feeCoveredByTipMe && (
        <p className="dr-fine" data-testid="fee-covered">
          {FEE_WAIVER_RECIPIENT_COPY.tipCovered}
        </p>
      )}
      <ol className="dr-steps">
        {tipSteps(tip.state, reversal !== null).map((step, i) => (
          <li key={step.label} data-state={step.state}>
            <i>
              {step.state !== 'next' && (
                <NavIcon name={step.state === 'bad' ? 'x' : 'check'} />
              )}
            </i>
            <span>
              {step.label}
              <span className="sr-only">
                {step.state === 'done'
                  ? '. Done'
                  : step.state === 'next'
                    ? '. Not yet'
                    : ''}
              </span>
              <small>
                {i === 0 ? noteWhen(tip.at, new Date()) : step.small}
              </small>
            </span>
          </li>
        ))}
      </ol>
      {copy.tipFineNote && <p className="dr-fine">{copy.tipFineNote}</p>}
      {tip.message && (
        <div className="dr-pairbtns">
          <button
            type="button"
            className="dr-btn dr-btn--quiet"
            onClick={() => onView('hide')}
          >
            Hide note
          </button>
          <button
            type="button"
            className="dr-btn dr-btn--quiet"
            onClick={() => onView('report')}
          >
            Report note
          </button>
        </div>
      )}
      <Link
        className="dr-btn dr-btn--quiet dr-btn--full"
        href="/dashboard/help"
      >
        Something wrong with this tip?
      </Link>
    </>
  );
}
