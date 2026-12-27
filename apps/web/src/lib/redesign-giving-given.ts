import type { GivingOverview } from '@tipme/contracts';
import { GIVING_FREE_RANGE_DAYS, GIVING_PRO_RANGE_DAYS } from '@tipme/domain';
import { formatNaira } from './demo-amount.ts';
import {
  periodDays,
  periodRange,
  type PeriodKind,
} from './giving/dashboard-period.ts';

// Words and rules for the redesigned "What was given" (batch 9, approved 27 Dec 2026). Pure, so
// unit tested. Every total is the API's; only the bars' and meters' lengths are worked out here.

type Period = { from: string; to: string };
type Trend = GivingOverview['trend'];

const DAY_MS = 86_400_000;
const at = (day: string) => new Date(`${day}T00:00:00Z`);
const words = (options: Intl.DateTimeFormatOptions) => {
  const format = new Intl.DateTimeFormat('en-GB', {
    ...options,
    timeZone: 'UTC',
  });
  return (day: string) => format.format(at(day));
};
const dayMonth = words({ day: 'numeric', month: 'long' });
const dayMonthYear = words({ day: 'numeric', month: 'long', year: 'numeric' });
const monthName = words({ month: 'long' });
const monthYear = words({ month: 'long', year: 'numeric' });
const shortMonth = words({ month: 'short' });
const dayOfMonth = (day: string) => Number(day.slice(8, 10));
/** "28 Sep": cut to three letters, as every short month in the dashboard is. */
const dayShort = (day: string) =>
  `${dayOfMonth(day)} ${shortMonth(day).slice(0, 3)}`;

/**
 * This week and this month as today's page has them. "3 months" is the last three, up to today
 * (today's page shows the calendar quarter); that is 92 days at most, so Giving Free can ask for it.
 */
export function givenRange(
  kind: Exclude<PeriodKind, 'custom'>,
  today: string,
): Period {
  if (kind !== 'quarter') return periodRange(kind, today);
  const back = at(today);
  const day = back.getUTCDate();
  back.setUTCDate(1);
  back.setUTCMonth(back.getUTCMonth() - 3);
  const last = new Date(
    Date.UTC(back.getUTCFullYear(), back.getUTCMonth() + 1, 0),
  ).getUTCDate();
  back.setUTCDate(Math.min(day, last));
  return {
    from: new Date(back.getTime() + DAY_MS).toISOString().slice(0, 10),
    to: today,
  };
}

/** After "Given": "this week", "14 to 20 December". The year only when it isn't this one. */
export function periodWords(
  kind: PeriodKind,
  { from, to }: Period,
  today: string,
): string {
  if (kind === 'week') return 'this week';
  if (kind === 'month') return 'this month';
  if (kind === 'quarter') return 'in the last 3 months';
  const year = (day: string) => day.slice(0, 4);
  const thisYear = year(from) === year(today) && year(to) === year(today);
  const full = thisYear ? dayMonth : dayMonthYear;
  if (from === to) return `on ${full(from)}`;
  if (year(from) !== year(to)) return `${full(from)} to ${full(to)}`;
  return monthName(from) === monthName(to)
    ? `${dayOfMonth(from)} to ${full(to)}`
    : `${dayMonth(from)} to ${full(to)}`;
}

/** More days than this plan may ask for at once: the API would refuse them. */
export const tooManyDays = (plan: 'free' | 'pro', { from, to }: Period) =>
  periodDays(from, to) >
  (plan === 'pro' ? GIVING_PRO_RANGE_DAYS : GIVING_FREE_RANGE_DAYS);

/** What one bar is: past two months a week, past a year a month, so the bars stay readable. */
const barOf = (trend: Trend): 'day' | 'week' | 'month' =>
  trend.length > 366 ? 'month' : trend.length > 62 ? 'week' : 'day';

function groups(trend: Trend) {
  const each = barOf(trend);
  const found: { day: string; total: bigint }[] = [];
  for (const [index, { day, totalMinor }] of trend.entries()) {
    const starts =
      index === 0 ||
      (each === 'month'
        ? dayOfMonth(day) === 1
        : each === 'day' || index % 7 === 0);
    if (starts) found.push({ day, total: BigInt(0) });
    found[found.length - 1]!.total += BigInt(totalMinor);
  }
  return found;
}
type Group = ReturnType<typeof groups>[number];
const most = (all: readonly Group[]) =>
  all.reduce<Group | null>(
    (top, one) => (one.total > (top?.total ?? BigInt(0)) ? one : top),
    null,
  );

export function givenBars(trend: Trend, kind: PeriodKind) {
  const all = groups(trend);
  const top = Number(most(all)?.total ?? 0);
  const few = all.length <= 10;
  const label = (day: string, index: number): string => {
    const each = barOf(trend);
    if (each !== 'day' || (kind === 'custom' && !few)) {
      if (index % Math.ceil(all.length / 3) !== 0) return '';
      return each === 'month'
        ? `${shortMonth(day).slice(0, 3)} ${day.slice(0, 4)}`
        : dayShort(day);
    }
    if (kind === 'week') return 'SMTWTFS'[at(day).getUTCDay()]!;
    return few || index % 5 === 0 ? String(dayOfMonth(day)) : '';
  };
  return all.map(({ day, total }, index) => ({
    key: day,
    label: label(day, index),
    scale: top === 0 ? 0 : Number(total) / top,
    // Today (or this week), which isn't over; chosen dates have none.
    best: kind !== 'custom' && index === all.length - 1,
  }));
}

/** The bars for a screen reader; no amount while amounts are hidden. */
export function chartWords(trend: Trend, when: string, hidden: boolean) {
  const bar = barOf(trend);
  const said = `Given ${when}, one bar for each ${bar}.`;
  const top = most(groups(trend));
  if (hidden || !top) return said;
  const oneYear = trend[0]!.day.slice(0, 4) === trend.at(-1)!.day.slice(0, 4);
  const day = (oneYear ? dayMonth : dayMonthYear)(top.day);
  const then = {
    day: `on ${day}`,
    week: `in the week from ${day}`,
    month: `in ${monthYear(top.day)}`,
  }[bar];
  return `${said} The most was ${formatNaira(top.total)} ${then}.`;
}

export const giftCount = (count: number) =>
  count === 0
    ? 'No gifts'
    : `${count.toLocaleString('en-NG')} ${count === 1 ? 'gift' : 'gifts'}`;

/** Each row's length beside the largest; flat while amounts are hidden, as it would give them away. */
export function shareRows<T extends { totalMinor: string; count: number }>(
  rows: readonly T[],
  hidden: boolean,
): (T & { width: string; gifts: string })[] {
  const top = Math.max(0, ...rows.map((row) => Number(row.totalMinor)));
  return rows.map((row) => {
    const share = top === 0 ? 0 : (Number(row.totalMinor) / top) * 100;
    return {
      ...row,
      width: hidden || share === 0 ? '0%' : `${Math.max(3, share)}%`,
      gifts: giftCount(row.count),
    };
  });
}
