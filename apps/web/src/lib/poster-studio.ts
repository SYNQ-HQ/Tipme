import {
  cleanThanksLine,
  thanksNeedsPro,
  type StudioCoverType,
  type StudioStyleId,
  type ThanksStyle,
  type TipAmounts,
  type TipAmountsRequest,
} from '@tipme/contracts';
import { coverChoices } from '../app/dashboard/studio/style-tab-model.ts';
import { amountOptions } from './tip-amounts.ts';

// The poster Page Studio's decisions as pure functions (reference every-screen.html #/studio,
// behind the dashboard_poster switch). Relative imports only: node --test reads this file. Every
// save goes to today's endpoint with today's rules; nothing here decides what Pro includes.

/** The one route the poster Studio serves (it renders nothing on any other, cacheComponents). */
export const STUDIO_PATH = '/dashboard/studio';

type Plan = 'free' | 'pro' | undefined;

/** The head's chip (reference SCREENS.studio: 'Page Studio' + (pro ? '' : ' · Pro')). */
export const studioChip = (plan: Plan) =>
  plan === 'pro' ? 'Page Studio' : 'Page Studio · Pro';

/**
 * Text typed on the phone (reference focusout: `replace(/\s+/g, ' ').trim()`, then sliced), at
 * most `max` characters, counted in code points so an emoji is never cut in half.
 */
export function inPlaceText(raw: string, max: number): string {
  return Array.from(raw.replace(/\s+/g, ' ').trim()).slice(0, max).join('');
}

/** The profile's limits (profilePatchSchema): name 60, what you do 60, bio 280. */
const LIMIT = { displayName: 60, role: 60, bio: 280 } as const;
export type PhoneField = keyof typeof LIMIT;

/**
 * The PATCH /v1/me/profile body for one field typed on the phone, or null when there is nothing
 * to save. An emptied name keeps the last one (the name is required); an emptied "what you do" or
 * bio clears it.
 */
export function profileEdit(
  field: PhoneField,
  raw: string,
  profile: { displayName: string; role: string | null; bio: string | null },
): Partial<Record<PhoneField, string | null>> | null {
  const text = inPlaceText(raw, LIMIT[field]);
  if (field === 'displayName') {
    if (!text || text === profile.displayName) return null;
    return { displayName: text };
  }
  const next = text === '' ? null : text;
  if (next === (profile[field] ?? null)) return null;
  return { [field]: next };
}

/** Whole naira typed on the phone ("7,500", "₦7500"), in kobo, or null. */
function typedMinor(raw: string): number | null {
  const digits = raw.replace(/[₦,\s]/g, '');
  return /^\d{1,6}$/.test(digits) ? Number(digits) * 100 : null;
}

export type PresetEdit =
  | { kind: 'keep'; raised: boolean }
  | { kind: 'save'; raised: boolean; body: TipAmountsRequest };

/**
 * One amount typed on the phone (reference: "amounts under the smallest tip are raised with a
 * toast"): the PUT /v1/me/tip-amounts body with that amount in its place and the same minimum.
 * A chosen start is kept while it is still offered and cleared (null) when it is not; a page that
 * never chose one sends none, so the server keeps none (as Settings does).
 */
export function presetEdit(
  raw: string,
  index: number,
  amounts: TipAmounts,
): PresetEdit {
  const typed = typedMinor(raw);
  const current = amounts.presetsMinor[index];
  if (typed === null || current === undefined)
    return { kind: 'keep', raised: false };
  const min = Number(amounts.minMinor);
  const raised = typed < min;
  const minor = String(Math.max(typed, min));
  if (minor === current) return { kind: 'keep', raised };
  const presetsMinor = amounts.presetsMinor.map((m, i) =>
    i === index ? minor : m,
  );
  const body: TipAmountsRequest = { presetsMinor, minMinor: amounts.minMinor };
  if (amounts.startMinor !== undefined)
    body.startMinor = presetsMinor.includes(amounts.startMinor)
      ? amounts.startMinor
      : null;
  return { kind: 'save', raised, body };
}

/** The amount the phone highlights: where the tip form starts (today's tip-amounts rule). */
export function startIndex(amounts: TipAmounts): number {
  const start = amountOptions(amounts).defaultMinor;
  return start === null ? -1 : amounts.presetsMinor.indexOf(String(start));
}

/** Whether a thank-you card style is Pro-only on this plan (thanksNeedsPro: all but Paper). */
export const thanksLocked = (plan: Plan, style: ThanksStyle) =>
  plan !== 'pro' && thanksNeedsPro({ style });

/**
 * The PUT /v1/me/thanks body: the line on Free, and the card style and signature on Pro
 * (Settings' Make it yours sends the same). An empty line clears it.
 */
export function thanksBody(
  plan: Plan,
  line: string,
  style: ThanksStyle,
  signed: boolean,
): { line: string | null; style?: ThanksStyle; signed?: boolean } {
  const cleaned = cleanThanksLine(line);
  const body = { line: cleaned === '' ? null : cleaned };
  return plan === 'pro' ? { ...body, style, signed } : body;
}

/** The Cover card's thumbnails: the style's own cover types, in its order, with today's names. */
export function coverThumbs(
  style: StudioStyleId,
): { value: StudioCoverType; label: string }[] {
  return coverChoices(style);
}
