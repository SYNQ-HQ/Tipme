import { z } from 'zod';
import { cleanThanksLine, hasContactDetails, hasLink } from './text-rules.js';

// Business Pro's customers' page (board batch 49, owner 1 Jan 2027; ADR-0029): a cover, one of six
// colours and a welcome for the business, a photo and opening hours for each place.

/** White words on any of them reach 4.5 to 1. */
export const BUSINESS_COLOURS = [
  { id: 'purple', name: 'TipMe purple', hex: '#7A32F9' },
  { id: 'pepper', name: 'Pepper', hex: '#b3261e' },
  { id: 'leaf', name: 'Leaf', hex: '#17603a' },
  { id: 'ocean', name: 'Ocean', hex: '#0b5394' },
  { id: 'coffee', name: 'Coffee', hex: '#6b3f1d' },
  { id: 'black', name: 'Black', hex: '#0b0b0b' },
] as const;
export type BusinessColour = (typeof BUSINESS_COLOURS)[number]['id'];
export const BUSINESS_COLOUR_IDS = BUSINESS_COLOURS.map(({ id }) => id) as [
  BusinessColour,
  ...BusinessColour[],
];
export const businessColourHex = (id: BusinessColour): string =>
  BUSINESS_COLOURS.find((colour) => colour.id === id)!.hex;

/** Every cover and place photo is kept at this size, so what an owner frames is what shows. */
export const BUSINESS_COVER = { width: 1440, height: 600 } as const;
/** The small copy, for the list of places: the same address, ending `-small.webp`. */
export const BUSINESS_COVER_SMALL = { width: 192, height: 156 } as const;
export const smallPicture = (path: string) =>
  path.replace(/\.webp$/, '-small.webp');

export const WELCOME_LIMIT = 120;
const letters = (text: string) => Array.from(text).length;

export const businessLookSchema = z
  .object({
    colour: z.enum(BUSINESS_COLOUR_IDS),
    /** Tidied; empty means none. Customers trust this page, so nothing on it leads elsewhere. */
    welcome: z
      .string()
      .max(WELCOME_LIMIT * 8)
      .transform((raw) => cleanThanksLine(raw) || null)
      .refine((line) => line === null || letters(line) <= WELCOME_LIMIT, {
        message: `At most ${WELCOME_LIMIT} characters.`,
      })
      .refine(
        (line) => line === null || (!hasLink(line) && !hasContactDetails(line)),
        { message: 'No links, emails or phone numbers.' },
      ),
  })
  .strict();
export type BusinessLookInput = z.output<typeof businessLookSchema>;
export type BusinessLookRequest = z.input<typeof businessLookSchema>;

/** One stretch a day, in Lagos time. Closing at or before opening means the next day. */
export interface DayHours {
  open: string;
  close: string;
}
/** Monday first; null is a closed day. */
export type WeekHours = (DayHours | null)[];

const time = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/);
export const weekHoursSchema = z
  .array(z.object({ open: time, close: time }).strict().nullable())
  .length(7);
export const businessHoursSchema = z
  .object({
    /** A week with no open day is no hours: customers are told nothing. */
    hours: weekHoursSchema
      .nullable()
      .transform((week) => (week?.some((day) => day !== null) ? week : null)),
  })
  .strict();
export type BusinessHoursInput = z.output<typeof businessHoursSchema>;

/** What an owner has chosen, whatever the plan: a page without Business Pro shows none of it. */
export interface BusinessLook {
  colour: BusinessColour | null;
  welcome: string | null;
  /** Changes with each new picture. */
  coverPath: string | null;
  places: {
    locationId: string;
    name: string;
    photoPath: string | null;
    hours: WeekHours | null;
  }[];
}

/** What customers see of it. Only while the business is on Business Pro. */
export interface PublicLook {
  colour: BusinessColour;
  welcome?: string;
  coverPath?: string;
}

export const WEEK_DAYS = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
] as const;

const DAY = 24 * 60;
const WEEK = 7 * DAY;
const minutes = (clock: string) =>
  Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3, 5));
const clockOf = (minute: number) =>
  [Math.floor((minute % DAY) / 60), minute % 60]
    .map((n) => String(n).padStart(2, '0'))
    .join(':');
const dayOf = (minute: number) => WEEK_DAYS[Math.floor((minute % WEEK) / DAY)]!;
/** Minutes since Monday 00:00 in Lagos, which is UTC+1 all year. */
const minuteOfWeek = (now: Date) => {
  const lagos = new Date(now.getTime() + 60 * 60_000);
  return (
    ((lagos.getUTCDay() + 6) % 7) * DAY +
    lagos.getUTCHours() * 60 +
    lagos.getUTCMinutes()
  );
};

/** "Open until 22:00", or when it opens next. Null without hours. */
export function openLine(hours: WeekHours | null, now: Date): string | null {
  const spans = (hours ?? []).flatMap((day, i) => {
    if (!day) return [];
    const open = minutes(day.open);
    const length = (minutes(day.close) - open + DAY) % DAY || DAY;
    return [{ start: i * DAY + open, length }];
  });
  if (spans.length === 0) return null;
  const at = minuteOfWeek(now);
  const since = (from: number, to: number) => (to - from + WEEK) % WEEK;
  // How much longer it stays open, each day's stretch leading into the next.
  let left = 0;
  while (left < WEEK) {
    const more = Math.max(
      ...spans.map(
        ({ start, length }) => length - since(start, (at + left) % WEEK),
      ),
    );
    if (more <= 0) break;
    left += more;
  }
  if (left >= WEEK) return 'Open 24 hours';
  if (left > 0)
    return `Open until ${left > DAY ? `${dayOf(at + left)} at ` : ''}${clockOf(at + left)}`;
  const wait = Math.min(...spans.map(({ start }) => since(at, start)));
  return `Closed now. Opens ${wait > DAY ? `on ${dayOf(at + wait)} ` : ''}at ${clockOf(at + wait)}`;
}

/** A place's hours in the owner's list. Null without any. */
export function hoursLine(hours: WeekHours | null): string | null {
  const open = (hours ?? []).flatMap((day, i) =>
    day
      ? [{ day: WEEK_DAYS[i]!, words: `${day.open} to ${day.close}`, ...day }]
      : [],
  );
  const same = (words: string) =>
    open.filter((day) => day.words === words).length;
  const usual = [...open].sort((a, b) => same(b.words) - same(a.words))[0];
  if (!usual) return null;
  if (open.length === 7 && open.every((day) => day.open === day.close))
    return 'Open 24 hours';
  const often = same(usual.words);
  if (open.length === 1) return `Open ${usual.words} on ${usual.day}`;
  if (often === 7) return `Open ${usual.words} every day`;
  if (often >= 4) return `Open ${usual.words} most days`;
  return open.length === 7
    ? 'Open every day'
    : `Open ${open.length} days a week`;
}
