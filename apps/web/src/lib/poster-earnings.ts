// The poster Earnings' decisions as pure functions (reference every-screen.html #/earnings). Every
// figure comes from the API's trend points: integer minor units as decimal strings, added and
// compared as BigInt, never as floats. Relative imports only: node --test reads this file.

import { BEST_DAY_MIN_TIPS } from '@tipme/domain';
import { formatNaira } from './demo-amount.ts';

export type TrendUnit = 'week' | 'month' | 'year';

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
  unit === 'week'
    ? 'Last 12 weeks'
    : unit === 'month'
      ? 'Last 12 months'
      : 'By year';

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
        unit === 'year'
          ? point.from.slice(0, 4)
          : unit === 'week'
            ? last
              ? 'This wk'
              : dayMonth(point.from)
            : last
              ? 'This mo'
              : (SHORT[monthOf(point.from)] ?? ''),
      name:
        unit === 'year'
          ? `${point.from.slice(0, 4)}${so}`
          : unit === 'week'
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

/** The best day's name, or why there is none: too few tips to say, or no day ahead of the rest. */
export const bestDayWords = (view: {
  tips: number;
  bestDay: { weekday: number } | null;
}): string =>
  view.bestDay
    ? (DAY_NAMES[view.bestDay.weekday] ?? '')
    : view.tips < BEST_DAY_MIN_TIPS
      ? 'Not enough tips yet'
      : 'No day stands out';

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

export interface SourceLike {
  kind: 'campaign' | 'business' | 'celebration' | 'page';
  name: string | null;
  netMinor: string;
  tips: number;
}

export interface SourceShare {
  key: string;
  label: string;
  /** Whole percent of what was kept. */
  percent: number;
  /** The bar's width, one decimal ("60.0%"), as the reference draws it. */
  width: string;
}

const SOURCE_WORDS = {
  page: 'Your page',
  business: 'Through a business',
  celebration: 'Celebrations',
} as const;

/**
 * "Where tips came from" (reference sources()): each source's share of what was kept, in the order
 * the API gave (biggest first). Only sources TipMe can tell apart arrive; none when nothing was kept.
 */
export function sourceShares(sources: readonly SourceLike[]): SourceShare[] {
  let total = BigInt(0);
  for (const source of sources) total += BigInt(source.netMinor);
  if (total === BigInt(0)) return [];
  return sources.map((source, index) => {
    const tenths = Number((BigInt(source.netMinor) * BigInt(1000)) / total);
    return {
      key: `${source.kind}-${source.name ?? ''}-${index}`,
      label:
        source.kind === 'campaign'
          ? (source.name ?? 'A campaign')
          : SOURCE_WORDS[source.kind],
      percent: Math.round(tenths / 10),
      width: `${(tenths / 10).toFixed(1)}%`,
    };
  });
}

/** Basis points as a plain percent: 300 is "3", 150 is "1.5". */
export const bpsPercent = (bps: number): string =>
  String(Math.round(bps) / 100);

/**
 * The fees as a whole percent of what supporters gave; null with none. It never names a plan: the
 * total can hold tips from before and after a change of plan, each at its own rate.
 */
export function feesWords(
  grossMinor: string,
  feesMinor: string,
): string | null {
  const gross = BigInt(grossMinor);
  if (gross <= BigInt(0)) return null;
  const percent =
    (BigInt(feesMinor) * BigInt(200) + gross) / (gross * BigInt(2));
  return `${percent.toString()}% of what they gave`;
}

/** The Free card's words (reference): what Pro takes instead, and the live price when known. */
export function freeProWords(
  rates: { freeBps: number; proBps: number },
  priceMinor: string | null,
): string {
  const price = priceMinor
    ? ` It’s now ${formatNaira(priceMinor)} a month.`
    : '';
  return `Pro takes ${bpsPercent(rates.proBps)}% instead of ${bpsPercent(rates.freeBps)}%, and lets you set your own minimum tip.${price}`;
}

/** "Dec 2026" from a month's first day. */
export const monthYear = (date: string): string =>
  `${SHORT[monthOf(date)] ?? ''} ${date.slice(0, 4)}`;

/**
 * The words under "Pro kept ₦X more for you" (reference): the difference between the rates in
 * force, over the span, and the Pro price when it is known.
 */
export function proKeptWords(
  rates: { freeBps: number; proBps: number },
  unit: TrendUnit,
  priceMinor: string | null,
): string {
  const over = unit === 'year' ? 'the years' : rangeWords(unit).toLowerCase();
  const price = priceMinor
    ? ` Pro costs ${formatNaira(priceMinor)} a month.`
    : '';
  return `That’s the ${bpsPercent(rates.freeBps - rates.proBps)}% difference between Pro’s ${bpsPercent(rates.proBps)}% fee and Free’s ${bpsPercent(rates.freeBps)}%, over ${over}.${price}`;
}
