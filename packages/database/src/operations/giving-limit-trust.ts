import { lagosDayStart } from '@tipme/domain';
import type { GivingLimits } from '@tipme/domain';
import { sql } from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import { cleanDaysNeeded, waitHoursFor } from './collect-trust.js';
import { OperationError } from './errors.js';

/*
 * An organisation's release wait (Giving slice 3a, call S7), as You collect's trust limits are for a
 * person (collect-trust.ts): a gift's share waits `delayHours`, halved once per clean day. A clean
 * day is a completed Lagos day on which the organisation had at least one successful gift and no bad
 * event. Counting starts at the later of the organisation's `created_at` day and the Lagos day after
 * its latest bad event (a past suspension counts even after staff restore it, owner 11 Dec), so
 * every day after that start is free of bad events by construction: only gift days need counting.
 * The caller (Task 8's schedule) reads it under the organisation lock.
 */

const DAY_MS = 86_400_000;

const msOf = (text: string | null) => (text ? new Date(Number(text)) : null);

/**
 * When the organisation was last suspended, at or before `before`; null if never. A restore clears
 * `suspended_at` but keeps `last_suspended_at`, so the later of the two is the latest suspension.
 */
// 3b: the first-withdrawal cap reads this too, so "first withdrawal since the latest suspension" matches.
export async function latestOrganisationSuspensionAt(
  tx: Database | Tx,
  organisationId: string,
  before: Date = new Date(),
): Promise<Date | null> {
  const at = sql`${before.toISOString()}::timestamptz`;
  const result = await tx.execute<{ at_ms: string | null }>(sql`
    SELECT floor(extract(epoch FROM GREATEST(
      CASE WHEN o.last_suspended_at <= ${at} THEN o.last_suspended_at END,
      CASE WHEN o.suspended_at <= ${at} THEN o.suspended_at END
    )) * 1000)::bigint::text AS at_ms
      FROM giving_organisations o WHERE o.id = ${organisationId}`);
  return msOf(result.rows[0]?.at_ms ?? null);
}

/**
 * When the organisation's latest bad event happened, at or before `before`; null if none. A bad
 * event is its latest suspension (`latestOrganisationSuspensionAt`) or a refused bank name review
 * (`decided_at`).
 * SEAM(slice 4): gift refunds and disputes are bad events too
 */
async function latestBadEventAt(
  tx: Database | Tx,
  organisationId: string,
  before: Date,
): Promise<Date | null> {
  const at = sql`${before.toISOString()}::timestamptz`;
  const review = await tx.execute<{ at_ms: string | null }>(sql`
    SELECT floor(extract(epoch FROM max(r.decided_at)) * 1000)::bigint::text AS at_ms
      FROM collect_bank_name_reviews r
     WHERE r.organisation_id = ${organisationId} AND r.status = 'refused' AND r.decided_at <= ${at}`);
  const times = [
    await latestOrganisationSuspensionAt(tx, organisationId, before),
    msOf(review.rows[0]?.at_ms ?? null),
  ].filter((time): time is Date => time !== null);
  return times.length
    ? new Date(Math.max(...times.map((time) => time.getTime())))
    : null;
}

/**
 * The organisation's clean gift days before today (Lagos), counting no further than `cap`. Days
 * start at the later of its `created_at` day and the day after its latest bad event's day; a day
 * counts if a gift with `status = 'successful'` was verified on it. Bounded: one
 * `giving_gifts_organisation_created` probe per day counted, `cap + 1` at most.
 */
export async function cleanGiftDays(
  tx: Database | Tx,
  organisationId: string,
  now: Date,
  cap: number,
): Promise<number> {
  if (cap <= 0) return 0;
  const created = await tx.execute<{ created_ms: string }>(sql`
    SELECT floor(extract(epoch FROM created_at) * 1000)::bigint::text AS created_ms
      FROM giving_organisations WHERE id = ${organisationId}`);
  const createdAt = msOf(created.rows[0]?.created_ms ?? null);
  if (!createdAt) throw new OperationError('GIVING_ORGANISATION_NOT_FOUND');
  const today = lagosDayStart(now);
  const badAt = await latestBadEventAt(tx, organisationId, now);
  const start = Math.max(
    lagosDayStart(createdAt).getTime(),
    badAt ? lagosDayStart(badAt).getTime() + DAY_MS : -Infinity,
  );
  if (start >= today.getTime()) return 0;
  const from = sql`${new Date(start).toISOString()}::timestamptz`;
  const until = sql`${today.toISOString()}::timestamptz`;
  // Each step finds the first successful gift on or after the next day's start, and takes its day.
  const firstGiftDay = (after: ReturnType<typeof sql>) => sql`
    (SELECT date_trunc('day', g.verified_at AT TIME ZONE 'Africa/Lagos') AT TIME ZONE 'Africa/Lagos'
       FROM giving_gifts g
      WHERE g.organisation_id = ${organisationId} AND g.status = 'successful'
        AND g.verified_at >= ${after} AND g.verified_at < ${until}
      ORDER BY g.verified_at LIMIT 1)`;
  const result = await tx.execute<{ n: number }>(sql`
    WITH RECURSIVE days (day_start, n) AS (
      SELECT ${firstGiftDay(from)}, 1
      UNION ALL
      SELECT ${firstGiftDay(sql`days.day_start + interval '24 hours'`)}, days.n + 1
        FROM days
       WHERE days.day_start IS NOT NULL AND days.n < ${cap}
    )
    SELECT count(day_start)::int AS n FROM days`);
  return result.rows[0]?.n ?? 0;
}

/** The wait, in hours, a gift settling now would get: `waitHoursFor(limits.delayHours, cleanGiftDays(...))`. */
export async function giftWaitHours(
  tx: Database | Tx,
  organisationId: string,
  now: Date,
  limits: Pick<GivingLimits, 'delayHours'>,
): Promise<number> {
  const needed = cleanDaysNeeded(limits.delayHours);
  return waitHoursFor(
    limits.delayHours,
    await cleanGiftDays(tx, organisationId, now, needed),
  );
}

/**
 * How much of the no-wait allowance the organisation has used: what givers gave (`amount_minor`) on
 * every gift that has a `share` row for it, in every status, so a share later cancelled or refunded
 * still counts and a refund can't refill it. Takes no lock: the caller holds the organisation lock.
 */
export async function giftAllowanceUsedMinor(
  tx: Tx,
  organisationId: string,
): Promise<bigint> {
  const result = await tx.execute<{ used: string }>(sql`
    SELECT COALESCE(SUM(g.amount_minor), 0)::text AS used
      FROM collect_transfers c
      JOIN giving_gifts g ON g.id = c.gift_id
     WHERE c.organisation_id = ${organisationId} AND c.kind = 'share'`);
  return BigInt(result.rows[0]?.used ?? '0');
}
