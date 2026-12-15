'use client';
import { useState, type ReactNode } from 'react';
import { ReasonAction } from '@/components/ops/reason-action';

/**
 * A hidden contact in a poster sheet (reference oreveal, plan 2026-12-14-ops-poster-people): shown
 * as its mask (or dots), with "Reveal…" asking why in place. `onReveal` is today's reveal call with
 * its reason rule and audit record; once it answers, the sheet shows what it revealed instead.
 */
export function PosterHidden({
  label,
  masked,
  canReveal,
  revealed,
  onReveal,
  notAllowed,
}: {
  label: string;
  /** What today's page shows before a reveal; dots when there is no mask. */
  masked?: ReactNode;
  canReveal: boolean;
  /** What a reveal showed; undefined until then. */
  revealed?: ReactNode;
  onReveal: (reason: string) => Promise<string | null>;
  /** Today's words for someone who may not reveal it. */
  notAllowed?: string;
}) {
  const [asking, setAsking] = useState(false);
  if (revealed !== undefined)
    return (
      <>
        <div className="ops-dps-row">
          <div className="ops-dps-txt">
            <b>{label}</b>
            <small>{revealed}</small>
          </div>
        </div>
        {/* As the business sheet says after its reveal. */}
        <p className="tm-hint">
          Shown because you gave a reason. It is in the audit log.
        </p>
      </>
    );
  return (
    <div className="ops-hidden">
      <div className="ops-dps-row">
        <div className="ops-dps-txt">
          <b>{label}</b>
          <small className="ops-hid" aria-label={masked ? undefined : 'Hidden'}>
            {masked ?? '••••••••••'}
          </small>
        </div>
        {canReveal && !asking && (
          <button
            type="button"
            className="dp-pill dp-pill-black ops-pill-sm"
            onClick={() => setAsking(true)}
          >
            Reveal…
          </button>
        )}
      </div>
      {asking && (
        <ReasonAction
          startOpen
          open="Reveal…"
          field="Why do you need it?"
          hint="Your reason is recorded with your name."
          submit="Reveal for this visit"
          onSubmit={onReveal}
          onCancel={() => setAsking(false)}
        />
      )}
      {!canReveal && notAllowed && <p className="tm-hint">{notAllowed}</p>}
    </div>
  );
}
