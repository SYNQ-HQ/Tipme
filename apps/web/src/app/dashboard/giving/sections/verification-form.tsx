'use client';
import { useId, useRef, useState, type FormEvent } from 'react';
import type {
  GivingDocumentKind,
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
import {
  canSend,
  documentSize,
  latestDocument,
  verificationInput,
  type VerificationDraft,
} from '@/lib/giving/get-ready';
import { checkPickedDocument } from '@/lib/giving/document-preview';
import { useDocumentBlobs } from '@/lib/giving/use-document-blobs';
import {
  loadGivingVerification,
  refusalOf,
  saveGivingVerification,
  submitGivingVerification,
  uploadGivingDocument,
} from '@/lib/giving/setup-api';

const COPY = GIVING_COPY.setup;
const WORDS = COPY.verification;
const ACCEPT = GIVING_DOCUMENT_TYPES.join(',');
// A file just picked: shown at once, while it is sent.
type Pending = { blob: Blob; name: string; size: number };
type Line = { tone: 'error' | 'status'; text: string };
const quiet: Line = { tone: 'status', text: '' };

// The API's field names, with the words a refused one gets.
const FIELDS: Record<string, string> = {
  registeredName: COPY.checkFields,
  registrationNumber: COPY.checkFields,
  contactPerson: COPY.checkFields,
  authorityNote: COPY.checkFields,
};

const draftOf = (view: GivingVerificationView): VerificationDraft => ({
  registeredName: view.registeredName ?? '',
  registrationNumber: view.registrationNumber ?? '',
  contactPerson: view.contactPerson ?? '',
  authorityNote: view.authorityNote ?? '',
});

/**
 * The details and documents an owner sends for verification (get-ready, 10 Dec). Send saves what is
 * typed first and submits only if that save worked. Never "approved", "licensed" or "regulated".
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
  const id = useId();
  const [draft, setDraft] = useState(() => draftOf(view));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [fileErrors, setFileErrors] = useState<
    Partial<Record<GivingDocumentKind, string>>
  >({});
  const [line, setLine] = useState<Line>(quiet);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<
    Partial<Record<GivingDocumentKind, Pending>>
  >({});
  const blobs = useDocumentBlobs(organisation.id, view.documents);
  const pickers = useRef<Partial<Record<string, HTMLInputElement | null>>>({});
  // An upload went through but reading the form again didn't: say so, with Try again.
  const [rereadFailed, setRereadFailed] = useState(false);

  const sendable = canSend(view, draft);
  const needed = [
    ...(draft.registeredName.trim() === '' ? [WORDS.registeredName] : []),
    ...(draft.contactPerson.trim() === '' ? [WORDS.contactPerson] : []),
    ...view.missing.map((kind) => WORDS.documentKinds[kind]),
  ];

  const refuse = (result: Parameters<typeof refusalOf>[0]) => {
    const refusal = refusalOf(result, FIELDS);
    setErrors(refusal.fields);
    setLine(
      Object.keys(refusal.fields).length
        ? quiet
        : { tone: 'error', text: refusal.form },
    );
  };

  const save = async (): Promise<GivingVerificationView | null> => {
    const result = await saveGivingVerification(
      organisation.id,
      verificationInput(draft),
    );
    if (result.ok) return result.data;
    refuse(result);
    return null;
  };

  const onSave = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setErrors({});
    setLine(quiet);
    const saved = await save();
    setBusy(false);
    if (!saved) return;
    onView(saved);
    setLine({ tone: 'status', text: COPY.saved });
  };

  const send = async () => {
    if (busy || !sendable) return;
    setBusy(true);
    setErrors({});
    setLine({ tone: 'status', text: WORDS.sending });
    const saved = await save();
    if (!saved) return setBusy(false);
    const result = await submitGivingVerification(organisation.id);
    setBusy(false);
    if (result.ok) onSent(result.data);
    else {
      onView(saved);
      refuse(result);
    }
  };

  const reread = async () => {
    const again = await loadGivingVerification(organisation.id);
    setRereadFailed(!again.ok);
    if (again.ok) onView(again.data);
  };

  const upload = async (kind: GivingDocumentKind, file: File | undefined) => {
    if (!file || busy) return;
    const checked = await checkPickedDocument(file);
    if (!checked.ok) {
      setFileErrors((e) => ({
        ...e,
        [kind]: checked.problem === 'type' ? WORDS.wrongType : WORDS.tooBig,
      }));
      return;
    }
    setFileErrors((e) => ({ ...e, [kind]: '' }));
    setBusy(true);
    setLine({ tone: 'status', text: WORDS.uploading });
    setPending((p) => ({
      ...p,
      [kind]: { blob: checked.blob, name: file.name, size: file.size },
    }));
    const sent = await uploadGivingDocument(organisation.id, kind, file);
    if (sent.ok) {
      // Kept before the form is read again, so the saved document shows without a second fetch.
      blobs.keep(sent.data.documentId, checked.blob, file.name);
      await reread();
    }
    // Sent or not, the pending one goes: the saved one shows (the failed one never does).
    setPending((p) => {
      const rest = { ...p };
      delete rest[kind];
      return rest;
    });
    if (!sent.ok) {
      setBusy(false);
      return refuse(sent);
    }
    setBusy(false);
    setLine(quiet);
  };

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
              onClick={() => pickers.current[kind]?.click()}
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
                ref={(node) => {
                  pickers.current[kind] = node;
                }}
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
