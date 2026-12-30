import { useState } from 'react';
import type { GivingDocumentKind, GivingDocumentType } from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { useVerificationForm } from '@/app/dashboard/giving/sections/use-verification-form';
import { useOnline } from '@/components/use-online';
import { latestDocument, type VerificationDraft } from '@/lib/giving/get-ready';
import {
  paperLine,
  PAPERS,
  whatIsMissing,
  whyNot,
} from '@/lib/redesign-giving-start';
import { say } from '~/ui/toast';

const { tooBig: TOO_BIG, sending: SENDING } = GIVING_COPY.setup.verification;

/**
 * What an organisation sends TipMe: each field and paper with what is wrong beside it, sending it, and
 * keeping it for later.
 */
export function useCheckForm(props: Parameters<typeof useVerificationForm>[0]) {
  const { view } = props;
  const form = useVerificationForm(props);
  const { draft, busy, line } = form;
  const online = useOnline();
  // Marked once they press Send; each mark goes when its own thing is put right.
  const [asked, setAsked] = useState(false);
  const missing = asked ? whatIsMissing(view, draft) : {};
  /** What was last tried, so that a failure says which. Null: nothing left this phone. */
  const [tried, setTried] = useState<
    'send' | 'save' | GivingDocumentKind | null
  >(null);
  const failed = line.tone === 'error' ? whyNot(line.text) : '';

  const send = async () => {
    setAsked(true);
    setTried(form.sendable ? 'send' : null);
    if (form.sendable) await form.send();
  };
  const save = async () => {
    setTried('save');
    const saved = await form.onSave();
    if (saved) say('Saved');
    return saved;
  };
  const add = async (
    kind: GivingDocumentKind,
    pick: () => Promise<File | null>,
  ) => {
    const file = await pick().catch(() => {
      say('We couldn’t open that. Please try another.');
      return null;
    });
    if (!file) return;
    setTried(kind);
    if (await form.upload(kind, file)) say(`${PAPERS[kind]} added`);
  };
  const field = (key: keyof VerificationDraft) => ({
    value: draft[key],
    editable: !busy,
    problem:
      (key === 'registeredName' || key === 'contactPerson'
        ? missing[key]
        : undefined) ??
      (form.errors[key] ? 'We couldn’t read this. Check it.' : undefined),
    onChangeText: (next: string) =>
      form.setDraft((d) => ({ ...d, [key]: next })),
  });
  const papers = view.requiredDocuments.map((kind) => {
    const saved = latestDocument(view, kind);
    const picked = form.pending[kind];
    const wrong = form.fileErrors[kind];
    return {
      kind,
      title: PAPERS[kind],
      saved: Boolean(saved),
      line: picked
        ? 'Adding…'
        : saved
          ? paperLine({
              name: form.blobs.nameOf(saved.id),
              size: saved.sizeBytes,
              uploadedAt: saved.uploadedAt,
            })
          : undefined,
      type: picked
        ? (picked.blob.type as GivingDocumentType)
        : saved?.contentType,
      blob: picked?.blob ?? (saved ? form.blobs.blobOf(saved.id) : null),
      onRetry:
        saved && !picked && form.blobs.stateOf(saved.id) === 'failed'
          ? () => form.blobs.retry(saved.id)
          : undefined,
      problem: wrong
        ? wrong === TOO_BIG
          ? 'That file is over 5 MB. Choose a smaller one.'
          : wrong
        : tried === kind && failed
          ? `We couldn’t add that file. ${failed}`
          : missing[kind],
      add: (pick: () => Promise<File | null>) => void add(kind, pick),
    };
  });
  const sending = busy && line.text === SENDING;
  return {
    form,
    field,
    papers,
    failed,
    /** Something typed or added isn't right yet. */
    marked:
      Object.keys(missing).length > 0 || Object.keys(form.errors).length > 0,
    /** Which of the two buttons the failure is about; a paper says its own. */
    tried: tried === 'send' || tried === 'save' ? tried : null,
    act: {
      send: {
        label: !online
          ? 'Send when you’re back online'
          : sending
            ? 'Sending…'
            : view.state === 'more_needed'
              ? 'Send it again'
              : 'Send to TipMe',
        disabled: !online || (busy && !sending),
        busy: sending,
        go: send,
      },
      save,
    },
  };
}
