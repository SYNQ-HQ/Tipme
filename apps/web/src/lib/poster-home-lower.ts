/**
 * The lower half of the poster Home (plan 2026-12-12-dashboard-home-fidelity, Tasks 10–12): the
 * pure parts of "Your numbers.", "Your tips." and the moments card, after the skill's reference
 * (reference/every-screen.html, SCREENS.home). Imported by `node --test`, so relative imports only.
 */

const ZONE = 'Africa/Lagos';

/**
 * Whether Home shows "Your numbers." and "Your tips.": always but on the first day. A page reset
 * with tips still has its numbers (must-fix 1); the reset steps show above them.
 */
export function showNumbers(setup: 'reset' | 'first-day' | 'none'): boolean {
  return setup !== 'first-day';
}

/** 2026-12-11: the Lagos calendar day of an instant. */
const lagosDay = (at: Date) =>
  at.toLocaleDateString('en-CA', { timeZone: ZONE });

export interface DayBar {
  label: string;
  minor: string;
  /** The bar's height, 0.02 (a sliver) to 1. */
  scale: number;
  /** The highest bar, purple: only one, and only when it is above nothing. */
  best: boolean;
}

/**
 * The reference's bars(): one per day, labelled with the short weekday ("Mon"), "Today" for today
 * in Lagos; the height against the week's highest, at least a sliver; the first highest is the best.
 */
export function dayBars(
  days: readonly { date: string; netMinor: string }[],
  now: Date,
): DayBar[] {
  const values = days.map((day) => Math.max(0, Number(day.netMinor) || 0));
  const max = Math.max(1, ...values);
  const top = Math.max(0, ...values);
  const bestAt = top > 0 ? values.indexOf(top) : -1;
  const today = lagosDay(now);
  return days.map((day, i) => ({
    label:
      day.date === today
        ? 'Today'
        : new Date(`${day.date}T12:00:00Z`).toLocaleDateString('en-GB', {
            weekday: 'short',
            timeZone: ZONE,
          }),
    minor: day.netMinor,
    scale: Math.max(0.02, (values[i] ?? 0) / max),
    best: i === bestAt,
  }));
}
