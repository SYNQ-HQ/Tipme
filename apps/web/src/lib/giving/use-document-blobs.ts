'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { GivingVerificationDocument } from '@tipme/contracts';
import { nextToLoad, previewBlob } from './document-preview';
import { loadGivingDocument } from './setup-api';

type Known = {
  blobs: Record<string, Blob>;
  names: Record<string, string>;
  failed: ReadonlySet<string>;
};

/**
 * The owner's saved documents as blobs for their previews (spec 2026-12-10). A blob the owner
 * just uploaded is kept and never fetched again; the others load one at a time, in display
 * order, typed by the listed type. A document that can't load is `failed` (with `retry`), never
 * left loading. Ids that are no longer listed are forgotten. File names live only in this session.
 */
export function useDocumentBlobs(
  organisationId: string,
  documents: GivingVerificationDocument[],
) {
  const [known, setKnown] = useState<Known>({
    blobs: {},
    names: {},
    failed: new Set(),
  });
  const [loading, setLoading] = useState<string | null>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // Forget what is no longer listed (a kept blob stays until the list that holds it arrives).
  useEffect(() => {
    const listed = new Set(documents.map((d) => d.id));
    // Reads the latest list; only changes state when something is forgotten.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setKnown((k) => {
      const gone = (id: string) => !listed.has(id);
      if (
        !Object.keys(k.blobs).some(gone) &&
        !Object.keys(k.names).some(gone) &&
        ![...k.failed].some(gone)
      )
        return k;
      const keep = <T>(from: Record<string, T>) =>
        Object.fromEntries(Object.entries(from).filter(([id]) => !gone(id)));
      return {
        blobs: keep(k.blobs),
        names: keep(k.names),
        failed: new Set([...k.failed].filter((id) => !gone(id))),
      };
    });
  }, [documents]);

  const next = loading
    ? null
    : nextToLoad(
        documents,
        new Set([...Object.keys(known.blobs), ...known.failed]),
      );
  useEffect(() => {
    if (!next) return;
    // The id being fetched, so the next one waits its turn.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLoading(next);
    const document = documents.find((d) => d.id === next);
    void loadGivingDocument(organisationId, next).then((result) => {
      if (!mounted.current) return;
      const blob = document ? previewBlob(result, document.contentType) : null;
      setKnown((k) =>
        blob
          ? { ...k, blobs: { ...k.blobs, [next]: blob } }
          : { ...k, failed: new Set([...k.failed, next]) },
      );
      setLoading(null);
    });
    // `documents` is read for the type only; a new list with the same next id must not refetch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [next, organisationId]);

  const blobOf = (id: string): Blob | null => known.blobs[id] ?? null;
  const stateOf = (id: string): 'loading' | 'ready' | 'failed' =>
    known.blobs[id] ? 'ready' : known.failed.has(id) ? 'failed' : 'loading';
  const nameOf = (id: string): string | undefined => known.names[id];
  const keep = useCallback((id: string, blob: Blob, name?: string) => {
    setKnown((k) => ({
      blobs: { ...k.blobs, [id]: blob },
      names: name ? { ...k.names, [id]: name } : k.names,
      failed: new Set([...k.failed].filter((f) => f !== id)),
    }));
  }, []);
  const retry = useCallback((id: string) => {
    setKnown((k) => ({
      ...k,
      failed: new Set([...k.failed].filter((f) => f !== id)),
    }));
  }, []);

  return { blobOf, stateOf, keep, nameOf, retry };
}
