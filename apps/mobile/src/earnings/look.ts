import type {
  EarningsFigures,
  EarningsPeriod,
  EarningsPeriodView,
  EarningsTrendPoint,
} from '@tipme/contracts';
import { formatNaira } from '@/lib/demo-amount';
import { isoWeekRange } from '@/lib/iso-week';
import { periodTitle, previousWords, weekdayBars } from '@/lib/poster-earnings';
import {
  agrees,
  chartBars,
  monthOnly,
  monthRange,
  monthWeeks,
  weekDays,
  type Bucket,
  type ListRead,
} from '@/lib/poster-reports';
import { reportWeek } from '@/lib/redesign-menu';

// The iPhone's one look at earnings, a week, a month or a year at a time, as words and bars. Every figure is
// the server's: the bars only spread its total out, and only when they add up to it.

const DAY = 86_400_000;
const FULL = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
];
const day = (date: string) => Number(date.slice(8, 10));
const later = (date: string, days: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY)
    .toISOString()
    .slice(0, 10);

type Stretch = Pick<EarningsPeriodView, 'period' | 'from' | 'complete'>;

/** "This week", "Week of 14 Dec", "December", "November 2025", "2026". */
export function nameOf(view: Stretch): string {
  if (view.period === 'week' && !view.complete) return 'This week';
  if (view.period === 'month' && !view.complete) return monthOnly(view.from);
  return periodTitle({ ...view, previous: { from: '' } });
}

/** How much more or less than before, or only what the amount is when there was nothing before. */
export function changeLine(
  view: Stretch & {
    netMinor: string;
    previous: { from: string; netMinor: string; tips: number };
  },
): string {
  if (view.previous.tips === 0) return 'You kept, after TipMe’s fee';
  const than = view.complete
    ? previousWords(view)
    : `the same days last ${view.period}`;
  const by = BigInt(view.netMinor) - BigInt(view.previous.netMinor);
  if (by === 0n) return `The same as ${than}`;
  return `${formatNaira(by < 0n ? -by : by)} ${by < 0n ? 'less' : 'more'} than ${than}`;
}

/** The week's own code, as its report is kept under: "2026-W52" for the one that starts on this Monday. */
export const weekCode = (monday: string): string =>
  reportWeek(`${later(monday, 7)}T12:00:00Z`);

/** When the tips to spread out came. A year is spread out from its months instead. */
export function rangeOf(view: Stretch): { start: number; end: number } | null {
  if (view.period === 'year') return null;
  if (view.period === 'month') return monthRange(view.from.slice(0, 7));
  const range = isoWeekRange(weekCode(view.from));
  return range && { start: range.start, end: range.end };
}

export interface LookBar {
  key: string;
  /** Under it: "Thu", "21–27", "D". */
  label: string;
  /** In words: "Thursday", "21 to 27 December", "December". */
  name: string;
  minor: string;
  scale: number;
  best: boolean;
}

const drawn = (
  parts: readonly { key: string; label: string; name: string; minor: bigint }[],
): LookBar[] =>
  chartBars(parts).map((bar, i) => ({
    ...bar,
    key: parts[i]?.key ?? String(i),
    name: parts[i]?.name ?? bar.label,
  }));

const dates = ({ from, to }: Bucket, dash: string) =>
  from === to ? String(day(from)) : `${day(from)}${dash}${day(to)}`;

/** Its days, its weeks or its months; null while they are read, and when they don't add up to the total. */
export function barsOf(
  view: Stretch & { netMinor: string; tips: number },
  read: ListRead,
  months: readonly EarningsTrendPoint[] | null,
): LookBar[] | null {
  if (view.period === 'year') {
    const year = view.from.slice(0, 4);
    const mine = (months ?? []).filter((one) => one.from.startsWith(year));
    const parts = Array.from({ length: 12 }, (_, i) => {
      const from = `${year}-${String(i + 1).padStart(2, '0')}-01`;
      const point = mine.find((one) => one.from === from);
      const name = monthOnly(from);
      return {
        key: from,
        label: name.slice(0, 1),
        name,
        minor: BigInt(point?.netMinor ?? '0'),
      };
    });
    const total = parts.reduce((sum, part) => sum + part.minor, 0n);
    const count = mine.reduce((sum, point) => sum + point.tips, 0);
    return months && agrees({ total, count }, view.netMinor, view.tips)
      ? drawn(parts)
      : null;
  }
  if (read?.state !== 'read') return null;
  if (view.period === 'week') {
    const week = weekDays(weekCode(view.from), read.tips);
    if (!agrees(week, view.netMinor, view.tips)) return null;
    return drawn(
      week.days.map((one, i) => ({
        ...one,
        key: one.from,
        name: FULL[i] ?? '',
      })),
    );
  }
  const month = monthWeeks(view.from.slice(0, 7), read.tips);
  if (!agrees(month, view.netMinor, view.tips)) return null;
  return drawn(
    month.weeks.map((week) => ({
      key: week.from,
      label: dates(week, '–'),
      name: `${dates(week, ' to ')} ${monthOnly(week.from)}`,
      minor: week.minor,
    })),
  );
}

/** The bar that stands tallest, in words. Without bars, the best day the server names. */
export function bestOf(
  view: Pick<EarningsPeriodView, 'period' | 'bestDay'>,
  bars: readonly LookBar[] | null,
): { label: string; value: string } | null {
  const best = bars?.find((bar) => bar.best);
  if (best)
    return {
      label: { week: 'Best day', month: 'Best week', year: 'Best month' }[
        view.period
      ],
      value: best.name,
    };
  const named =
    !bars &&
    view.bestDay &&
    weekdayBars([0, 0, 0, 0, 0, 0, 0], view.bestDay).find((bar) => bar.best);
  return named ? { label: 'Best day', value: named.name } : null;
}

/** The longer stretch that what people gave, the fee and where it came from are counted over. */
export const spanName = (unit: EarningsFigures['unit'], from: string): string =>
  ({
    week: 'Last 12 weeks',
    month: 'Last 12 months',
    year: `Since ${from.slice(0, 4)}`,
    all: 'All time',
  })[unit];

export const PERIODS: { id: EarningsPeriod; label: string }[] = [
  { id: 'week', label: 'Week' },
  { id: 'month', label: 'Month' },
  { id: 'year', label: 'Year' },
];
