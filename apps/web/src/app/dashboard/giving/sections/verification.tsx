'use client';
import Link from 'next/link';
import { useEffect, useRef, useState, type Ref } from 'react';
import type { GivingVerificationView } from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { Skeleton, Slip } from '@tipme/ui';
import { LoadFailed } from '@/components/dashboard/load-failed';
import { DocumentPreview } from '@/components/giving/document-preview';
import { dateOf } from '@/lib/lagos-time';
import { loadGivingVerification } from '@/lib/giving/setup-api';
import { documentSize, latestDocument } from '@/lib/giving/get-ready';
import { useDocumentBlobs } from '@/lib/giving/use-document-blobs';
import type { SectionProps } from '../giving-shell';
import { VerificationForm } from './verification-form';

const COPY = GIVING_COPY.setup.verification;
const SETUP = GIVING_COPY.setup;

/** With `focusRef`, the line can take focus: Send moves keyboard and screen-reader users onto it. */
function Standing({
  title,
  body,
  focusRef,
}: {
  title: string;
  body: string;
  focusRef?: Ref<HTMLParagraphElement>;
}) {
  return (
    <p
      className="business-standing"
      data-testid="giving-verification"
      ref={focusRef}
      tabIndex={focusRef ? -1 : undefined}
    >
      <strong>{title}</strong>
      <span>{body}</span>
    </p>
  );
}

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
        <Standing title={COPY.verifiedTitle} body={COPY.verifiedBody(name)} />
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
      <Standing title={COPY.pendingTitle} body={COPY.pendingBody(name)} />
      <p className="tm-hint">{COPY.ownerSends}</p>
    </div>
  );
}

/** What was sent, one preview per kind: a re-send replaces what staff look at. No Replace here. */
function SentDocuments({
  organisationId,
  documents,
  kinds,
}: {
  organisationId: string;
  documents: GivingVerificationView['documents'];
  kinds: GivingVerificationView['requiredDocuments'];
}) {
  const blobs = useDocumentBlobs(organisationId, documents);
  const sent = kinds.flatMap((kind) => {
    const document = latestDocument({ documents }, kind);
    return document ? [{ kind, document }] : [];
  });
  return (
    <div className="giving-verification__documents">
      <h3 className="sr-only">{COPY.documentsLegend}</h3>
      <div className="doc-previews">
        {sent.map(({ kind, document: d }) => (
          <DocumentPreview
            key={d.id}
            kindWords={COPY.documentKinds[kind]}
            contentType={d.contentType}
            blob={blobs.blobOf(d.id)}
            state={blobs.stateOf(d.id)}
            caption={
              blobs.nameOf(d.id)
                ? COPY.caption(blobs.nameOf(d.id)!, documentSize(d.sizeBytes))
                : COPY.captionSaved(
                    COPY.documentKinds[kind],
                    documentSize(d.sizeBytes),
                    dateOf(d.uploadedAt),
                  )
            }
            onRetry={() => blobs.retry(d.id)}
          />
        ))}
      </div>
    </div>
  );
}

function OwnerVerification({ organisation, onChange }: SectionProps) {
  const [view, setView] = useState<GivingVerificationView | null | undefined>(
    undefined,
  );
  const [attempt, setAttempt] = useState(0);
  // Send replaces the form with "TipMe is checking": focus follows, so it is heard and not lost.
  const justSent = useRef(false);
  const sentLine = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (!justSent.current || view?.state !== 'submitted') return;
    justSent.current = false;
    sentLine.current?.focus();
  }, [view]);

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
    return (
      <div className="giving-verification">
        {view.state === 'approved' ? (
          <Standing
            title={COPY.verifiedTitle}
            body={COPY.verifiedBody(organisation.name)}
          />
        ) : (
          <Standing
            title={COPY.submittedTitle}
            body={COPY.submittedBody(
              organisation.name,
              view.submittedAt ? dateOf(view.submittedAt) : '',
            )}
            focusRef={sentLine}
          />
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
        <SentDocuments
          organisationId={organisation.id}
          documents={view.documents}
          kinds={view.requiredDocuments}
        />
      </div>
    );
  }

  return (
    <div className="giving-verification">
      <Standing
        title={COPY.pendingTitle}
        body={COPY.pendingBody(organisation.name)}
      />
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
          justSent.current = true;
          setView(next);
          onChange({ ...organisation, verification: next.state });
        }}
      />
    </div>
  );
}
