'use client';
import type {
  GivingDocumentType,
  GivingOrganisationDetail,
  GivingVerificationView,
} from '@tipme/contracts';
import { GIVING_DOCUMENT_TYPES } from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { Button, InputField, StateLine, TextareaField } from '@tipme/ui';
import { LoadFailed } from '@/components/dashboard/load-failed';
import { DocumentPreview } from '@/components/giving/document-preview';
import { dateOf } from '@/lib/lagos-time';
import { documentSize, latestDocument } from '@/lib/giving/get-ready';
import { useVerificationForm } from './use-verification-form';

const COPY = GIVING_COPY.setup;
const WORDS = COPY.verification;
const ACCEPT = GIVING_DOCUMENT_TYPES.join(',');

/**
 * The details and documents an owner sends for verification (get-ready, 10 Dec). Send saves what is
 * typed first and submits only if that save worked. Never "approved", "licensed" or "regulated".
 * Its state and actions are useVerificationForm(), shared with the poster form.
 */
export function VerificationForm({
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

  const field = (
    key: keyof typeof draft,
    label: string,
    hint: string,
    maxLength: number,
  ) => ({
    id: `${id}-${key}`,
    label,
    hint,
    maxLength,
    value: draft[key],
    error: errors[key] || undefined,
    disabled: busy,
    onChange: (event: { target: { value: string } }) =>
      setDraft((d) => ({ ...d, [key]: event.target.value })),
  });

  return (
    <form
      className="business-details__form giving-verification__form"
      noValidate
      onSubmit={(event) => void onSave(event)}
    >
      <InputField
        {...field(
          'registeredName',
          WORDS.registeredName,
          WORDS.registeredNameHint,
          120,
        )}
      />
      <InputField
        {...field(
          'registrationNumber',
          WORDS.registrationNumber,
          WORDS.registrationNumberHint,
          40,
        )}
      />
      <InputField
        {...field(
          'contactPerson',
          WORDS.contactPerson,
          WORDS.contactPersonHint,
          80,
        )}
      />
      <TextareaField
        {...field(
          'authorityNote',
          WORDS.authorityNote,
          WORDS.authorityNoteHint,
          500,
        )}
      />
      <fieldset className="giving-verification__documents">
        <legend className="sr-only">{WORDS.documentsLegend}</legend>
        {(view.documents.length > 0 || Object.keys(pending).length > 0) && (
          <h3 className="sr-only">{WORDS.documentsLegend}</h3>
        )}
        <p className="tm-hint">{WORDS.documentsHint}</p>
        {view.requiredDocuments.map((kind) => {
          const latest = latestDocument(view, kind);
          const inputId = `${id}-doc-${kind}`;
          const kindWords = WORDS.documentKinds[kind];
          const picked = pending[kind];
          const pick = (
            <Button
              type="button"
              variant="secondary"
              disabled={busy}
              aria-labelledby={`${inputId}-button ${inputId}-label`}
              id={`${inputId}-button`}
              aria-invalid={Boolean(fileErrors[kind])}
              aria-describedby={
                fileErrors[kind] ? `${inputId}-error` : undefined
              }
              onClick={() => openPicker(kind)}
            >
              <svg
                viewBox="0 0 16 16"
                width="16"
                height="16"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M8 11V3M4.5 6.5 8 3l3.5 3.5M3 13h10" />
              </svg>
              {latest ? WORDS.replaceFile : WORDS.chooseFile}
            </Button>
          );
          const preview = picked ? (
            <DocumentPreview
              kindWords={kindWords}
              contentType={picked.blob.type as GivingDocumentType}
              blob={picked.blob}
              state="ready"
              caption={WORDS.caption(picked.name, documentSize(picked.size))}
            >
              {pick}
            </DocumentPreview>
          ) : latest ? (
            <DocumentPreview
              kindWords={kindWords}
              contentType={latest.contentType}
              blob={blobs.blobOf(latest.id)}
              state={blobs.stateOf(latest.id)}
              caption={
                blobs.nameOf(latest.id)
                  ? WORDS.caption(
                      blobs.nameOf(latest.id)!,
                      documentSize(latest.sizeBytes),
                    )
                  : WORDS.captionSaved(
                      kindWords,
                      documentSize(latest.sizeBytes),
                      dateOf(latest.uploadedAt),
                    )
              }
              onRetry={() => blobs.retry(latest.id)}
            >
              {pick}
            </DocumentPreview>
          ) : null;
          return (
            <div className="tm-field" key={kind}>
              <label id={`${inputId}-label`} htmlFor={inputId}>
                {WORDS.documentKinds[kind]}
              </label>
              {/* Visually hidden, never display:none; the button below opens it, as the image picker does. */}
              <input
                ref={pickerRef(kind)}
                id={inputId}
                type="file"
                className="sr-only"
                tabIndex={-1}
                aria-hidden="true"
                accept={ACCEPT}
                disabled={busy}
                aria-invalid={Boolean(fileErrors[kind])}
                aria-describedby={
                  fileErrors[kind] ? `${inputId}-error` : undefined
                }
                onChange={(event) => {
                  void upload(kind, event.target.files?.[0]);
                  event.target.value = '';
                }}
              />
              {preview ?? pick}
              {fileErrors[kind] && (
                <p
                  id={`${inputId}-error`}
                  className="tm-field-error"
                  role="alert"
                >
                  {fileErrors[kind]}
                </p>
              )}
            </div>
          );
        })}
      </fieldset>
      <div className="business-details__send">
        <div className="giving-verification__buttons">
          <Button type="submit" variant="secondary" disabled={busy}>
            {WORDS.save}
          </Button>
          <Button
            type="button"
            disabled={busy || !sendable}
            onClick={() => void send()}
          >
            {busy && line.text === WORDS.sending ? WORDS.sending : WORDS.send}
          </Button>
        </div>
        {!sendable && needed.length > 0 && (
          <p className="tm-hint">{WORDS.stillNeeded(needed.join(', '))}</p>
        )}
        <StateLine tone={line.tone}>{line.text}</StateLine>
        {rereadFailed && (
          <LoadFailed title={COPY.loadFailed} onRetry={reread} />
        )}
      </div>
    </form>
  );
}
