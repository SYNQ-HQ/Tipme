'use client';
import { useId, useRef, useState, type FormEvent } from 'react';
import type {
  GivingDocumentKind,
  GivingOrganisationDetail,
  GivingVerificationView,
} from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import {
  canSend,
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
// A file just picked: shown at once, while it is sent.
export type PendingDocument = { blob: Blob; name: string; size: number };
export type FormLine = { tone: 'error' | 'status'; text: string };
const quiet: FormLine = { tone: 'status', text: '' };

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
 * The verification form's state and actions (get-ready, 10 Dec), shared by today's form and the
 * poster's (the Giving board's G11), moved out of verification-form.tsx unchanged: Send saves what
 * is typed first and submits only if that save worked; a picked file is checked (type and size)
 * before it leaves the browser, shown at once, and sent; refusals are told in words. Never
 * "approved", "licensed" or "regulated".
 */
export function useVerificationForm({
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
  const [line, setLine] = useState<FormLine>(quiet);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<
    Partial<Record<GivingDocumentKind, PendingDocument>>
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

  /** Each document's hidden file input, kept so its button can open it. */
  const pickerRef =
    (kind: GivingDocumentKind) => (node: HTMLInputElement | null) => {
      pickers.current[kind] = node;
    };
  /** The button opens its document's file input, as the image picker does. */
  const openPicker = (kind: GivingDocumentKind) =>
    pickers.current[kind]?.click();

  return {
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
  };
}
