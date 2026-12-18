import { lagosDateOf, lagosDayStart } from '@tipme/domain';
import { sql } from 'drizzle-orm';
import type { Database } from '../client.js';
import { mailOwner } from './account-mail.js';
import { safeError } from './errors.js';
import type { MailSealing } from './mail-queue.js';
import { KIND_SQL, NAME_SQL } from './referral-admin-shared.js';

/*
 * The daily referral summary (spec 2026-12-10 §6): one email a day at most, for the Lagos day
 * before the run, to a referrer whose referrals moved (signed up, page live, first tip, qualified). Ordinary referrers read counts only; a BRM
 * covering that day also reads a handle or business name for each (at most 20, then "more").
 * Excluded referrals are neither counted nor named. A missed day is never sent later.
 */

const DAY_MS = 86_400_000;
/** The most names one email carries; the rest are counted as "more". */
const MAX_PEOPLE = 20;

type Stage = 'signed_up' | 'page_live' | 'first_tip' | 'qualified';

/** The Lagos day before `now`'s, from Lagos midnight to Lagos midnight. */
export function referralSummaryDay(now: Date): {
  day: string;
  from: Date;
  to: Date;
} {
  const to = lagosDayStart(now);
  const from = new Date(to.getTime() - DAY_MS);
  return { day: lagosDateOf(from), from, to };
}

/** Logs a summary that could not be queued, without any personal data; the rest still go. */
export function warnSummaryFailed(error: unknown): void {
  console.warn(
    JSON.stringify({
      level: 'warn',
      event: 'referral.summary_failed',
      ...safeError(error),
    }),
  );
}

/**
 * Queues the summary for every referrer with a non-excluded referral that signed up, went live or
 * qualified in the covered day. Each referrer is queued in its own transaction, so one failure
 * leaves the others alone; the dedupe key makes a retried run queue nothing twice.
 *
 * Each email lapses at the end of the Lagos day after the one it covers, so an outbox held back
 * (a mail outage, a paused provider) never sends a stale day later.
 *
 * A stage time that lands in a day already covered, through a threshold change or a late
 * confirmation that backdates it, is never counted in any summary's "that day" figures (it still
 * counts in later totals). The spec accepts this: a summary is never sent for a past day.
 */
