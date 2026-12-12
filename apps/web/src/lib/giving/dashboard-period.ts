// TipMe Giving, Task 11: the dashboard's pure parts, kept apart from React so they can be tested
// alone: the period picker's Lagos ranges, the transactions query and the category ring's maths.

export type PeriodKind = 'week' | 'month' | 'quarter' | 'custom';

const DAY_MS = 86_400_000;
const at = (day: string) => Date.parse(`${day}T00:00:00Z`);
const dayOf = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** Today's Lagos calendar day (UTC+1, no daylight saving). */
export const lagosToday = (now: Date = new Date()) =>
  dayOf(now.getTime() + 3_600_000);

/**
 * This week (from the Lagos Monday), month or quarter, up to and including `today`. A quarter is at
 * most 92 days, so Free can always ask for one.
 */
export function periodRange(
  kind: Exclude<PeriodKind, 'custom'>,
  today: string,
): { from: string; to: string } {
  const date = new Date(at(today));
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth();
  if (kind === 'week') {
    const sinceMonday = (date.getUTCDay() + 6) % 7;
    return { from: dayOf(at(today) - sinceMonday * DAY_MS), to: today };
  }
  const first = kind === 'month' ? month : month - (month % 3);
  return { from: dayOf(Date.UTC(year, first, 1)), to: today };
}

/** Days in a period, both ends included; 0 when it runs backwards or a day is unreadable. */
export function periodDays(from: string, to: string): number {
  const days = (at(to) - at(from)) / DAY_MS + 1;
  return Number.isFinite(days) && days > 0 ? days : 0;
}

/** `?a=b&…` for the gifts list and CSV, leaving out what is empty; '' when nothing is set. */
export function giftQuery(filters: Record<string, string | undefined>): string {
  const params = new URLSearchParams();
  for (const [key, raw] of Object.entries(filters)) {
    const value = raw?.trim();
    if (value) params.set(key, value);
  }
  const text = params.toString();
  return text ? `?${text}` : '';
}

/**
 * Each category's place on the ring: where it starts and its share (0 to 1), and a whole
 * percentage. Percentages use the largest remainders, so they always add up to 100.
 */
export function ringSegments(
  totals: readonly string[],
): { start: number; share: number; percent: number }[] {
  const values = totals.map((total) => Number(BigInt(total)));
  const sum = values.reduce((a, b) => a + b, 0);
  if (sum === 0) return values.map(() => ({ start: 0, share: 0, percent: 0 }));
  const exact = values.map((value) => (value / sum) * 100);
  const percents = exact.map(Math.floor);
  let left = 100 - percents.reduce((a, b) => a + b, 0);
  const order = exact
    .map((value, index) => ({ index, rest: value - Math.floor(value) }))
    .sort((a, b) => b.rest - a.rest || a.index - b.index);
  for (const { index } of order) {
    if (left <= 0) break;
    percents[index] = (percents[index] ?? 0) + 1;
    left -= 1;
  }
  let start = 0;
  return values.map((value, index) => {
    const share = value / sum;
    const segment = { start, share, percent: percents[index] ?? 0 };
    start += share;
    return segment;
  });
}

export type GiftTimelineStep =
  | {
      step: 'received' | 'verified' | 'failed';
      done: boolean;
      /** When it happened; for a failed gift, when it was started. */
      at: string | null;
    }
  | {
      step: 'paid_out';
      done: boolean;
      at: string | null;
      /** Where it went (call S18): You collect's account, or the bank for direct. */
      to: 'account' | 'bank' | null;
    };

/**
 * The gift detail's timeline (spec §6.5), Payment received → Verified → Paid out. The payment
 * counts as received only once the server has read it back: a successful or refunded gift. A
 * pending gift shows both steps still to come; a failed one shows a single step saying so, never
 * "received" (review I1). Paid out (slice 3b) comes from the gift's settlement part: a successful
 * gift shows it done or still to come; a refunded one only once it was paid out; without the part
 * (an older API) it is left off.
 */
export function giftTimelineSteps(
  status: 'pending' | 'successful' | 'failed' | 'refunded',
  timeline: { received: string; verified: string | null },
  settlement?: {
    paidOutAt: string | null;
    paidOutTo: 'account' | 'bank' | null;
  },
): GiftTimelineStep[] {
  if (status === 'failed')
    return [{ step: 'failed', done: false, at: timeline.received }];
  const paid = status === 'successful' || status === 'refunded';
  const steps: GiftTimelineStep[] = [
    { step: 'received', done: paid, at: paid ? timeline.received : null },
    {
      step: 'verified',
      done: paid && timeline.verified !== null,
      at: paid ? timeline.verified : null,
    },
  ];
  const paidOut = settlement?.paidOutAt ?? null;
  if (
    settlement &&
    (status === 'successful' || (status === 'refunded' && paidOut !== null))
  )
    steps.push({
      step: 'paid_out',
      done: paidOut !== null,
      at: paidOut,
      to: paidOut !== null ? settlement.paidOutTo : null,
    });
  return steps;
}

/**
 * Which organisation a money page is about: `?org=` when this login helps run it; the first one
 * when the address names none (as the Giving page itself does); null when it names one that isn't
 * theirs, which shows the generic not-found rather than quietly another organisation.
 */
export function chooseOrganisation(
  asked: string | null,
  mine: readonly string[],
): string | null {
  if (asked === null) return mine[0] ?? null;
  return mine.includes(asked) ? asked : null;
}
