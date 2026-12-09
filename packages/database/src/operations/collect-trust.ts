import { lagosDayStart } from '@tipme/domain';
import { sql } from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import type { CollectSettings } from './collect-settings.js';
import { OperationError } from './errors.js';

/*
 * You collect trust limits (spec 2026-12-05 §4.2, §4.3; ADR-0016, PROPOSED). A new collect tip's
 * share waits `delayHours`, halved once per clean day. A clean day is a completed Lagos day on which
 * the recipient had at least one settled tip and no bad event. Counting starts at the later of the
 * page's `created_at` (an account reset keeps it) and the Lagos day after the latest bad event, so
 * every day after that start is free of bad events by construction: only tip days need counting.
 * scheduleCollectTransfer reads it under the profile lock; collectStatus reads it for Withdraw.
 */

const DAY_MS = 86_400_000;

/** `delayHours` halved `cleanDays` times, in whole hours; below 1 hour it is 0. */
export function waitHoursFor(delayHours: number, cleanDays: number): number {
  const hours = Math.floor(delayHours / 2 ** cleanDays);
  return hours < 1 ? 0 : hours;
}

/** The fewest clean days that bring `delayHours` to no wait (24 → 5, 72 → 7, 0 → 0). */
export function cleanDaysNeeded(delayHours: number): number {
  let days = 0;
  while (waitHoursFor(delayHours, days) > 0) days += 1;
  return days;
}

const msOf = (text: string | null) => (text ? new Date(Number(text)) : null);

/**
 * When the recipient's latest bad event (spec §4.3) happened, at or before `before`; null if none.
 * Large tables are read through an index: disputes and staff refunds (small tables, with
 * `disputes_tip` and `tip_refunds_one_per_tip`) by the recipient's tips (`tips_profile_created`);
 * partner refunds and chargebacks by profile (`issues_reversed_profile`); page
 * suspensions and staff holds on transfers by subject (`audit_events_trust`); account takeover
 * freezes by profile (`withdrawal_holds`, a small table); same-bank flags by profile
 * (`issues_same_bank_profile`).
 * An anonymous report is not one: it counts only through what staff do about it.
 */
export async function latestBadEventAt(
  tx: Database | Tx,
  profileId: string,
  before: Date,
): Promise<Date | null> {
  const at = sql`${before.toISOString()}::timestamptz`;
  const result = await tx.execute<{ at_ms: string | null }>(sql`
    SELECT floor(extract(epoch FROM GREATEST(
      -- A dispute on their tip, when it opened, whatever its outcome (D11).
      (SELECT max(d.created_at) FROM tips t JOIN disputes d ON d.tip_id = t.id
        WHERE t.profile_id = ${profileId} AND d.created_at <= ${at}),
      -- A chargeback or partner refund: the issue it raised. openIssue fills subject.profileId from
      -- the attempt's tip (completeSubject), and refund_over_net sets it, so both shapes match.
      (SELECT max(i.opened_at) FROM issues i
        WHERE i.kind = 'payment_reversed' AND (i.subject->>'profileId') = ${profileId}
          AND i.opened_at <= ${at}),
      -- A staff refund, unless it failed.
      (SELECT max(r.created_at) FROM tips t JOIN tip_refunds r ON r.tip_id = t.id
        WHERE t.profile_id = ${profileId} AND r.status <> 'FAILED' AND r.created_at <= ${at}),
      -- Staff suspended the page, for any reason, even if later lifted.
      (SELECT max(e.created_at) FROM audit_events e
        WHERE e.action = 'page.suspended' AND e.subject_id = ${profileId}
          AND e.created_at <= ${at}),
      -- Staff froze their withdrawals over a reported account takeover, even if later released.
      (SELECT max(h.created_at) FROM withdrawal_holds h
        WHERE h.profile_id = ${profileId} AND h.reason = 'account_takeover'
          AND h.created_at <= ${at}),
      -- Staff held one of their transfers for review.
      (SELECT max(e.created_at)
         FROM collect_transfers c
         JOIN audit_events e ON e.action = 'collect_transfer.held'
                            AND e.subject_id = c.id::text
        WHERE c.profile_id = ${profileId} AND e.created_at <= ${at}),
      -- Their bank account was found on another page.
      (SELECT max(i.opened_at) FROM issues i
        WHERE i.kind = 'collect_same_bank' AND (i.subject->>'profileId') = ${profileId}
          AND i.opened_at <= ${at})
    )) * 1000)::bigint::text AS at_ms`);
  return msOf(result.rows[0]?.at_ms ?? null);
}

