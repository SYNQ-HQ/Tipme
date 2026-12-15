'use client';
import Link from 'next/link';
import type { CSSProperties, ReactNode, Ref } from 'react';
import type {
  GivingOrganisationDetail,
  GivingVerificationView,
} from '@tipme/contracts';
import { GIVING_DOCUMENT_TYPES } from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { Skeleton } from '@tipme/ui';
import type { SectionHandles } from '@/app/dashboard/giving/giving-shell';
import {
  useOwnerVerification,
  useSentDocuments,
} from '@/app/dashboard/giving/sections/use-verification';
import { useVerificationForm } from '@/app/dashboard/giving/sections/use-verification-form';
import { DocumentPreview } from '@/components/giving/document-preview';
import { documentSize, latestDocument } from '@/lib/giving/get-ready';
import { dateOf } from '@/lib/lagos-time';
import { paperLean } from '@/lib/poster-giving-verification';
import {
  Failed,
  OutIcon,
  Slip,
  UploadIcon,
  WarnIcon,
} from './poster-giving-setup-parts';

// The poster Verification (the Giving board's G11, 15 Dec 2026), the body of its row under the
// Giving home's "Set up.", on the base scene. Presentation only: who sees what, the owner's read,
// the form, the file checks (type and size, before anything leaves the browser), save and send are
// today's (useOwnerVerification, useVerificationForm, useSentDocuments). Never "approved",
// "licensed" or "regulated": the words are today's.

const SETUP = GIVING_COPY.setup;
const WORDS = SETUP.verification;
const ACCEPT = GIVING_DOCUMENT_TYPES.join(',');

/** Where the organisation stands (board .gp with its bold lead), focusable after Send. */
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
      className="dpgu-p"
      data-testid="giving-verification"
      ref={focusRef}
      tabIndex={focusRef ? -1 : undefined}
    >
      <b>{title}</b> {body}
    </p>
  );
}

function Body({ children }: { children: ReactNode }) {
  return <div className="dpgu">{children}</div>;
}

export function PosterVerification(props: SectionHandles) {
  const { organisation } = props;
  const { name, status } = organisation;
  if (status === 'suspended')
    return (
      <Body>
        <Slip tone="unsure" title={WORDS.suspendedTitle}>
          <span data-testid="giving-verification">
            {WORDS.suspendedBody(name)}
          </span>
        </Slip>
      </Body>
    );
  if (status === 'verified')
    return (
      <Body>
        <Standing title={WORDS.verifiedTitle} body={WORDS.verifiedBody(name)} />
        <p className="dpgu-p">{WORDS.verifiedNext}</p>
        <div className="dpgu-btns">
          <Link
            className="dpgu-link"
            href={organisation.links.page}
            target="_blank"
          >
            {SETUP.viewPage}
            <OutIcon />
          </Link>
          <a className="dpgu-link" href="#codes">
            {WORDS.codesLink}
          </a>
        </div>
      </Body>
    );
  if (organisation.role === 'owner') return <OwnerVerification {...props} />;
  return (
    <Body>
      <Standing title={WORDS.pendingTitle} body={WORDS.pendingBody(name)} />
      <p className="dpgu-hint">{WORDS.ownerSends}</p>
    </Body>
  );
}

function OwnerVerification({ organisation, onChange }: SectionHandles) {
  const { view, setView, retry, sentLine, onSent } = useOwnerVerification(
    organisation,
    onChange,
  );
  if (view === undefined)
    return (
      <Body>
        <Skeleton label={SETUP.loading} />
      </Body>
    );
  if (view === null)
    return (
      <Body>
        <Failed title={SETUP.loadFailed} onRetry={retry} />
      </Body>
    );

  if (view.state === 'submitted' || view.state === 'approved') {
    const rows: [string, string | null][] = [
      [WORDS.registeredName, view.registeredName],
      [WORDS.registrationNumber, view.registrationNumber],
      [WORDS.contactPerson, view.contactPerson],
      [WORDS.authorityNote, view.authorityNote],
    ];
    return (
      <Body>
        {view.state === 'approved' ? (
          <Standing
            title={WORDS.verifiedTitle}
            body={WORDS.verifiedBody(organisation.name)}
          />
        ) : (
          <Standing
            title={WORDS.submittedTitle}
            body={WORDS.submittedBody(
              organisation.name,
              view.submittedAt ? dateOf(view.submittedAt) : '',
            )}
            focusRef={sentLine}
          />
        )}
        <dl className="dpgu-kv">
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
      </Body>
    );
  }

  return (
    <Body>
      {view.state === 'more_needed' && (
        <Slip
          tone="unsure"
          title={WORDS.moreTitle}
          testId="giving-verification-more"
        >
          <span>
            {WORDS.moreLead}
            {view.staffNote && <> “{view.staffNote}”</>}
          </span>
        </Slip>
      )}
      <PosterVerificationForm
        organisation={organisation}
        view={view}
        onView={setView}
        onSent={onSent}
      />
    </Body>
  );
}

