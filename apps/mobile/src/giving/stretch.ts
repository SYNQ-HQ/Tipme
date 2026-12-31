import type { EarningsPeriod, GivingOverview } from '@tipme/contracts';
import type { PeriodKind } from '@/lib/giving/dashboard-period';
import { givenRange, periodWords } from '@/lib/redesign-giving-given';
import { chartBars } from '@/lib/poster-reports';

// The iPhone's one look at what was given, a stretch at a time, as words and bars. Every figure is the
// server's: a bar only adds up the days it stands for.

const DAY = 86_400_000;
type Range = { from: string; to: string };
const at = (day: string) => Date.parse(`${day}T00:00:00Z`);
const dayOf = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const plus = (day: string, by: number) => dayOf(at(day) + by * DAY);
const said = (options: Intl.DateTimeFormatOptions) => {
  const format = new Intl.DateTimeFormat('en-GB', {
    ...options,
    timeZone: 'UTC',
  });
  return (day: string) => format.format(at(day));
};
const month = said({ month: 'long' });
const dayMonth = said({ day: 'numeric', month: 'long' });
const weekday = said({ weekday: 'long' });
const number = (day: string) => String(Number(day.slice(8)));

/** This week, month or last three months, or the one that many before it. */
export function stretchOf(
  kind: Exclude<PeriodKind, 'custom'>,
  back: number,
  today: string,
): Range {
  let range = givenRange(kind, today);
  for (let i = 0; i < back; i += 1) {
    const to = plus(range.from, -1);
    range =
      kind === 'week'
        ? { from: plus(to, -6), to }
        : kind === 'month'
          ? { from: `${to.slice(0, 7)}-01`, to }
          : givenRange(kind, to);
  }
  return range;
}

/** "This week", "14 to 20 December", "December", "December 2025", "Last 3 months". */
export function stretchName(
  kind: PeriodKind,
  back: number,
  range: Range,
  today: string,
): string {
  if (kind === 'week' && back === 0) return 'This week';
  if (kind === 'quarter' && back === 0) return 'Last 3 months';
  if (kind === 'month') {
    const year = range.from.slice(0, 4);
    return `${month(range.from)}${year === today.slice(0, 4) ? '' : ` ${year}`}`;
  }
  return periodWords('custom', range, today).replace(/^on /, '');
}

export interface GivenBar {
  key: string;
  /** Under it: "T", "21–27", "Dec". */
  label: string;
  /** In words: "Tuesday", "21 to 27 December", "December". */
  name: string;
  minor: string;
  scale: number;
  best: boolean;
}
type Part = { key: string; label: string; name: string; minor: bigint };

/** The last day of the month this day is in. */
const monthEnd = (day: string) =>
  dayOf(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)), 0));
const monday = (day: string) => new Date(at(day)).getUTCDay() === 1;
const between = (from: string, to: string) =>
  from === to
    ? dayMonth(from)
    : month(from) === month(to)
      ? `${number(from)} to ${dayMonth(to)}`
      : `${dayMonth(from)} to ${dayMonth(to)}`;

/** `by`: what a bar is a part of: a day of a week, a week of a month, a month of a year. */
export function barsOfGiven(
  kind: PeriodKind,
  trend: GivingOverview['trend'],
): { by: EarningsPeriod; bars: GivenBar[] } {
  const by: EarningsPeriod =
    kind === 'week' || (kind === 'custom' && trend.length <= 7)
      ? 'week'
      : trend.length <= 62
        ? 'month'
        : 'year';
  const first = trend[0]?.day ?? '';
  const last = trend.at(-1)?.day ?? '';
  const years = first.slice(0, 4) !== last.slice(0, 4);
  const parts: (Part & { from: string; to: string })[] = [];
  for (const { day, totalMinor } of trend) {
    const starts =
      parts.length === 0 ||
      by === 'week' ||
      (by === 'month' ? monday(day) : day.endsWith('-01'));
    if (starts)
      parts.push({
        key: day,
        from: day,
        to: day,
        label: '',
        name: '',
        minor: 0n,
      });
    const part = parts.at(-1)!;
    part.to = day;
    part.minor += BigInt(totalMinor);
  }
  // Now isn't over: the days to come stand empty, and the week in hand has its whole name.
  if (kind === 'week')
    for (let to = last; parts.length > 0 && parts.length < 7;) {
      to = plus(to, 1);
      parts.push({ key: to, from: to, to, label: '', name: '', minor: 0n });
    }
  const open = parts.at(-1);
  if (kind === 'month' && open) {
    const sunday = plus(open.to, (7 - new Date(at(open.to)).getUTCDay()) % 7);
    const end = monthEnd(open.from);
    open.to = sunday < end ? sunday : end;
  }
  for (const part of parts) {
    const { from, to } = part;
    if (by === 'week') {
      part.name = kind === 'week' ? weekday(from) : dayMonth(from);
      part.label = kind === 'week' ? part.name[0]! : number(from);
    } else if (by === 'month') {
      part.name = between(from, to);
      part.label = from === to ? number(from) : `${number(from)}–${number(to)}`;
    } else {
      part.name = `${month(from)}${years ? ` ${from.slice(0, 4)}` : ''}`;
      part.label = month(from).slice(0, 3);
    }
  }
  return {
    by,
    bars: chartBars(parts).map((bar, i) => ({
      ...bar,
      key: parts[i]!.key,
      name: parts[i]!.name,
    })),
  };
}
