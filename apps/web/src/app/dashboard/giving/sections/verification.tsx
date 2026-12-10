'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import type { GivingVerificationView } from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { Skeleton, Slip } from '@tipme/ui';
import { LoadFailed } from '@/components/dashboard/load-failed';
import { dateOf } from '@/lib/lagos-time';
import { loadGivingVerification } from '@/lib/giving/setup-api';
import { documentSize, latestDocument } from '@/lib/giving/get-ready';
import type { SectionProps } from '../giving-shell';
import { VerificationForm } from './verification-form';

const COPY = GIVING_COPY.setup.verification;
const SETUP = GIVING_COPY.setup;

const standing = (title: string, body: string) => (
  <p className="business-standing" data-testid="giving-verification">
    <strong>{title}</strong>
    <span>{body}</span>
  </p>
);

/**
 * Where the organisation stands with TipMe, and, for its owner, the form that sends the details
 * (get-ready, 10 Dec). Only the owner reads the verification API; everyone else sees the state.
 * Never "approved", "licensed" or "regulated".
 */
export function VerificationSection(props: SectionProps) {
  const { organisation } = props;
  const { name, status } = organisation;
  if (status === 'suspended')
    return (
      <Slip tone="unsure" title={COPY.suspendedTitle} live="none">
        <p data-testid="giving-verification">{COPY.suspendedBody(name)}</p>
      </Slip>
    );
  if (status === 'verified')
    return (
      <div className="giving-verification">
        {standing(COPY.verifiedTitle, COPY.verifiedBody(name))}
        <p className="giving-verification__next">{COPY.verifiedNext}</p>
        <p className="giving-verification__links">
          <Link href={organisation.links.page} target="_blank">
            {SETUP.viewPage}
          </Link>{' '}
          <a href="#codes">{COPY.codesLink}</a>
        </p>
      </div>
    );
  if (organisation.role === 'owner') return <OwnerVerification {...props} />;
  return (
    <div className="giving-verification">
      {standing(COPY.pendingTitle, COPY.pendingBody(name))}
      <p className="tm-hint">{COPY.ownerSends}</p>
    </div>
  );
}

function OwnerVerification({ organisation, onChange }: SectionProps) {
  const [view, setView] = useState<GivingVerificationView | null | undefined>(
    undefined,
  );
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    void loadGivingVerification(organisation.id).then((result) => {
      if (live) setView(result.ok ? result.data : null);
    });
    return () => {
      live = false;
    };
  }, [organisation.id, attempt]);

  if (view === undefined) return <Skeleton label={SETUP.loading} />;
  if (view === null)
    return (
      <LoadFailed
        title={SETUP.loadFailed}
        onRetry={async () => setAttempt((n) => n + 1)}
      />
    );

  if (view.state === 'submitted' || view.state === 'approved') {
    const rows: [string, string | null][] = [
      [COPY.registeredName, view.registeredName],
      [COPY.registrationNumber, view.registrationNumber],
      [COPY.contactPerson, view.contactPerson],
      [COPY.authorityNote, view.authorityNote],
    ];
    // One line per kind: a re-send replaces what staff look at.
    const sent = view.requiredDocuments.flatMap((kind) => {
      const document = latestDocument(view, kind);
      return document ? [{ kind, document }] : [];
    });
    return (
      <div className="giving-verification">
        {view.state === 'approved'
          ? standing(COPY.verifiedTitle, COPY.verifiedBody(organisation.name))
          : standing(
              COPY.submittedTitle,
              COPY.submittedBody(
                organisation.name,
                view.submittedAt ? dateOf(view.submittedAt) : '',
              ),
            )}
        <dl className="giving-verification__details">
          {rows
            .filter(([, value]) => value)
            .map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
        </dl>
        <ul className="giving-verification__documents">
          {sent.map(({ kind, document: d }) => (
            <li key={kind}>
              {COPY.uploaded(
                COPY.documentKinds[kind],
                documentSize(d.sizeBytes),
                dateOf(d.uploadedAt),
              )}
            </li>
          ))}
        </ul>
      </div>
    );
  }

  return (
    <div className="giving-verification">
      {standing(COPY.pendingTitle, COPY.pendingBody(organisation.name))}
      {view.state === 'more_needed' && (
        <Slip tone="unsure" title={COPY.moreTitle} live="none">
          <p>{COPY.moreLead}</p>
          {view.staffNote && <p>{view.staffNote}</p>}
        </Slip>
      )}
      <VerificationForm
        organisation={organisation}
        view={view}
        onView={setView}
        onSent={(next) => {
          setView(next);
          onChange({ ...organisation, verification: next.state });
        }}
      />
    </div>
  );
}
