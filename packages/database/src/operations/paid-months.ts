/**
 * Which paid month `now` is in, and the one paid for after it. `months` are oldest first.
 *
 * A month's grace overlaps the start of the next, so a month still running always wins over one only
 * in its grace: otherwise someone who paid early is told to pay again. The dates decide, not the
 * status, so the answer is right before the sweep has moved the statuses too.
 */
export function paidMonthsAt<
  T extends { startsAt: Date; endsAt: Date; graceEndsAt: Date; status: string },
>(months: readonly T[], now: Date): { current: T | null; next: T | null } {
  const started = months.filter((month) => month.startsAt <= now);
  return {
    current:
      started.findLast((month) => now < month.endsAt) ??
      started.findLast((month) => now < month.graceEndsAt) ??
      null,
    next:
      months.find(
        (month) => month.status === 'SCHEDULED' && month.startsAt > now,
      ) ?? null,
  };
}
