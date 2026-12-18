/*
 * Ops → Referrals in words (spec 2026-12-08-referral-links-design §8): flags, bases and stages as
 * staff read them, the BRM date range, and every refusal the referral routes give. Imports only
 * the shared admin words and the shared day length, so the rules can be tested alone.
 */
import { DAY_MS } from '@tipme/contracts';
import { refusalWords } from './ops-answers.ts';

/** Why a referral was flagged. A flag never blocks anyone; it asks staff to look closer. */
export const FLAG_WORDS: Record<string, string> = {
  same_browser: 'Same browser as the referrer',
  same_device: 'Same device',
  same_bank: 'Same bank account as the referrer',
  burst: 'Many sign-ups from one device in a day',
  device_collision: 'One device opened two codes',
  refunded_after_qualify: 'Refunded or disputed after qualifying',
  mark_reused: 'A device mark credited before',
  joined_business: 'Joined a business already verified',
};

/** How the referral was decided at sign-up (cookie, else device mark, else typed code). */
export const BASIS_WORDS: Record<string, string> = {
  cookie: 'Link opened',
  device: 'Device recognised',
  typed: 'Code typed',
};

export const STAGE_WORDS: Record<string, string> = {
  signed_up: 'Signed up',
  page_live: 'Page live',
  first_tip: 'First tip',
  qualified: 'Qualified',
};

/** What staff asked for, so a bare "not found" can say what wasn't there. */
export type ReferralAsk =
  | 'make'
  | 'end'
  | 'code'
  | 'off'
  | 'clear'
  | 'exclude'
  | 'reassign'
  | 'referrer'
  | 'settings'
  | 'range';

const NOT_FOUND: Record<ReferralAsk, string> = {
  make: 'No account has that email address. It must be an address its owner has confirmed. Nothing changed.',
  end: 'This account has no open BRM period. Nothing changed.',
  code: 'We couldn’t find that account. Nothing changed.',
  off: 'We couldn’t find that any more. Reload the page; nothing changed.',
  clear: 'We couldn’t find that any more. Reload the page; nothing changed.',
  exclude: 'We couldn’t find that any more. Reload the page; nothing changed.',
  reassign:
    'No live code matches that. Check it and try again. Nothing changed.',
  referrer: 'No account has that id.',
  settings: 'We couldn’t find the rule. Reload the page; nothing changed.',
  range: 'We couldn’t find that. Reload the page.',
};

const INVALID: Partial<Record<ReferralAsk, string>> = {
  make: 'Check the email address, the name (1 to 80 characters) and the start date. Nothing changed.',
  end: 'The end date can’t be before the period started. Nothing changed.',
  code: 'A code is 4 to 20 letters, digits or hyphens. Nothing changed.',
  reassign:
    'That code is the referred account’s own or already its referrer’s, or the referral is excluded. Nothing changed.',
  exclude: 'This referral is already excluded. Nothing changed.',
  settings:
    'Tips 1 to 50, a total of up to ₦1,000,000 and 1 to 365 days, with a reason of at least 10 characters. Nothing changed.',
  referrer: 'That isn’t an account id. Copy it from People.',
  range: 'Pick a From day on or before To, and at most a year apart.',
};

/** The plain-language refusal for a referral call; the shared admin words for anything else. */
export function referralRefusal(
  answer: { status: number; code: string; message?: string },
  ask: ReferralAsk,
): string {
  if (answer.code === 'NOT_FOUND') return NOT_FOUND[ask];
  if (answer.code === 'VALIDATION_FAILED' && INVALID[ask]) return INVALID[ask];
  return refusalWords(answer);
}

/** The Lagos calendar day of an instant, as 2026-12-09. */
const lagosDay = (at: Date) =>
  at.toLocaleDateString('en-CA', { timeZone: 'Africa/Lagos' });
const addDays = (day: string, days: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + days * DAY_MS)
    .toISOString()
    .slice(0, 10);

/** The last `days` Lagos days, today included, as the range form shows them (both ends counted). */
export function lastDays(
  days: number,
  now: Date = new Date(),
): { from: string; to: string } {
  const to = lagosDay(now);
  return { from: addDays(to, 1 - days), to };
}

/** The query for a range shown with both ends counted: the API counts up to, not including, `to`. */
export const rangeQuery = (range: { from: string; to: string }) =>
  `?from=${range.from}&to=${addDays(range.to, 1)}`;

/** Whole naira as staff type it ("2,000", "₦ 1500") in minor units; null if it isn't one. */
export function nairaInput(text: string): number | null {
  const clean = text.replace(/[₦,\s]/g, '');
  if (!/^(0|[1-9][0-9]{0,6})$/.test(clean)) return null;
  const minor = Number(clean) * 100;
  return minor <= 100_000_000 ? minor : null;
}
