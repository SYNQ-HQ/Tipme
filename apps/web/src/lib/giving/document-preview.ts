import {
  documentBytesMatch,
  GIVING_DOCUMENT_KINDS,
  type GivingDocumentKind,
  type GivingDocumentType,
  type GivingVerificationDocument,
  type OpsGivingContact,
} from '@tipme/contracts';
import type { FileResult, SessionResult } from '../session-client.ts';
import { documentProblem, latestDocument } from './get-ready.ts';

// Document previews (spec 2026-12-10): which shape a document shows in, whether a fetched file is
// safe to show, and the order staff's Reveal details opens things in. Pure, so it runs in node.

export type PreviewShape = 'image' | 'pdf-frame' | 'pdf-card';

/**
 * Whether this browser shows a PDF inside the page. Safari says it has a viewer, but it applies this
 * page's own "never in a frame" rule to the frame too and leaves it blank, so there the card with
 * Open full size shows instead.
 */
export const framesPdf = (browser: {
  pdfViewerEnabled?: boolean;
  vendor: string;
}): boolean =>
  browser.pdfViewerEnabled === true &&
  browser.vendor !== 'Apple Computer, Inc.';

/** Photos always show; a PDF shows in a frame only where the browser has its own viewer. */
export function previewShape(
  type: GivingDocumentType,
  pdfViewerEnabled: boolean | undefined,
): PreviewShape {
  if (type !== 'application/pdf') return 'image';
  return pdfViewerEnabled === true ? 'pdf-frame' : 'pdf-card';
}

/** The browser's viewer without its own toolbar and side panel, fitted to the box's width. */
export const framedPdfSrc = (url: string): string =>
  `${url}#toolbar=0&navpanes=0&view=FitH`;

/**
 * The blob to preview, typed by the document's listed type and never by the response: a
 * response that says anything else fails the preview.
 */
export function previewBlob(
  result: FileResult,
  expected: GivingDocumentType,
): Blob | null {
  if (!result.ok) return null;
  const answered = result.contentType.split(';')[0]?.trim().toLowerCase();
  if (answered !== expected) return null;
  return new Blob([result.blob], { type: expected });
}

/** A file the owner picked: its type and size, then its first bytes, before anything shows. */
export async function checkPickedDocument(
  file: File,
): Promise<
  | { ok: true; type: GivingDocumentType; blob: Blob }
  | { ok: false; problem: 'type' | 'size' }
> {
  const problem = documentProblem(file);
  if (problem) return { ok: false, problem };
  const type = file.type as GivingDocumentType;
  const head = new Uint8Array(await file.slice(0, 8).arrayBuffer());
  if (!documentBytesMatch(type, head)) return { ok: false, problem: 'type' };
  return { ok: true, type, blob: new Blob([file], { type }) };
}

/** The latest document of each kind that has one, in the fixed kind order. */
export function documentsToShow(
  documents: GivingVerificationDocument[],
): { kind: GivingDocumentKind; document: GivingVerificationDocument }[] {
  const shown: {
    kind: GivingDocumentKind;
    document: GivingVerificationDocument;
  }[] = [];
  for (const kind of GIVING_DOCUMENT_KINDS) {
    const document = latestDocument({ documents }, kind);
    if (document) shown.push({ kind, document });
  }
  return shown;
}

/** The next document to fetch a preview for: the first shown one (display order) not yet known. */
export function nextToLoad(
  documents: GivingVerificationDocument[],
  known: ReadonlySet<string>,
): string | null {
  for (const { document } of documentsToShow(documents))
    if (!known.has(document.id)) return document.id;
  return null;
}

/**
 * Staff's Reveal details: the contact first, then each document one after another (never in
 * parallel, so only one code prompt can show). A refused reveal opens nothing. A failed open is
 * reported through `onDocument` and doesn't stop the rest, except FRESH_CODE_REQUIRED: the code
 * prompt was cancelled, so the rest are reported with it unopened (each has Try again) rather than
 * prompting again for each.
 */
export async function revealDetails(
  deps: {
    reveal: (reason: string) => Promise<SessionResult<OpsGivingContact>>;
    open: (documentId: string, reason: string) => Promise<FileResult>;
  },
  documents: GivingVerificationDocument[],
  reason: string,
  onDocument: (documentId: string, result: FileResult) => void,
): Promise<SessionResult<OpsGivingContact>> {
  const revealed = await deps.reveal(reason);
  if (!revealed.ok) return revealed;
  let cancelled: FileResult | null = null;
  for (const document of documents) {
    const result: FileResult =
      cancelled ?? (await deps.open(document.id, reason));
    if (!result.ok && result.code === 'FRESH_CODE_REQUIRED') cancelled = result;
    onDocument(document.id, result);
  }
  return revealed;
}
