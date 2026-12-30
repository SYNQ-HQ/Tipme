import type { BusinessDay, BusinessWeek } from '@tipme/contracts';
import { lagosDateOf, lagosWeekRange } from '@tipme/domain';
import { formatNaira } from '../demo-amount.ts';

const DAY_MS = 86_400_000;
const NAMES = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
] as const;

export interface WeekDay {
  /** YYYY-MM-DD in Lagos. */
  date: string;
  weekday: string;
  /** Under its bar: Mon, or Today. */
  label: string;
  /** What was given; days the server says together share it. Null: not said, or not yet. */
  minor: string | null;
  /** Share of the best day, 0 to 1; days said together are one bar, the last of them. */
  scale: number;
  /** The days `minor` is of: "Monday", "Tuesday and Wednesday". */
  name: string;
  /** `waits`: over, and still too few tips to say without giving one away. */
  when: 'past' | 'waits' | 'today' | 'ahead';
}

const midnights = (week: string): Date[] | null => {
  const range = lagosWeekRange(week);
  return (
    range && NAMES.map((_, i) => new Date(range.from.getTime() + i * DAY_MS))
  );
};

const between = (from: number, to: number): string =>
  from === to
    ? NAMES[to]!
    : `${NAMES[from]} ${to - from === 1 ? 'and' : 'to'} ${NAMES[to]}`;

/** A business's week day by day, Monday first; null where there is no naira to show, or none by day. */
export function weekDays(
  week: BusinessWeek | null | undefined,
  now: Date = new Date(),
): WeekDay[] | null {
  // A server older than the days doesn't send them.
  const days: readonly BusinessDay[] | undefined = week?.days;
  const dates = week && midnights(week.week)?.map(lagosDateOf);
  if (!dates || !days?.length || !('totalMinor' in week.total)) return null;
  const today = lagosDateOf(now);
  const most = days.reduce(
    (best, one) =>
      BigInt(one.totalMinor) > best ? BigInt(one.totalMinor) : best,
    BigInt(0),
  );
  return dates.map((date, i) => {
    const said = days.find((one) => one.from <= date && date <= one.date);
    return {
      date,
      weekday: NAMES[i]!,
      label: date === today ? 'Today' : NAMES[i]!.slice(0, 3),
      minor: said?.totalMinor ?? null,
      scale:
        said?.date === date && most > BigInt(0)
          ? Number((BigInt(said.totalMinor) * BigInt(1000)) / most) / 1000
          : 0,
      name: said
        ? between(dates.indexOf(said.from), dates.indexOf(said.date))
        : NAMES[i]!,
      when: said
        ? 'past'
        : date === today
          ? 'today'
          : date > today
            ? 'ahead'
            : 'waits',
    };
  });
}

const NOT_SAID: Record<Exclude<WeekDay['when'], 'past'>, string> = {
  today: 'Shows after midnight',
  waits: 'Too few tips to show without giving one away',
  ahead: 'Still to come',
};

/** Under a day's figure: the days it is of, or why there is none. */
export const dayLine = (day: WeekDay): string =>
  day.when === 'past' ? `Given on ${day.name}` : NOT_SAID[day.when];

/** A day's bar, read aloud: by its whole name, or by `called`. */
export function dayWords(
  day: WeekDay,
  hidden: boolean,
  called = day.weekday,
): string {
  if (day.minor === null) return `${called}, not counted yet`;
  const amount = hidden ? 'amount hidden' : formatNaira(day.minor);
  return `${called}, ${amount}${day.name === day.weekday ? '' : ` for ${day.name}`}`;
}

/**
 * How much more (or less) than the week before, over the days this one is counted up to. Null when the week
 * before doesn't say those days apart from later ones: guessing would give its quiet days away.
 */
export function sameDays(
  week: BusinessWeek | null | undefined,
  before: BusinessWeek | null | undefined,
): { byMinor: string; whole: boolean } | null {
  if (!week?.countedTo || !before?.countedTo) return null;
  if (!('totalMinor' in week.total) || !before.days?.length) return null;
  const range = lagosWeekRange(week.week);
  const then = lagosWeekRange(before.week);
  if (!range || !then) return null;
  const gone = Date.parse(week.countedTo) - range.from.getTime();
  const until = then.from.getTime() + gone;
  if (Date.parse(before.countedTo) < until) return null;
  const last = lagosDateOf(new Date(until - 1));
  if (before.days.some((one) => one.from <= last && one.date > last))
    return null;
  const sum = before.days
    .filter((one) => one.date <= last)
    .reduce((all, one) => all + BigInt(one.totalMinor), BigInt(0));
  return {
    byMinor: (BigInt(week.total.totalMinor) - sum).toString(),
    whole: until >= then.to.getTime(),
  };
}
