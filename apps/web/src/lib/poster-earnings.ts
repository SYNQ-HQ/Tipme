// The poster Earnings' decisions as pure functions (reference every-screen.html #/earnings). Every
// figure comes from the API's trend points: integer minor units as decimal strings, added and
// compared as BigInt, never as floats. Relative imports only: node --test reads this file.

export type TrendUnit = 'week' | 'month';

export interface TrendPointLike {
  from: string;
  netMinor: string;
  tips: number;
  complete: boolean;
}

export interface EarningsBar {
  key: string;
  label: string;
  /** The bar's full name, said by a screen reader and in the tip. */
  name: string;
  minor: string;
  tips: number;
  /** Share of the biggest bar, 0.02 at the least (a sliver stays visible). */
  scale: number;
  best: boolean;
  open: boolean;
}

const SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];
const LONG = [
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
const monthOf = (date: string) => Number(date.slice(5, 7)) - 1;
const dayMonth = (date: string) =>
  `${Number(date.slice(8, 10))} ${SHORT[monthOf(date)] ?? ''}`;

/** "Last 12 weeks": the span the chart and the big number cover. */
export const rangeWords = (unit: TrendUnit): string =>
  unit === 'week' ? 'Last 12 weeks' : 'Last 12 months';

/** The points added up: what was kept and how many tips it came from. */
export function trendTotal(points: readonly TrendPointLike[]): {
  netMinor: string;
  tips: number;
} {
  let net = BigInt(0);
  let tips = 0;
  for (const point of points) {
    net += BigInt(point.netMinor);
    tips += point.tips;
  }
  return { netMinor: net.toString(), tips };
}

/** The biggest point (the first on a tie); null when nothing was kept. */
export function bestPoint(
  points: readonly TrendPointLike[],
): { index: number; point: TrendPointLike } | null {
  let best = -1;
  let max = BigInt(0);
  points.forEach((point, index) => {
    const value = BigInt(point.netMinor);
    if (value > max) {
      max = value;
      best = index;
    }
  });
  const point = points[best];
  return point ? { index: best, point } : null;
}

/** The total over the tips, rounded half up to the kobo; null with no tips. */
export function averageMinor(netMinor: string, tips: number): string | null {
  if (tips <= 0) return null;
  const count = BigInt(tips);
  return (
    (BigInt(netMinor) * BigInt(2) + count) /
    (count * BigInt(2))
  ).toString();
}

/** The chart's bars from the trend points, oldest first (the reference's bars()). */
export function trendBars(
  points: readonly TrendPointLike[],
  unit: TrendUnit,
): EarningsBar[] {
  let max = BigInt(0);
  for (const point of points) {
    const value = BigInt(point.netMinor);
    if (value > max) max = value;
  }
  const best = bestPoint(points)?.index ?? -1;
  return points.map((point, index) => {
    const last = index === points.length - 1;
    const scale =
      max === BigInt(0)
        ? 0.02
        : Math.max(
            0.02,
            Number((BigInt(point.netMinor) * BigInt(1000)) / max) / 1000,
          );
    const so = point.complete ? '' : ' (so far)';
    return {
      key: point.from,
      label:
        unit === 'week'
          ? last
            ? 'This wk'
            : dayMonth(point.from)
          : last
            ? 'This mo'
            : (SHORT[monthOf(point.from)] ?? ''),
      name:
        unit === 'week'
          ? `Week of ${dayMonth(point.from)}${so}`
          : `${LONG[monthOf(point.from)] ?? ''} ${point.from.slice(0, 4)}${so}`,
      minor: point.netMinor,
      tips: point.tips,
      scale,
      best: index === best,
      open: !point.complete,
    };
  });
}

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const DAY_NAMES = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
];

export const tipsWord = (n: number): string =>
  `${n} ${n === 1 ? 'tip' : 'tips'}`;

interface PeriodLike {
  period: 'week' | 'month' | 'year';
  from: string;
  complete: boolean;
  previous: { from: string };
}

/** The period's name: "November 2026", "2026" or "Week of 7 Dec" (today's Earnings page says the same). */
export function periodTitle(view: PeriodLike): string {
  if (view.period === 'month')
    return `${LONG[monthOf(view.from)] ?? ''} ${view.from.slice(0, 4)}`;
  if (view.period === 'year') return view.from.slice(0, 4);
  return `Week of ${dayMonth(view.from)}`;
}

/** What a change is measured against: "October", "2025", "the week before", "the same days before". */
export function previousWords(view: PeriodLike): string {
  if (!view.complete) return 'the same days before';
  if (view.period === 'month') return LONG[monthOf(view.previous.from)] ?? '';
  if (view.period === 'year') return view.previous.from.slice(0, 4);
  return 'the week before';
}

export interface WeekdayBar {
  label: string;
  name: string;
  text: string;
  scale: number;
  best: boolean;
}

/** Tips by day of the week, Monday first: counts, not money. */
export function weekdayBars(
  byWeekday: readonly number[],
  bestDay: { weekday: number } | null,
): WeekdayBar[] {
  const max = Math.max(0, ...byWeekday);
  return byWeekday.map((tips, day) => ({
    label: DAYS[day] ?? '',
    name: DAY_NAMES[day] ?? '',
    text: tipsWord(tips),
    scale:
      max === 0 ? 0.02 : Math.max(0.02, Math.round((tips / max) * 1000) / 1000),
    best: bestDay?.weekday === day,
  }));
}
