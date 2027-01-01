'use client';
import { useId } from 'react';
import Link from 'next/link';
import {
  BUSINESS_NAME_REFUSALS,
  type BusinessNameRefusal,
  type OpsBusinessDetail,
} from '@tipme/contracts';
import { ReasonAction } from '@/components/ops/reason-action';
import { when } from '@/lib/ops-client';

export type NameDecision =
  { approve: true } | { approve: false; refusal: BusinessNameRefusal };

/**
 * The new name a business's owner asked for (ADR-0030). Approving waits for a second person, as
 * customers see it at once; refusing takes one, as nothing they see changes. Draws nothing when none waits.
 */
export function BusinessNewName({
  business,
  manage,
  onDecide,
}: {
  business: OpsBusinessDetail;
  manage: boolean;
  onDecide: (decision: NameDecision, reason: string) => Promise<string | null>;
}) {
  const id = useId();
  const change = business.nameChange;
  if (!change) return null;
  return (
    <>
      <p>
        An owner asked to call it <strong>{change.name}</strong> on{' '}
        {when(change.askedAt)}. Customers see {business.name} until then. Its
        web address and printed codes stay the same.
      </p>
      {change.sameName.length > 0 ? (
        <>
          <p>Already called that on TipMe:</p>
          <ul className="ops-list" aria-label="Businesses with this name">
            {change.sameName.map((other) => (
              <li key={other.id} className="ops-row">
                <Link href={`/ops/businesses/${other.id}`}>{other.name}</Link>
                <span className="tm-hint">/b/{other.slug}</span>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p>No other business on TipMe is called that.</p>
      )}
      {manage ? (
        <>
          <p className="tm-hint">
            Check its CAC name, its sign or its own pages first. A second staff
            member approves it. If its bank account was checked against the old
            name, an owner adds it again before the next withdrawal.
          </p>
          <div className="ops-actions">
            <ReasonAction
              open="Approve the name…"
              field="What did you check?"
              submit="Approve the name"
              variant="primary"
              onSubmit={(reason) => onDecide({ approve: true }, reason)}
            />
            <ReasonAction
              open="Refuse the name…"
              field="Your note"
              hint="Recorded in the audit log with your name and the time. The owners don’t see it."
              submit="Refuse the name"
              onSubmit={async (reason, form) => {
                const refusal = String(form.get('refusal') ?? '');
                return refusal
                  ? onDecide(
                      {
                        approve: false,
                        refusal: refusal as BusinessNameRefusal,
                      },
                      reason,
                    )
                  : 'Choose what the owners read.';
              }}
            >
              <div className="tm-field">
                <label htmlFor={`${id}-refusal`}>What the owners read</label>
                <select
                  id={`${id}-refusal`}
                  name="refusal"
                  className="tm-input"
                  defaultValue=""
                  autoFocus
                >
                  <option value="">Choose one</option>
                  {Object.entries(BUSINESS_NAME_REFUSALS).map(
                    ([value, words]) => (
                      <option key={value} value={value}>
                        {words}
                      </option>
                    ),
                  )}
                </select>
              </div>
            </ReasonAction>
          </div>
        </>
      ) : (
        <p className="tm-hint">Deciding it needs the businesses permission.</p>
      )}
    </>
  );
}
