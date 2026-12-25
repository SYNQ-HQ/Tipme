// The redesigned week and month's words and choices as pure functions (approved on the review board,
// 24 Dec 2026). The stored report is the truth for every figure; the tip list only fills in the days
// and weeks, and only when it adds up to the report. Relative imports only: node --test reads this file.
import type { MonthlyRecapData, WeeklyReportData } from '@tipme/contracts';
import {
  agrees,
  chartBars,
  monthWeeks,
  weekFromList,
  type ListRead,
} from './poster-reports.ts';
import { tipCount } from './redesign-earnings.ts';

/** "9 thank-yous in one week": said without "this week", so a shared picture stays true later. */
export const thankYous = (count: number, when: string): string =>
  `${count.toLocaleString('en-NG')} ${count === 1 ? 'thank-you' : 'thank-yous'} ${when}`;

/** Up to this many, the heart gives each its own squeeze. */
const ONE_BY_ONE = 5;
/** Between two of those squeezes. */
export const STEP_MS = 760;
const CLIMB_MS = 2200;

export const countsOneByOne = (count: number): boolean => count <= ONE_BY_ONE;

/** The number on the heart's card, `ms` after it starts counting. */
export function countAt(
  count: number,
  ms: number,
): { shown: number; done: boolean } {
  if (countsOneByOne(count)) {
    const shown = Math.min(count, Math.floor(ms / STEP_MS) + 1);
    return { shown, done: shown === count };
  }
  const part = Math.min(1, ms / CLIMB_MS);
  return {
    shown: Math.max(1, Math.round(count * (1 - (1 - part) ** 3))),
    done: part === 1,
  };
}

export const keptFrom = (tips: number, change: string): string =>
  `You kept this from ${tipCount(tips)}. ${change}.`;

const NOT_READ =
  'We couldn’t read every tip, so the days aren’t shown. The totals are right.';
const NOT_MATCHED =
  'We couldn’t match every tip to a day, so the days aren’t shown. The totals are right.';

function weekChange(changePct: number | null): string {
  if (changePct === null) return 'Nothing the week before';
  if (changePct === 0) return 'About the same as the week before';
  return `${changePct > 0 ? 'Up' : 'Down'} ${Math.abs(changePct)}% on the week before`;
}

/** The week's days, its change, and its tips beside the week before's. */
export function weekLook(
  report: WeeklyReportData,
  read: ListRead,
): {
  /** Null while they are read, and when they don't add up to the report. */
  days: ReturnType<typeof chartBars> | null;
  /** Why there are no days; null while they are read. */
  why: string | null;
  change: string;
  tips: string;
} {
  const list = weekFromList(report, read);
  const days = list.amounts ? list.bars : null;
  const count = report.tipCount.toLocaleString('en-NG');
  return {
    days,
    why: days || !read ? null : read.state === 'read' ? NOT_MATCHED : NOT_READ,
    change: weekChange(report.changePct),
    tips: list.prevLine
      ? `${count}, ${list.prevLine.replace(/^N/, 'n')}`
      : count,
  };
}

export interface MonthBar {
  key: string;
  label: string;
  tips: number;
  scale: number;
  best: boolean;
}

/** The month's weeks by their tips; null while they are read, or when they don't add up. */
export function monthBars(
  recap: MonthlyRecapData,
  read: ListRead,
): MonthBar[] | null {
  if (read?.state !== 'read') return null;
  const month = monthWeeks(recap.month, read.tips);
  if (!agrees(month, recap.totalNetMinor, recap.tipCount)) return null;
  const top = Math.max(1, ...month.weeks.map((week) => week.count));
  const day = (date: string) => Number(date.slice(8, 10));
  return month.weeks.map((week) => ({
    key: week.from,
    label:
      week.from === week.to
        ? String(day(week.from))
        : `${day(week.from)} to ${day(week.to)}`,
    tips: week.count,
    scale: week.count / top,
    best: recap.bestWeek?.from === week.from,
  }));
}
