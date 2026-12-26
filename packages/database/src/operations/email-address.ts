import { domainToASCII } from 'node:url';
import { sql, type SQL } from 'drizzle-orm';
import { users } from '../schema.js';

const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;

/** "t•••@example.com": enough to recognise, never the whole address. */
export const maskEmail = (email: string) => {
  const [local = '', domain = ''] = email.split('@');
  return `${local.slice(0, 1)}•••@${domain}`;
};

/** Of a long domain, its end is shown: it says whose it is, and fits a line on a phone. */
const DOMAIN_SHOWN = 32;

/** `maskEmail` for a sentence in an email, where a domain can be too long to show whole. */
export const maskEmailInWords = (email: string) => {
  const [name = '', domain = ''] = maskEmail(email).split('@');
  return domain.length > DOMAIN_SHOWN
    ? `${name}@…${domain.slice(-DOMAIN_SHOWN)}`
    : `${name}@${domain}`;
};

export const normaliseEmail = (raw: string): string | null => {
  const email = raw.trim().toLowerCase();
  return email.length <= 254 && EMAIL.test(email) ? email : null;
};

const GOOGLE_DOMAINS: ReadonlySet<string> = new Set([
  'gmail.com',
  'googlemail.com',
]);

/**
 * The mailbox behind an address: lower case, no `+tag`, and for Google no dots and one domain (the
 * two domains are one mailbox). Used to tell whether two staff accounts are one person, and (through
 * mailboxKey) to count email codes per inbox. A comparison key only: mail still goes to the address
 * as given, and no address is rejected because of it.
 */
export function normaliseStaffEmail(email: string): string {
  const lowered = email.trim().toLowerCase().replace(/\.+$/, '');
  const at = lowered.lastIndexOf('@');
  if (at < 0) return lowered;
  const domain = lowered.slice(at + 1);
  const local = lowered.slice(0, at).split('+')[0] || lowered.slice(0, at);
  return GOOGLE_DOMAINS.has(domain)
    ? `${local.replaceAll('.', '')}@gmail.com`
    : `${local}@${domain}`;
}

/**
 * The key email codes are counted under, so one inbox written several ways shares one hourly
 * allowance. normaliseStaffEmail, after NFKC (full-width letters become plain ones) and the domain in
 * its ASCII form (`bücher.de` and `xn--bcher-kva.de` are one domain). A key only, like
 * normaliseStaffEmail: it never rejects or rewrites the address the code is sent to.
 */
export function mailboxKey(email: string): string {
  const folded = email.normalize('NFKC').trim().toLowerCase();
  const at = folded.lastIndexOf('@');
  if (at < 0) return normaliseStaffEmail(folded);
  const domain = folded.slice(at + 1).replace(/\.+$/, '');
  // domainToASCII answers '' for a domain with no ASCII form; such a domain keeps its own spelling.
  const ascii = domainToASCII(domain) || domain;
  return normaliseStaffEmail(`${folded.slice(0, at)}@${ascii}`);
}

/**
 * The value for users.email_changed_at when `email` is being written. Every write of a sign-in
 * address uses this: confirming the address already proven on the account is not a change.
 */
export const emailChangedAtFor = (email: string, now: Date): SQL<Date> =>
  sql<Date>`CASE WHEN lower(${users.email}) = ${email.toLowerCase()} AND ${users.emailVerifiedAt} IS NOT NULL
    THEN ${users.emailChangedAt} ELSE ${now.toISOString()}::timestamptz END`;
