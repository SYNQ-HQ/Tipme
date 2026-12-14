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
  if (changePct === 0) return { text: 'Same as the week before', tone: '' };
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

/*
 * Built from the paged paid-tip list (`/v1/me/tips?status=paid`, newest first, each row's `at` its
 * completion time and `netMinor` what was kept): the week's days and the week before's count, the
 * month's Monday-started weeks clipped to the month (the recap's own rule for its best week). The
 * stored report stays the truth for the headline numbers; `agrees` says whether these sums may
 * print amounts beside it.
 */

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const SHORT_MONTHS = MONTHS.map((m) => m.slice(0, 3));
const SHORT_DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export interface ListTip {
  at: string;
  netMinor: string;
}

/** The Lagos calendar day (UTC+1, no daylight saving) of an ISO instant: "2026-12-04". */
export function lagosDate(at: string): string {
  return new Date(Date.parse(at) + HOUR).toISOString().slice(0, 10);
}

const addDays = (date: string, n: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + n * DAY)
    .toISOString()
    .slice(0, 10);

/** "16 Nov" from "2026-11-16". */
const dayMonth = (date: string) =>
  `${Number(date.slice(8, 10))} ${SHORT_MONTHS[Number(date.slice(5, 7)) - 1] ?? ''}`;

export interface Bucket {
  from: string;
  to: string;
  label: string;
  minor: bigint;
  count: number;
}

/** Sums each tip into the bucket whose [from, to] holds its Lagos day. */
function fill(buckets: Bucket[], tips: readonly ListTip[]): void {
  for (const t of tips) {
    const day = lagosDate(t.at);
    const b = buckets.find((x) => day >= x.from && day <= x.to);
    if (!b) continue;
    b.minor += BigInt(t.netMinor);
    b.count += 1;
  }
}

/**
 * The ISO week's seven days, Monday first ("Mon" … "Sun"), with what was kept and how many tips,
 * the week's totals, and the count of the week before (the reference's "10 the week before").
 */
export function weekDays(
  week: string,
  tips: readonly ListTip[],
): { days: Bucket[]; total: bigint; count: number; prevCount: number } {
  const range = isoWeekRange(week);
  const monday = range
    ? new Date(range.start + HOUR).toISOString().slice(0, 10)
    : '1970-01-05';
  const days: Bucket[] = SHORT_DAYS.map((label, i) => {
    const date = addDays(monday, i);
    return { from: date, to: date, label, minor: BigInt(0), count: 0 };
  });
  fill(days, tips);
  const before: Bucket = {
    from: addDays(monday, -7),
    to: addDays(monday, -1),
    label: '',
    minor: BigInt(0),
    count: 0,
  };
  fill([before], tips);
  return {
    days,
    total: days.reduce((sum, d) => sum + d.minor, BigInt(0)),
    count: days.reduce((sum, d) => sum + d.count, 0),
    prevCount: before.count,
  };
}

/** A YYYY-MM month's Lagos instants: the 1st at 00:00 to the next month's 1st at 00:00. */
export function monthRange(month: string): { start: number; end: number } {
  const year = Number(month.slice(0, 4));
  const index = Number(month.slice(5, 7)) - 1;
  return {
    start: Date.UTC(year, index, 1) - HOUR,
    end: Date.UTC(year, index + 1, 1) - HOUR,
  };
}

/** The month's Monday-started weeks clipped to the month, labelled by their first day ("16 Nov"). */
export function monthWeeks(
  month: string,
  tips: readonly ListTip[],
): { weeks: Bucket[]; total: bigint; count: number } {
  const first = `${month}-01`;
  const { end } = monthRange(month);
  const last = new Date(end + HOUR - DAY).toISOString().slice(0, 10);
  const weeks: Bucket[] = [];
  for (let from = first; from <= last;) {
    const weekday = (new Date(`${from}T12:00:00Z`).getUTCDay() + 6) % 7;
    const sunday = addDays(from, 6 - weekday);
    const to = sunday < last ? sunday : last;
    weeks.push({ from, to, label: dayMonth(from), minor: BigInt(0), count: 0 });
    from = addDays(to, 1);
  }
  fill(weeks, tips);
  return {
    weeks,
    total: weeks.reduce((sum, w) => sum + w.minor, BigInt(0)),
    count: weeks.reduce((sum, w) => sum + w.count, 0),
  };
}