/** What was sent, as papers (board .gdocs .gdoc): today's previews, one per kind, no Replace. */
function SentDocuments({
  organisationId,
  documents,
  kinds,
}: {
  organisationId: string;
  documents: GivingVerificationView['documents'];
  kinds: GivingVerificationView['requiredDocuments'];
}) {
  const { blobs, sent } = useSentDocuments(organisationId, documents, kinds);
  return (
    <div>
      <h3 className="dp-sr">{WORDS.documentsLegend}</h3>
      <div className="dpgu-docs">
        {sent.map(({ kind, document: d }, index) => (
          <div
            key={d.id}
            className="dpgu-paper"
            style={{ '--r': `${paperLean(index)}deg` } as CSSProperties}
          >
            <DocumentPreview
              kindWords={WORDS.documentKinds[kind]}
              contentType={d.contentType}
              blob={blobs.blobOf(d.id)}
              state={blobs.stateOf(d.id)}
              caption={
                blobs.nameOf(d.id)
                  ? WORDS.caption(
                      blobs.nameOf(d.id)!,
                      documentSize(d.sizeBytes),
                    )
                  : WORDS.captionSaved(
                      WORDS.documentKinds[kind],
                      documentSize(d.sizeBytes),
                      dateOf(d.uploadedAt),
                    )
              }
              onRetry={() => blobs.retry(d.id)}
            />
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * The owner's form (board .card with .gform and .gfs): the details, the documents as rows with
 * Choose a file or Replace file, Save details and Send to TipMe, and what is still needed.
 */
function PosterVerificationForm({
  organisation,
  view,
  onView,
  onSent,
}: {
  organisation: GivingOrganisationDetail;
  view: GivingVerificationView;
  onView: (next: GivingVerificationView) => void;
  onSent: (next: GivingVerificationView) => void;
}) {
  const {
    id,
    draft,
    setDraft,
    errors,
    fileErrors,
    line,
    busy,
    pending,
    blobs,
    pickerRef,
    openPicker,
    rereadFailed,
    sendable,
    needed,
    onSave,
    send,
    reread,
    upload,
  } = useVerificationForm({ organisation, view, onView, onSent });

  /** One field (board .field): the label, the box, its hint, and a refusal under it. */
  const field = (
    key: keyof typeof draft,
    label: string,
    hint: string,
    maxLength: number,
    multiline = false,
  ) => {
    const at = `${id}-${key}`;
    const error = errors[key];
    const props = {
      id: at,
      className: `dpgt-inp${multiline ? ' dpgu-ta' : ''}${error ? ' dpgu-badinp' : ''}`,
      maxLength,
      value: draft[key],
      disabled: busy,
      'aria-invalid': Boolean(error),
      'aria-describedby': `${at}-hint${error ? ` ${at}-error` : ''}`,
      onChange: (event: { target: { value: string } }) =>
        setDraft((d) => ({ ...d, [key]: event.target.value })),
    };
    return (
      <div className="dpgt-field">
        <label htmlFor={at}>{label}</label>
        {multiline ? <textarea rows={3} {...props} /> : <input {...props} />}
        <p id={`${at}-hint`} className="dpgt-hint">
          {hint}
        </p>
        {error && (
          <p id={`${at}-error`} className="dpgu-err" role="alert">
            <WarnIcon />
            {error}
          </p>
        )}
      </div>
    );
  };

  return (
    <form
      className="dpgu-card dpgu-form"
      noValidate
      onSubmit={(event) => void onSave(event)}
    >
      <p className="dpgu-p">
        <b>{WORDS.pendingTitle}</b> {WORDS.pendingBody(organisation.name)}
      </p>
      <div className="dpgt-form">
        {field(
          'registeredName',
          WORDS.registeredName,
          WORDS.registeredNameHint,
          120,
        )}
        {field(
          'registrationNumber',
          WORDS.registrationNumber,
          WORDS.registrationNumberHint,
          40,
        )}
        {field(
          'contactPerson',
          WORDS.contactPerson,
          WORDS.contactPersonHint,
          80,
        )}
        {field(
          'authorityNote',
          WORDS.authorityNote,
          WORDS.authorityNoteHint,
          500,
          true,
        )}
      </div>
      <fieldset className="dpgu-fs">
        <legend className="dp-sr">{WORDS.documentsLegend}</legend>
        <p className="dpgu-hint">{WORDS.documentsHint}</p>
        <div>
          {view.requiredDocuments.map((kind) => {
            const latest = latestDocument(view, kind);
            const picked = pending[kind];
            const inputId = `${id}-doc-${kind}`;
            const kindWords = WORDS.documentKinds[kind];
            const caption = picked
              ? WORDS.caption(picked.name, documentSize(picked.size))
              : latest
                ? blobs.nameOf(latest.id)
                  ? WORDS.caption(
                      blobs.nameOf(latest.id)!,
                      documentSize(latest.sizeBytes),
                    )
                  : WORDS.captionSaved(
                      kindWords,
                      documentSize(latest.sizeBytes),
                      dateOf(latest.uploadedAt),
                    )
                : null;
            const fileError = fileErrors[kind];
            return (
              <div className="dpgu-docrow" key={kind}>
                <span className="dpgu-doctxt">
                  <label id={`${inputId}-label`} htmlFor={inputId}>
                    {kindWords}
                  </label>
                  {caption && <small>{caption}</small>}
                </span>
                {/* Visually hidden, never display:none; the button opens it, as today's form. */}
                <input
                  ref={pickerRef(kind)}
                  id={inputId}
                  type="file"
                  className="dp-sr"
                  tabIndex={-1}
                  aria-hidden="true"
                  accept={ACCEPT}
                  disabled={busy}
                  aria-invalid={Boolean(fileError)}
                  aria-describedby={fileError ? `${inputId}-error` : undefined}
                  onChange={(event) => {
                    void upload(kind, event.target.files?.[0]);
                    event.target.value = '';
                  }}
                />
                <button
                  type="button"
                  id={`${inputId}-button`}
                  className="dp-pill dpgu-sm dpgu-pill-ghost"
                  disabled={busy}
                  aria-labelledby={`${inputId}-button ${inputId}-label`}
                  aria-describedby={fileError ? `${inputId}-error` : undefined}
                  onClick={() => openPicker(kind)}
                >
                  <UploadIcon />
                  {latest ? WORDS.replaceFile : WORDS.chooseFile}
                </button>
                {fileError && (
                  <p id={`${inputId}-error`} className="dpgu-err" role="alert">
                    <WarnIcon />
                    {fileError}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      </fieldset>
      <div className="dpgu-btns">
        <button
          type="submit"
          className="dp-pill dpgu-pill dpgu-pill-ghost"
          disabled={busy}
        >
          {WORDS.save}
        </button>
        <button
          type="button"
          className="dp-pill dpgu-pill dpgu-pill-p"
          disabled={busy || !sendable}
          onClick={() => void send()}
        >
          {busy && line.text === WORDS.sending ? WORDS.sending : WORDS.send}
        </button>
      </div>
      {!sendable && needed.length > 0 && (
        <p className="dpgu-hint">{WORDS.stillNeeded(needed.join(', '))}</p>
      )}
      <p
        className={`dpgu-status${line.tone === 'error' ? ' dpgu-bad' : ''}`}
        role={line.tone === 'error' ? 'alert' : 'status'}
      >
        {line.text}
      </p>
      {rereadFailed && <Failed title={SETUP.loadFailed} onRetry={reread} />}
    </form>
  );
}