/**
 * The recipient's clean tip days before today (Lagos), counting no further than `cap`. Days start
 * at the later of their page's `created_at` day and the day after their latest bad event's day; a
 * day counts if it had a tip with `status = 'SUCCEEDED'` completed on it (direct or collect).
 * Bounded: one `tips_profile_completed` probe per day counted, `cap + 1` at most.
 */
export async function cleanTipDays(
  tx: Database | Tx,
  profileId: string,
  now: Date,
  cap: number,
): Promise<number> {
  if (cap <= 0) return 0;
  const created = await tx.execute<{ created_ms: string }>(sql`
    SELECT floor(extract(epoch FROM created_at) * 1000)::bigint::text AS created_ms
      FROM profiles WHERE id = ${profileId}`);
  const createdAt = msOf(created.rows[0]?.created_ms ?? null);
  if (!createdAt) throw new OperationError('PROFILE_NOT_FOUND');
  const today = lagosDayStart(now);
  const badAt = await latestBadEventAt(tx, profileId, now);
  const start = Math.max(
    lagosDayStart(createdAt).getTime(),
    badAt ? lagosDayStart(badAt).getTime() + DAY_MS : -Infinity,
  );
  if (start >= today.getTime()) return 0;
  const from = sql`${new Date(start).toISOString()}::timestamptz`;
  const until = sql`${today.toISOString()}::timestamptz`;
  // Each step finds the first settled tip on or after the next day's start, and takes its day.
  const firstTipDay = (after: ReturnType<typeof sql>) => sql`
    (SELECT date_trunc('day', t.completed_at AT TIME ZONE 'Africa/Lagos') AT TIME ZONE 'Africa/Lagos'
       FROM tips t
      WHERE t.profile_id = ${profileId} AND t.status = 'SUCCEEDED'
        AND t.completed_at >= ${after} AND t.completed_at < ${until}
      ORDER BY t.completed_at LIMIT 1)`;
  const result = await tx.execute<{ n: number }>(sql`
    WITH RECURSIVE days (day_start, n) AS (
      SELECT ${firstTipDay(from)}, 1
      UNION ALL
      SELECT ${firstTipDay(sql`days.day_start + interval '24 hours'`)}, days.n + 1
        FROM days
       WHERE days.day_start IS NOT NULL AND days.n < ${cap}
    )
    SELECT count(day_start)::int AS n FROM days`);
  return result.rows[0]?.n ?? 0;
}

/** The wait, in hours, a collect tip settling now would get (spec §4.2). */
export async function tipWaitHours(
  tx: Database | Tx,
  profileId: string,
  now: Date,
  settings: Pick<CollectSettings, 'delayHours'>,
): Promise<number> {
  const needed = cleanDaysNeeded(settings.delayHours);
  return waitHoursFor(
    settings.delayHours,
    await cleanTipDays(tx, profileId, now, needed),
  );
}

/**
 * How much of the no-wait allowance (spec §4.1) the recipient has used: what supporters tipped
 * (`tips.gross_minor`) on every tip that has a `share` row for them, in every status, so a share
 * later cancelled or refunded still counts and a refund can't refill it. Takes no lock: the caller
 * (scheduleCollectTransfer) holds the profile row lock.
 */
export async function collectAllowanceUsedMinor(
  tx: Database | Tx,
  profileId: string,
): Promise<bigint> {
  const result = await tx.execute<{ used: string }>(sql`
    SELECT COALESCE(SUM(t.gross_minor), 0)::text AS used
      FROM collect_transfers c
      JOIN tips t ON t.id = c.tip_id
     WHERE c.profile_id = ${profileId} AND c.kind = 'share'`);
  return BigInt(result.rows[0]?.used ?? '0');
}
