/** The moment the demo's answers were recorded: the first Monday after the made-up people's last tip. */
const RECORDED = Date.UTC(2026, 11, 28);
const DAY = 86_400_000;
const WEEK = 7 * DAY;

/** `2026-W52` for the week a day is in (ISO weeks: Monday first, the year of its Thursday). */
export function weekOf(day: number): string {
  const date = new Date(day);
  const thursday = new Date(day + (3 - ((date.getUTCDay() + 6) % 7)) * DAY);
  const first = Date.UTC(thursday.getUTCFullYear(), 0, 1);
  const week = 1 + Math.floor((thursday.getTime() - first) / WEEK);
  return `${thursday.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}
function mondayOf(week: string): number {
  const [year, number] = week.split('-W').map(Number) as [number, number];
  const fourth = Date.UTC(year, 0, 4);
  const firstMonday = fourth - ((new Date(fourth).getUTCDay() + 6) % 7) * DAY;
  return firstMonday + (number - 1) * WEEK;
}
/** Whole weeks since the demo was recorded, so weekdays stay what they were. */
export const weeksSince = (now: Date) =>
  Math.max(0, Math.floor((now.getTime() - RECORDED) / WEEK));

/** The recorded answers as if they had just happened. Months stay the months they were. */
export function later<T>(value: T, now = new Date()): T {
  const by = weeksSince(now) * WEEK;
  if (!by) return value;
  const text = (one: string) => {
    if (/^\d{4}-\d\d-\d\dT[\d:.]+Z$/.test(one))
      return new Date(Date.parse(one) + by).toISOString();
    if (/^\d{4}-\d\d-\d\d$/.test(one))
      return new Date(Date.parse(one) + by).toISOString().slice(0, 10);
    if (/^\d{4}-W\d\d$/.test(one)) return weekOf(mondayOf(one) + by);
    return one;
  };
  const walk = (one: unknown): unknown => {
    if (typeof one === 'string') return text(one);
    if (Array.isArray(one)) return one.map(walk);
    if (one && typeof one === 'object')
      return Object.fromEntries(
        Object.entries(one).map(([key, inner]) => [key, walk(inner)]),
      );
    return one;
  };
  return walk(value) as T;
}