/** The reference's bars(): height against the highest (a sliver at least); the first highest wins. */
export function chartBars(
  points: readonly { label: string; minor: bigint }[],
): { label: string; minor: string; scale: number; best: boolean }[] {
  const top = points.reduce(
    (max, p) => (p.minor > max ? p.minor : max),
    BigInt(0),
  );
  const bestAt =
    top > BigInt(0) ? points.findIndex((p) => p.minor === top) : -1;
  return points.map((p, i) => ({
    label: p.label,
    minor: p.minor.toString(),
    scale:
      top > BigInt(0)
        ? Math.max(0.02, Number((p.minor * BigInt(1000)) / top) / 1000)
        : 0.02,
    best: i === bestAt,
  }));
}

/** Whether the list's sums equal the stored report's kept total and tip count. */
export function agrees(
  read: { total: bigint; count: number },
  storedTotalMinor: string,
  storedCount: number,
): boolean {
  return read.total === BigInt(storedTotalMinor) && read.count === storedCount;
}

/**
 * The Best week stamp's amount: the clipped week the recap names, with the reference's small line
 * ("16 Nov week"), only when that week's tip count matches the recap's.
 */
export function bestWeekAmount(
  weeks: readonly Bucket[],
  best: MonthlyRecapData['bestWeek'],
): { minor: string; small: string } | null {
  if (!best) return null;
  const week = weeks.find((w) => w.from === best.from);
  if (!week || week.count !== best.tips) return null;
  return { minor: week.minor.toString(), small: `${week.label} week` };
}

/** The Tips stamp's small line, as the reference: "10 the week before". */
export const prevWeekLine = (count: number) =>
  count === 0 ? 'Nothing the week before' : `${count} the week before`;

/** What the paged list said about a range (components/dashboard/range-tips.ts), or null loading. */
export type ListRead =
  | { state: 'read'; tips: ListTip[] }
  | { state: 'partial' }
  | { state: 'failed' }
  | null;

type ChartBar = ReturnType<typeof chartBars>[number];

/**
 * The week's "Day by day" bars and the Tips stamp's "N the week before", from the list. The bars
 * show only once the whole range is read (never zeros for a failed read); they print amounts only
 * when the list's week equals the stored report (agrees). The count shows only then too, and not
 * when the report says the week before kept nothing but the list has tips there.
 */
export function weekFromList(
  report: WeeklyReportData,
  read: ListRead,
): { bars: ChartBar[] | null; amounts: boolean; prevLine: string | null } {
  if (!read || read.state !== 'read')
    return { bars: null, amounts: false, prevLine: null };
  const week = weekDays(report.week, read.tips);
  const amounts = agrees(week, report.totalNetMinor, report.tipCount);
  const consistent = report.changePct !== null || week.prevCount === 0;
  return {
    bars: chartBars(week.days),
    amounts,
    prevLine: amounts && consistent ? prevWeekLine(week.prevCount) : null,
  };
}

/** The month's "Week by week" bars and the Best week amount, from the list (as weekFromList). */
export function monthFromList(
  recap: MonthlyRecapData,
  read: ListRead,
): {
  bars: ChartBar[] | null;
  amounts: boolean;
  best: { minor: string; small: string } | null;
} {
  if (!read || read.state !== 'read')
    return { bars: null, amounts: false, best: null };
  const month = monthWeeks(recap.month, read.tips);
  const amounts = agrees(month, recap.totalNetMinor, recap.tipCount);
  return {
    bars: chartBars(month.weeks),
    amounts,
    best: amounts ? bestWeekAmount(month.weeks, recap.bestWeek) : null,
  };
}