export async function sendReferralSummaries(
  db: Database,
  sealing: MailSealing,
  input: { now: Date },
): Promise<{ referrers: number; queued: number; failed: number }> {
  const { day, from, to } = referralSummaryDay(input.now);
  const start = from.toISOString();
  const end = to.toISOString();
  // The end of the Lagos day after the covered one: the day the email is for.
  const expiresAt = new Date(to.getTime() + DAY_MS);
  const active = await db.execute<{ referrer_user_id: string }>(sql`
    SELECT DISTINCT a.referrer_user_id
      FROM referral_attributions a
     WHERE a.excluded_at IS NULL
       AND ((a.created_at >= ${start}::timestamptz AND a.created_at < ${end}::timestamptz)
         OR (a.page_live_at >= ${start}::timestamptz AND a.page_live_at < ${end}::timestamptz)
         OR (a.first_tip_at >= ${start}::timestamptz AND a.first_tip_at < ${end}::timestamptz)
         OR (a.qualified_at >= ${start}::timestamptz AND a.qualified_at < ${end}::timestamptz))`);
  let queued = 0;
  let failed = 0;
  for (const { referrer_user_id: userId } of active.rows) {
    try {
      const created = await db.transaction(async (tx) => {
        const off = await tx.execute(sql`
          SELECT 1 FROM mail_preferences
           WHERE user_id = ${userId}::uuid AND referral_summary = false`);
        if (off.rows.length > 0) return false;
        const counted = await tx.execute<{
          today_signed_up: number;
          today_page_live: number;
          today_first_tip: number;
          today_qualified: number;
          total_signed_up: number;
          total_page_live: number;
          total_first_tip: number;
          total_qualified: number;
        }>(sql`
          SELECT
            count(*) FILTER (WHERE a.created_at >= ${start}::timestamptz AND a.created_at < ${end}::timestamptz)::int AS today_signed_up,
            count(*) FILTER (WHERE a.page_live_at >= ${start}::timestamptz AND a.page_live_at < ${end}::timestamptz)::int AS today_page_live,
            count(*) FILTER (WHERE a.first_tip_at >= ${start}::timestamptz AND a.first_tip_at < ${end}::timestamptz)::int AS today_first_tip,
            count(*) FILTER (WHERE a.qualified_at >= ${start}::timestamptz AND a.qualified_at < ${end}::timestamptz)::int AS today_qualified,
            count(*) FILTER (WHERE a.created_at < ${end}::timestamptz)::int AS total_signed_up,
            count(*) FILTER (WHERE a.page_live_at < ${end}::timestamptz)::int AS total_page_live,
            count(*) FILTER (WHERE a.first_tip_at < ${end}::timestamptz)::int AS total_first_tip,
            count(*) FILTER (WHERE a.qualified_at < ${end}::timestamptz)::int AS total_qualified
            FROM referral_attributions a
           WHERE a.referrer_user_id = ${userId}::uuid AND a.excluded_at IS NULL`);
        const c = counted.rows[0];
        if (!c) return false;
        const data: Record<string, unknown> = {
          day,
          today: {
            signedUp: c.today_signed_up,
            pageLive: c.today_page_live,
            firstTip: c.today_first_tip,
            qualified: c.today_qualified,
          },
          totals: {
            signedUp: c.total_signed_up,
            pageLive: c.total_page_live,
            firstTip: c.total_first_tip,
            qualified: c.total_qualified,
          },
        };
        const brm = await tx.execute(sql`
          SELECT 1 FROM referral_brms b
           WHERE b.user_id = ${userId}::uuid AND b.starts_on <= ${day}::date
             AND (b.ends_on IS NULL OR b.ends_on >= ${day}::date)
           LIMIT 1`);
        if (brm.rows.length > 0) {
          const named = await tx.execute<{
            name: string | null;
            kind: 'person' | 'business';
            signed_up: boolean;
            page_live: boolean;
            first_tip: boolean;
            qualified: boolean;
          }>(sql`
            SELECT ${NAME_SQL} AS name, ${KIND_SQL} AS kind,
                   (a.created_at >= ${start}::timestamptz AND a.created_at < ${end}::timestamptz) AS signed_up,
                   COALESCE(a.page_live_at >= ${start}::timestamptz AND a.page_live_at < ${end}::timestamptz, false) AS page_live,
                   COALESCE(a.first_tip_at >= ${start}::timestamptz AND a.first_tip_at < ${end}::timestamptz, false) AS first_tip,
                   COALESCE(a.qualified_at >= ${start}::timestamptz AND a.qualified_at < ${end}::timestamptz, false) AS qualified
              FROM referral_attributions a
             WHERE a.referrer_user_id = ${userId}::uuid AND a.excluded_at IS NULL
               AND ((a.created_at >= ${start}::timestamptz AND a.created_at < ${end}::timestamptz)
                 OR (a.page_live_at >= ${start}::timestamptz AND a.page_live_at < ${end}::timestamptz)
                 OR (a.first_tip_at >= ${start}::timestamptz AND a.first_tip_at < ${end}::timestamptz)
                 OR (a.qualified_at >= ${start}::timestamptz AND a.qualified_at < ${end}::timestamptz))
             ORDER BY a.created_at, a.id`);
          data.people = named.rows.slice(0, MAX_PEOPLE).map((row) => {
            const stages: Stage[] = [];
            if (row.signed_up) stages.push('signed_up');
            if (row.page_live) stages.push('page_live');
            if (row.first_tip) stages.push('first_tip');
            if (row.qualified) stages.push('qualified');
            return { name: row.name, kind: row.kind, stages };
          });
          data.more = Math.max(0, named.rows.length - MAX_PEOPLE);
        }
        const mail = await mailOwner(tx, sealing, {
          userId,
          type: 'referral_summary',
          data,
          dedupeKey: `referral_summary.${userId}.${day}`,
          now: input.now,
          expiresAt,
        });
        return mail?.created === true;
      });
      if (created) queued += 1;
    } catch (error) {
      failed += 1;
      warnSummaryFailed(error);
    }
  }
  return { referrers: active.rows.length, queued, failed };
}
