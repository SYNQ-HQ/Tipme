import { verify } from 'node:crypto';

/**
 * GitHub secret scanning (public API step 10): each report is signed with ECDSA P-256 over the exact
 * body bytes, SHA-256, DER signature in base64 (`Github-Public-Key-Signature`). The bytes must be the
 * raw body as received: JSON parsed and written again would not match. False on anything that
 * throws (a bad key, bad base64, a wrong curve), so a malformed header is simply refused.
 */
export function verifyGithubSignature(
  rawBody: Buffer,
  signatureB64: string,
  publicKeyPem: string,
): boolean {
  if (!signatureB64) return false;
  try {
    return verify(
      'sha256',
      rawBody,
      { key: publicKeyPem, dsaEncoding: 'der' },
      Buffer.from(signatureB64, 'base64'),
    );
  } catch {
    return false;
  }
}
