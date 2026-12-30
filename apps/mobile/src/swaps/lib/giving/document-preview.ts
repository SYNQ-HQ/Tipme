import type { GivingDocumentType } from '@tipme/contracts';
import { documentBytesMatch } from '@tipme/contracts';
import { documentProblem } from '@/lib/giving/get-ready';

export * from '@web/lib/giving/document-preview';

/**
 * The website's check of a chosen paper, step for step: its type and size, then its first bytes. A phone
 * can't cut or copy a file as a browser does, so its start is read from the whole, which is at most 5 MB by
 * then, and the file itself is what is shown.
 */
export async function checkPickedDocument(
  file: File,
): Promise<
  | { ok: true; type: GivingDocumentType; blob: Blob }
  | { ok: false; problem: 'type' | 'size' }
> {
  const problem = documentProblem(file);
  if (problem) return { ok: false, problem };
  const type = file.type as GivingDocumentType;
  const head = new Uint8Array(await file.arrayBuffer()).slice(0, 8);
  if (!documentBytesMatch(type, head)) return { ok: false, problem: 'type' };
  return { ok: true, type, blob: file };
}
