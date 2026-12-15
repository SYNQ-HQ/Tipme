import {
  COVER_ANIMATIONS,
  STUDIO_PAGE_COLOURS,
  STUDIO_PAGE_COLOUR_IDS,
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
  type CoverDesignChoice,
  type MyProfile,
  type ThanksStyle,
  type TipAmounts,
  type TipAmountsRequest,
} from '@tipme/contracts';
import {
  accentChoices,
  coverChoices,
  type AccentChoice,
} from '../app/dashboard/studio/style-tab-model.ts';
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

/** The reference's .ph is 350 wide with a 12px bezel each side: its screen is 326. */
export const POSTER_SCREEN_MAX = 326;
const POSTER_SCREEN_MIN = 240;
/** A phone's shape (owner, 13 Dec: "a real phone"): 9:19.5, as today's tall phones. */
const PHONE_RATIO = 19.5 / 9;

/**
 * The phone's screen for the room the column has (CSS px, bezel excluded): as wide as the
 * reference's phone allows, never under a small phone's page, in a phone's shape, in whole
 * pixels. The page is drawn at exactly this size, unscaled, so its text stays sharp.
 */
export function posterScreen(room: number): { w: number; h: number } {
  const w = Math.max(
    POSTER_SCREEN_MIN,
    Math.min(POSTER_SCREEN_MAX, Math.floor(room)),
  );
  return { w, h: Math.round(w * PHONE_RATIO) };
}

/**
 * The Page colour card's swatches (owner, 13 Dec): the reference's five (purple, black, pine,
 * ember, magenta) first, then today's eight and "From your photo" (Pro), as the Style tab gives
 * them. On a style whose own colour is TipMe purple (Classic, Creator) the purple swatch is that
 * own colour (no accent), so there is one purple. The five are free.
 */
export function pageColourChoices(
  style: StudioStyleId,
  plan: Plan,
  hasAvatar: boolean,
): AccentChoice[] {
  const today = accentChoices(style, plan ?? 'free', hasAvatar);
  const own = today.find((c) => c.value === null);
  const five: AccentChoice[] = STUDIO_PAGE_COLOUR_IDS.map((id) =>
    id === 'purple' && own
      ? own
      : {
          value: id,
          name: STUDIO_PAGE_COLOURS[id].name,
          fill: STUDIO_PAGE_COLOURS[id].light.fill,
          disabled: false,
        },
  );
  return [...five, ...today.filter((c) => c.value !== null)];
}

/**
 * The reference's eight sample covers (every-screen.html COVERS), each today's cover design of
 * the same name: Night is Dark (TipMe's near-black design), Rising hearts takes Rose (the
 * reference's pink on plum). None is Pro today.
 */
export const REFERENCE_COVERS: readonly {
  name: string;
  design: string;
  colour: string | null;
}[] = [
  { name: 'Night', design: 'dark', colour: null },
  { name: 'Rising hearts', design: 'rising', colour: 'rose' },
  { name: 'Indigo grid', design: 'indigo', colour: null },
  { name: 'Danfo', design: 'danfo', colour: null },
  { name: 'Harmattan', design: 'harmattan', colour: null },
  { name: 'Lagoon', design: 'lagoon', colour: null },
  { name: 'City lights', design: 'citylights', colour: null },
  { name: 'Sunburst', design: 'sunburst', colour: null },
];

/** A cover chosen on the Cover card beside Your cover, Gradient and Plain. */
export type CoverPick =
  | {
      kind: 'design';
      key: string;
      name: string;
      design: string;
      colour: string | null;
      locked: false;
    }
  | {
      kind: 'animation';
      key: string;
      name: string;
      animation: string;
      /** A Pro animation on a Free page (Settings › My page's rule). */
      locked: boolean;
    };

/** The reference's eight, then today's animated covers (Free plays three; three are Pro). */
export function coverPicks(plan: Plan): CoverPick[] {
  return [
    ...REFERENCE_COVERS.map((c): CoverPick => ({
      kind: 'design',
      key: `design:${c.design}`,
      name: c.name,
      design: c.design,
      colour: c.colour,
      locked: false,
    })),
    ...COVER_ANIMATIONS.map((a): CoverPick => ({
      kind: 'animation',
      key: `animation:${a.id}`,
      name: a.name,
      animation: a.id,
      locked: a.pro && plan !== 'pro',
    })),
  ];
}

/** The pick as today's cover choice (`PUT /v1/me/cover-design`): an animation plays once. */
export function coverPickBody(pick: CoverPick): CoverDesignChoice {
  return pick.kind === 'design'
    ? { design: pick.design, colour: pick.colour }
    : { design: null, colour: null, animation: pick.animation };
}

/**
 * The cover shown chosen: the draft's Gradient or Plain; else, unless a photo covers it (a photo
 * beats any design), the saved design or animation when it is one of the picks; else Your cover.
 */
export function selectedCoverKey(
  cover: StudioCoverType,
  choice: MyProfile['coverChoice'],
  photoInPlay: boolean,
): string {
  if (cover !== 'yours') return cover;
  if (photoInPlay || !choice) return 'yours';
  if (choice.animation)
    return COVER_ANIMATIONS.some((a) => a.id === choice.animation)
      ? `animation:${choice.animation}`
      : 'yours';
  const match = REFERENCE_COVERS.find(
    (c) =>
      c.design === choice.design &&
      (c.colour === null || c.colour === choice.colour),
  );
  return match ? `design:${match.design}` : 'yours';
}
