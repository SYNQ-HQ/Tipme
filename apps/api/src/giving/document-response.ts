import type { GivingDocumentType } from '@tipme/contracts';
import type { Response } from 'express';

/**
 * One verification document, inline and as it was sent, never cached: the owner's route and the
 * staff open both answer through here, so the four headers can't drift apart.
 */
export function sendDocumentInline(
  response: Response,
  document: { contentType: GivingDocumentType; bytes: Buffer },
): void {
  response
    .status(200)
    .setHeader('Content-Type', document.contentType)
    .setHeader('Content-Disposition', 'inline')
    .setHeader('Cache-Control', 'private, no-store')
    .setHeader('X-Content-Type-Options', 'nosniff')
    .setHeader('Content-Security-Policy', "default-src 'none'")
    .end(document.bytes);
}
