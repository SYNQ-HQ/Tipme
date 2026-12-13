import {
  accentValues,
  cleanThanksLine,
  studioTokens,
  thanksNeedsPro,
  type PhotoAccentFailed,
  type PhotoAccentValues,
  type StudioAccentId,
  type StudioAccentValues,
  type StudioCoverType,
  type StudioStyleId,
  type ThanksStyle,
  type TipAmounts,
  type TipAmountsRequest,
} from '@tipme/contracts';
import { coverChoices } from '../app/dashboard/studio/style-tab-model.ts';
import { modeTokens } from '../components/studio-styles/style-tokens.ts';
import { amountOptions } from './tip-amounts.ts';

// The poster Page Studio's decisions as pure functions (reference every-screen.html #/studio,
// behind the dashboard_poster switch). Relative imports only: node --test reads this file. Every
// save goes to today's endpoint with today's rules; nothing here decides what Pro includes.

/** The one route the poster Studio serves (it renders nothing on any other, cacheComponents). */
export const STUDIO_PATH = '/dashboard/studio';

type Plan = 'free' | 'pro' | undefined;

/**
 * The head's chip. The reference adds " · Pro" on Free, but Page Studio is free today (its free
 * styles), so every plan reads "Page Studio" (coordinator ruling M1, pending the owner); the Pro
 * parts carry their own lock chips.
 */
export const studioChip = (): string => 'Page Studio';

/**
 * The head's sentence (reference: "Tap your name, bio or amounts on the phone and type. It
 * changes as you go."). Free can't choose its amounts, so it is never told to tap them.
 */
export function headSentence(plan: Plan): {
  lead: string;
  em: string;
  tail: string;
} {
  return plan === 'pro'
    ? {
        lead: 'Tap your ',
        em: 'name, bio or amounts',
        tail: ' on the phone and type. It changes as you go.',
      }
    : {
        lead: 'Tap your ',
        em: 'name or bio',
        tail: ' on the phone and type. It changes as you go.',
      };
}

/** The line under the phone: what is saved live, as opposed to the draft (review I4). */
export const LIVE_LINE =
  'Name, bio, amounts and your thank-you go live as soon as you save them.';

/** The Discard dialog's second line: what it doesn't undo (review I4). */
export const DISCARD_KEEPS =
  'This only undoes style, cover and colour changes (and your blocks). Your name, bio, amounts and thank-you are already live and stay.';

/** Undo's description: it steps back through the draft only. */
export const UNDO_COVERS =
  'Undo steps back through style, cover and colour changes (and your blocks), not live saves.';

export type LiveField = PhoneField | 'amount' | 'thanks';
const SAVED_WORD: Record<LiveField, string> = {
  displayName: 'Name',
  role: 'What you do',
  bio: 'Bio',
  amount: 'Amount',
  thanks: 'Thank-you',
};
/** A live save's toast: "Name saved · live now". */
export const savedWords = (field: LiveField) =>
  `${SAVED_WORD[field]} saved · live now`;

/**
 * Text typed on the phone, at most `max` characters, counted in code points so an emoji is never
 * cut in half. One-line fields collapse every run of white space (reference focusout). With
 * `lines`, line breaks stay (a bio written in Settings' textarea): spaces and tabs collapse,
 * spaces at a line's ends go, and three or more breaks become one blank line.
 */
export function inPlaceText(raw: string, max: number, lines = false): string {
  const text = lines
    ? raw
        .replace(/\r\n?/g, '\n')
        .replace(/[^\S\n]+/g, ' ')
        .replace(/ ?\n ?/g, '\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim()
    : raw.replace(/\s+/g, ' ').trim();
  return Array.from(text).slice(0, max).join('');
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
  const text = inPlaceText(raw, LIMIT[field], field === 'bio');
  if (field === 'displayName') {
    if (!text || text === profile.displayName) return null;
    return { displayName: text };
  }
  const next = text === '' ? null : text;
  // Compared as it would be saved, so a bio Settings wrote isn't re-sent just for being left.
  const stored = profile[field];
  const was =
    stored == null
      ? null
      : inPlaceText(stored, LIMIT[field], field === 'bio') || null;
  if (next === was) return null;
  return { [field]: next };
}

/** Whole naira typed on the phone ("7,500", "₦7500"), in kobo, or null. BigInt: money. */
function typedMinor(raw: string): bigint | null {
  const digits = raw.replace(/[₦,\s]/g, '');
  return /^\d{1,6}$/.test(digits) ? BigInt(digits) * BigInt(100) : null;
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
  const min = BigInt(amounts.minMinor);
  const raised = typed < min;
  const minor = String(raised ? min : typed);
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

type PhotoAccent = PhotoAccentValues | PhotoAccentFailed | null;

/**
 * The page colour as the page draws it (light): the fill, the label set on it and the accent as
 * text. Each pair is checked for contrast where the accent is defined (Amber's label is dark; a
 * photo accent passed the same check), so the poster never sets white on a light fill.
 */
export function accentInk(
  style: StudioStyleId,
  accent: StudioAccentId | null,
  photo: PhotoAccent,
): StudioAccentValues {
  return accentValues(style, accent, 'light', photo);
}

export interface CoverSwatches {
  gradient: string | null;
  plain: string;
}

/**
 * The Gradient and Plain thumbnails from a style's light tokens: its cover's two stops (as the
 * page's gradient cover draws them) and its page colour for Plain. Tokens without the two stops
 * give null there. Classic's tokens come from classic-tokens.ts (the card passes them: that module
 * doesn't load in node --test).
 */
export function coverSwatchesFrom(t: Record<string, string>): CoverSwatches {
  const gradient =
    t.coverFrom && t.coverTo
      ? `linear-gradient(135deg, ${t.coverFrom}, ${t.coverTo})`
      : null;
  return { gradient, plain: t.bg ?? '#ffffff' };
}

/** The same for every style but Classic, from the registry's tokens and the style's derived ones. */
export function coverSwatches(
  style: StudioStyleId,
  accent: StudioAccentId | null,
  photo: PhotoAccent,
): CoverSwatches {
  return coverSwatchesFrom(
    modeTokens(style, studioTokens(style, accent, photo), 'light'),
  );
}
