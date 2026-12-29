'use client';
import { useSyncExternalStore } from 'react';
import type { GivingDocumentType } from '@tipme/contracts';
import { DOCUMENT_PREVIEW_COPY as COPY } from '@tipme/contracts/copy';
import { Button, Skeleton, StateLine } from '@tipme/ui';
import {
  framedPdfSrc,
  framesPdf,
  previewShape,
} from '@/lib/giving/document-preview';
import { useObjectUrl } from '@/lib/use-object-url';

const noSubscription = () => () => undefined;

/**
 * Whether this browser shows a PDF inside the page: null on the server and while hydrating, so both
 * render the same (the loading box), then read from the browser.
 */
const usePdfViewer = () =>
  useSyncExternalStore(
    noSubscription,
    () => framesPdf(navigator),
    () => null,
  );

/**
 * One verification document as a preview (spec 2026-12-10), for staff in /ops and the owner in
 * /dashboard: a photo, the browser's own PDF viewer in a frame, or a PDF card where there is none.
 * The bytes live only in an object URL while the box is on screen. The box keeps a 3:4 space and
 * the Open full size row keeps its 44 px in every state, so nothing moves when the document arrives.
 */
export function DocumentPreview({
  kindWords,
  contentType,
  blob,
  state,
  caption,
  onRetry,
  children,
}: {
  kindWords: string;
  contentType: GivingDocumentType;
  blob: Blob | null;
  state: 'loading' | 'ready' | 'failed';
  caption?: string;
  onRetry?: () => void;
  /** Shown under the caption: the owner's Replace button. */
  children?: React.ReactNode;
}) {
  const url = useObjectUrl(state === 'ready' ? blob : null);
  const viewer = usePdfViewer();
  const shape =
    state === 'ready' && url && viewer !== null
      ? previewShape(contentType, viewer)
      : null;
  const name = COPY.previewOf(kindWords);

  let box: React.ReactNode;
  if (state === 'failed')
    box = (
      <div className="doc-preview__failed">
        <StateLine tone="error">{COPY.failed}</StateLine>
        {onRetry && (
          <Button variant="secondary" onClick={onRetry}>
            {COPY.tryAgain}
          </Button>
        )}
      </div>
    );
  else if (!shape || !url) box = <Skeleton label={COPY.loading(kindWords)} />;
  else if (shape === 'image')
    box = (
      // eslint-disable-next-line @next/next/no-img-element -- a private, in-memory blob
      <img className="doc-preview__image" src={url} alt={name} />
    );
  else if (shape === 'pdf-frame')
    // Not sandboxed: Chrome's PDF viewer won't run in a sandboxed frame (spec §6.6).
    box = (
      <iframe
        className="doc-preview__frame"
        title={name}
        src={framedPdfSrc(url)}
      />
    );
  else
    box = (
      <div className="doc-preview__card">
        <h4 className="sr-only">{name}</h4>
        <p className="doc-preview__mark">{COPY.pdfCard}</p>
        <p>{COPY.noViewer}</p>
      </div>
    );

  return (
    <figure className="doc-preview">
      <div className="doc-preview__box">{box}</div>
      {shape && url ? (
        <a
          className="doc-preview__open"
          href={url}
          target="_blank"
          rel="noopener"
          aria-label={COPY.openFullSizeOf(kindWords)}
        >
          {COPY.openFullSize}
        </a>
      ) : (
        // The link's row, held empty until there is something to open, so the caption never moves.
        <span
          className="doc-preview__open doc-preview__open--held"
          aria-hidden="true"
        />
      )}
      {(caption || children) && (
        <figcaption className="doc-preview__caption">
          {caption && <span>{caption}</span>}
          {children}
        </figcaption>
      )}
    </figure>
  );
}
