'use client';
import { useEffect, useRef, useState } from 'react';
import type {
  GivingOrganisationDetail,
  GivingVerificationView,
} from '@tipme/contracts';
import { latestDocument } from '@/lib/giving/get-ready';
import { loadGivingVerification } from '@/lib/giving/setup-api';
import { useDocumentBlobs } from '@/lib/giving/use-document-blobs';

/**
 * The owner's verification read (get-ready, 10 Dec), shared by today's Verification section and the
 * poster's (the Giving board's G11), moved out of verification.tsx unchanged: only the owner reads
 * the verification API; a failed read is null with Try again; Send moves focus onto the line that
 * says TipMe is checking, so it is heard and not lost.
 */
export function useOwnerVerification(
  organisation: GivingOrganisationDetail,
  onChange: (next: GivingOrganisationDetail) => void,
) {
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

  /** Try again after a failed read. */
  const retry = async () => setAttempt((n) => n + 1);

  /** The form was sent: the organisation's verification moves with it, everywhere on the page. */
  const onSent = (next: GivingVerificationView) => {
    justSent.current = true;
    setView(next);
    onChange({ ...organisation, verification: next.state });
  };

  return { view, setView, retry, sentLine, onSent };
}

/** What was sent, one document per kind (a re-send replaces what staff look at), with its preview. */
export function useSentDocuments(
  organisationId: string,
  documents: GivingVerificationView['documents'],
  kinds: GivingVerificationView['requiredDocuments'],
) {
  const blobs = useDocumentBlobs(organisationId, documents);
  const sent = kinds.flatMap((kind) => {
    const document = latestDocument({ documents }, kind);
    return document ? [{ kind, document }] : [];
  });
  return { blobs, sent };
}
