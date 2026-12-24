// The redesigned Settings' decisions and words (approved on the review board, 24 Dec 2026). Pure, so
// unit tested. Relative imports (and workspace packages) only: node --test reads this file.
import {
  FREE_CAMPAIGN_LIMIT,
  FREE_LINK_LIMIT,
  PRO_CAMPAIGN_LIMIT,
  PRO_LINK_LIMIT,
  STUDIO_FREE_STYLES,
  STUDIO_STYLE_IDS,
} from '@tipme/contracts';
import type { PlanRates } from './redesign-pro.ts';

/** The eight parts, in order. Each id is the hash that opens it; the first seven are today's. */
export const SETTINGS = [
  { id: 'page', title: 'My page' },
  { id: 'yours', title: 'Your thank-you' },
  { id: 'paid', title: 'Bank account' },
  { id: 'notifications', title: 'Notifications' },
  { id: 'security', title: 'Sign-in and security' },
  { id: 'plan', title: 'Plan' },
  { id: 'device', title: 'This device' },
  { id: 'data', title: 'Your data' },
] as const;
export type SettingsId = (typeof SETTINGS)[number]['id'];

/** The small jobs that open in a sheet. */
export type SettingsSheet =
  'about' | 'links' | 'amounts' | 'username' | 'photo' | 'email' | 'recovery';

/** Where the links other pages and emails already use lead: a part, and the sheet they meant. */
const PARTS: Record<string, [SettingsId, SettingsSheet?]> = {
  'page-studio': ['page'],
  cover: ['page'],
  photo: ['page', 'photo'],
  handle: ['page', 'username'],
  links: ['page', 'links'],
  'tip-amounts': ['page', 'amounts'],
  thanks: ['yours'],
  'already-yours': ['yours'],
  payments: ['paid'],
  'get-paid': ['paid'],
  emails: ['notifications'],
  popups: ['notifications'],
  'this-device': ['device'],
  contact: ['security', 'email'],
  recovery: ['security', 'recovery'],
  'connected-apps': ['security'],
  pro: ['plan'],
};

/** The part a hash opens; null for none (the list on a phone) or one nobody knows. */
export function placeOf(hash: string): {
  part: SettingsId | null;
  sheet: SettingsSheet | null;
} {
  const id = hash.replace(/^#/, '');
  const own = SETTINGS.find((part) => part.id === id);
  if (own) return { part: own.id, sheet: null };
  const [part, sheet] = Object.hasOwn(PARTS, id) ? PARTS[id]! : [null];
  return { part, sheet: sheet ?? null };
}

export const titleOf = (id: SettingsId) =>
  SETTINGS.find((part) => part.id === id)!.title;

/** A link as a person types it ("instagram.com/ada"), made whole. */
export function wholeLink(typed: string): string {
  const text = typed.trim();
  return text === '' || /^[a-z][a-z0-9+.-]*:/i.test(text)
    ? text
    : `https://${text}`;
}

/** An address as a row shows it. */
export const bareLink = (url: string) =>
  url.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '');

/** "4 of 6 emails on, sound off". */
export function alertsLine(
  emails: readonly boolean[],
  soundOn: boolean,
): string {
  const on = emails.filter(Boolean).length;
  return `${on} of ${emails.length} emails on, sound ${soundOn ? 'on' : 'off'}`;
}

/** Free and Pro side by side. The rates are the live ones, left out while they aren't known. */
export function sideBySide(input: {
  /** As shown, "₦3,000"; null while Pro has no price. */
  price: string | null;
  rates: PlanRates | null;
  /** What is left of the sample tip on each, as shown. */
  kept: { label: string; free: string; pro: string } | null;
}): { what: string; free: string; pro: string }[] {
  const rows: { what: string; free: string; pro: string }[] = [];
  if (input.price) rows.push({ what: 'A month', free: '₦0', pro: input.price });
  if (input.rates)
    rows.push({
      what: 'TipMe keeps',
      free: `${input.rates.freePercent}%`,
      pro: `${input.rates.proPercent}%`,
    });
  if (input.kept)
    rows.push({
      what: input.kept.label,
      free: input.kept.free,
      pro: input.kept.pro,
    });
  rows.push(
    {
      what: 'Links on your page',
      free: String(FREE_LINK_LIMIT),
      pro: String(PRO_LINK_LIMIT),
    },
    {
      what: 'Page styles',
      free: String(STUDIO_FREE_STYLES.length),
      pro: String(STUDIO_STYLE_IDS.length),
    },
    {
      what: 'Running campaigns',
      free: String(FREE_CAMPAIGN_LIMIT),
      pro: String(PRO_CAMPAIGN_LIMIT),
    },
    { what: 'Your own tip amounts', free: 'No', pro: 'Yes' },
  );
  return rows;
}

/** What a page looks like the day it moves to Free. Nothing here is deleted. */
export function onFreeAgain(input: {
  rates: PlanRates | null;
  /** The standard amounts, as shown. */
  amounts: string;
}): { what: string; then: string }[] {
  return [
    ...(input.rates
      ? [
          {
            what: 'Fee',
            then: `${input.rates.freePercent}% of each tip, not ${input.rates.proPercent}%`,
          },
        ]
      : []),
    { what: 'Page style', then: 'Classic, if yours is a Pro style' },
    { what: 'Blocks', then: 'Only text and quotes show' },
    { what: 'Links', then: `The first ${FREE_LINK_LIMIT} show` },
    { what: 'Tip amounts', then: input.amounts },
    { what: 'QR code', then: 'Back to the free look' },
    { what: 'Thank-you', then: 'Your message stays, on the Paper card' },
  ];
}
