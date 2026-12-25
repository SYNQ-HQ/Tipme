import {
  createCipheriv,
  createDecipheriv,
  hkdfSync,
  randomBytes,
} from 'node:crypto';

/*
 * The new dashboard's preview ticket (owner, 13 Dec 2026; security review M1, M3). The web server
 * can't read the API's session cookie (it lives on the API's own address), so the API hands a
 * listed person a ticket for the website's own HttpOnly cookie, and the web server sends it back on
 * each dashboard page load.
 *
 * It is sealed with AES-256-GCM: opaque (no readable user id) and tamper-proof. It names the person,
 * the list entry it was issued for and when. The API answers from the list and the choice as they
 * are at that moment, and only while that same entry is live, so taking an email off the list (or
 * re-adding it) ends every ticket issued before. It lasts 30 days from issue; each dashboard visit
 * while listed issues a fresh one.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const IV_BYTES = 12;
const TAG_BYTES = 16;
const AAD = Buffer.from('tipme-dashboard-preview-ticket');
/** A ticket dated further ahead than this was not issued by us. */
const CLOCK_SKEW_MS = 5 * 60_000;

/** How long a ticket stands after it was issued (renewed on each visit while listed). */
export const DASHBOARD_PREVIEW_TICKET_MS = 30 * 86_400_000;

export interface DashboardPreviewTicket {
  entryId: string;
  userId: string;
  issuedAt: number;
}

/** Derived from AUTH_CODE_SECRET (as the referral keys are), so no new secret exists. */
const derivedKey = (authCodeSecret: string, purpose: string): Buffer =>
  Buffer.from(hkdfSync('sha256', authCodeSecret, Buffer.alloc(0), purpose, 32));

export const dashboardPreviewKey = (authCodeSecret: string): Buffer =>
  derivedKey(authCodeSecret, 'tipme-dashboard-preview-v2');

/**
 * The redesigned dashboard's trial (25 Dec 2026) seals the same facts with its own key, so neither
 * kind of ticket opens the other's dashboard: the poster's also decides public pages.
 */
export const dashboardTrialKey = (authCodeSecret: string): Buffer =>
  derivedKey(authCodeSecret, 'tipme-dashboard-trial-v1');

export function signDashboardPreviewTicket(
  key: Buffer,
  facts: DashboardPreviewTicket,
): string {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv('aes-256-gcm', key, iv).setAAD(AAD);
  const body = Buffer.concat([
    cipher.update(`${facts.entryId}|${facts.userId}|${facts.issuedAt}`),
    cipher.final(),
  ]);
  return Buffer.concat([iv, body, cipher.getAuthTag()]).toString('base64url');
}

/** The ticket's facts, or null for anything forged, altered, malformed or past its 30 days. */
export function readDashboardPreviewTicket(
  key: Buffer,
  value: string | null | undefined,
  now: number,
): DashboardPreviewTicket | null {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{40,300}$/.test(value))
    return null;
  const raw = Buffer.from(value, 'base64url');
  if (raw.length <= IV_BYTES + TAG_BYTES) return null;
  let text: string;
  try {
    const decipher = createDecipheriv(
      'aes-256-gcm',
      key,
      raw.subarray(0, IV_BYTES),
    ).setAAD(AAD);
    decipher.setAuthTag(raw.subarray(raw.length - TAG_BYTES));
    text = Buffer.concat([
      decipher.update(raw.subarray(IV_BYTES, raw.length - TAG_BYTES)),
      decipher.final(),
    ]).toString();
  } catch {
    return null;
  }
  const [entryId = '', userId = '', at = '', ...rest] = text.split('|');
  if (rest.length > 0 || !UUID.test(entryId) || !UUID.test(userId)) return null;
  if (!/^\d{1,15}$/.test(at)) return null;
  const issuedAt = Number(at);
  if (now - issuedAt > DASHBOARD_PREVIEW_TICKET_MS) return null;
  if (issuedAt - now > CLOCK_SKEW_MS) return null;
  return { entryId, userId, issuedAt };
}
