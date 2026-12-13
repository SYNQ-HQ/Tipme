import { createHmac, hkdfSync, timingSafeEqual } from 'node:crypto';

/*
 * The new dashboard's preview ticket (owner, 13 Dec 2026). The web server can't read the API's
 * session cookie (it lives on the API's own address), so the API hands a listed person
 * `base64url(userId).base64url(hmac)`; the web keeps it in its own cookie and sends it back on each
 * dashboard page load. It only names the person: the API answers from the list and their choice as
 * they are at that moment, so taking an email off the list ends the preview on the next load.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Derived from AUTH_CODE_SECRET (as the referral keys are), so no new secret exists. */
export function dashboardPreviewKey(authCodeSecret: string): Buffer {
  return Buffer.from(
    hkdfSync(
      'sha256',
      authCodeSecret,
      Buffer.alloc(0),
      'tipme-dashboard-preview',
      32,
    ),
  );
}

const mac = (key: Buffer, body: string) =>
  createHmac('sha256', key).update(body).digest();

export function signDashboardPreviewTicket(
  key: Buffer,
  userId: string,
): string {
  const body = Buffer.from(userId).toString('base64url');
  return `${body}.${mac(key, body).toString('base64url')}`;
}

/** The person a ticket names, or null for anything unsigned, altered or malformed. */
export function readDashboardPreviewTicket(
  key: Buffer,
  value: string | null | undefined,
): string | null {
  if (typeof value !== 'string' || value.length > 200) return null;
  const [body, signature, ...rest] = value.split('.');
  if (!body || !signature || rest.length > 0) return null;
  const expected = mac(key, body);
  const given = Buffer.from(signature, 'base64url');
  if (given.length !== expected.length || !timingSafeEqual(given, expected))
    return null;
  const userId = Buffer.from(body, 'base64url').toString();
  return UUID.test(userId) ? userId : null;
}
