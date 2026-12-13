import type { MonthlyRecapData, WeeklyReportData } from '@tipme/contracts';
import { isoWeekRange } from './iso-week.ts';
import { dayRange } from './month-share.ts';

/*
 * The poster Reports (tipme-dashboard reference every-screen.html, SCREENS.week and SCREENS.month):
 * the words the reference builds from a week or a month, filled from today's report and recap reads
 * only (`/v1/me/reports/<week>`, `/v1/me/recaps/<month>` and the week's notes). Where the reference
 * shows a number these reads don't carry, nothing here makes one up.
 */

const WEEKDAYS = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];
const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

/** "1 tip", "34 tips". */
export const tipsWord = (count: number) =>
  `${count} ${count === 1 ? 'tip' : 'tips'}`;

/** The reference's heading: "You got 11 tips." or "A quiet week." */
export function weekHeadline(tipCount: number): string {
  return tipCount === 0 ? 'A quiet week.' : `You got ${tipsWord(tipCount)}.`;
}

/** The chip: "Your week · 30 Nov to 6 Dec"; the week's code when it isn't an ISO week. */
export function weekChip(week: string): string {
  return `Your week · ${isoWeekRange(week)?.label ?? week}`;
}

/** The weekday of a Lagos calendar date (YYYY-MM-DD), read at noon UTC so no zone can move it. */
export function bestDayName(date: string): string {
  return WEEKDAYS[new Date(`${date}T12:00:00Z`).getUTCDay()] ?? '';
}

/** A sentence with one highlighted run: lead, em (the highlight), tail. */
export interface Said {
  lead: string;
  em: string;
  tail: string;
}

/**
 * The sentence under the amount. A week with tips: "<em>8 notes</em> from supporters. Friday was
 * your best day." A quiet week: "Your link is <em>still live</em>. …", said only while the page is
 * live (null otherwise, so nothing untrue is said).
 */
export function weekSay(input: {
  tipCount: number;
  notesCount: number;
  bestDay: WeeklyReportData['bestDay'];
  live: boolean;
}): Said | null {
  if (input.tipCount === 0)
    return input.live
      ? {
          lead: 'Your link is ',
          em: 'still live',
          tail: '. Share it and next week looks different.',
        }
      : null;
  const best = input.bestDay
    ? ` ${bestDayName(input.bestDay.date)} was your best day.`
    : '';
  return {
    lead: '',
    em: `${input.notesCount} ${input.notesCount === 1 ? 'note' : 'notes'}`,
    tail: ` from supporters.${best}`,
  };
}

/**
 * The Tips stamp's small line. The reference compares the tip count with the week before; the
 * report carries only the change in what was kept (`changePct`, null when the week before kept
 * nothing), so that is what it says, naming it as kept.
 */
export function weekChange(changePct: number | null): {
  text: string;
  tone: '' | 'up' | 'down';
} {
  if (changePct === null) return { text: 'Nothing the week before', tone: '' };
  return {
    text: `${changePct >= 0 ? '▲' : '▼'} ${Math.abs(changePct)}% kept vs the week before`,
    tone: changePct > 0 ? 'up' : changePct < 0 ? 'down' : '',
  };
}

/** "November" from "2026-11", as the reference names the month. */
export function monthOnly(month: string): string {
  return MONTHS[Number(month.slice(5, 7)) - 1] ?? month;
}

/**
 * The month's sentence: "kept from <em>34 tips</em>." then the month before's amount
 * (`previousMinor`), or "Nothing the month before." when it is null.
 */
export function monthSay(
  recap: Pick<MonthlyRecapData, 'tipCount' | 'previousNetMinor'>,
): { lead: string; em: string; previousMinor: string | null } {
  return {
    lead: 'kept from ',
    em: tipsWord(recap.tipCount),
    previousMinor:
      BigInt(recap.previousNetMinor) > 0 ? recap.previousNetMinor : null,
  };
}

/**
 * The Best week stamp. The reference shows the week's amount; the recap carries the best week's
 * tips and dates only, so the stamp says those ("9 tips", "16–22 Nov"). A dash without one.
 */
export function bestWeekStamp(best: MonthlyRecapData['bestWeek']): {
  value: string;
  small: string | null;
} {
  if (!best) return { value: '—', small: null };
  return { value: tipsWord(best.tips), small: dayRange(best.from, best.to) };
}

/** The tape's notes (reference ltape): up to ten, the note then who left it. */
export function reportTape(
  notes: readonly { tipId: string; note: string; who: string }[],
): { id: string; note: string; who: string }[] {
  return notes
    .slice(0, 10)
    .map((n) => ({ id: n.tipId, note: n.note, who: n.who }));
}

const trimmed = (path: string) =>
  path.length > 1 ? path.replace(/\/$/, '') : path;

/**
 * Whether the URL is this week's own report. Next keeps an earlier route mounted but hidden
 * (cacheComponents), so a week's poster renders nothing on any other path.
 */
export function isWeekReportPath(path: string | null, week: string): boolean {
  return (
    path !== null &&
    trimmed(path) === `/dashboard/reports/${encodeURIComponent(week)}`
  );
}

/** Whether the URL is this month's own recap (as isWeekReportPath). */
export function isMonthRecapPath(path: string | null, month: string): boolean {
  return (
    path !== null &&
    trimmed(path) === `/dashboard/reports/month/${encodeURIComponent(month)}`
  );
}
