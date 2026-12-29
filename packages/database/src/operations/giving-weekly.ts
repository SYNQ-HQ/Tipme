import { sql } from 'drizzle-orm';
import type { Database } from '../client.js';
import { mailOwner } from './account-mail.js';
import { givingOwnerUserId } from './giving-access.js';
import { lagosEnd, lagosStart } from './giving-scope.js';
import { guarded } from './errors.js';
import type { MailSealing } from './mail-queue.js';
import { pageByPage, type OnPageFailure } from './page-by-page.js';
import { mondayOf, previousIsoWeek } from './reports.js';

// TipMe Giving, Task 15 (spec §6.6): the weekly summary email, Monday 07:00 Lagos on the existing
// weekly-reports job. Giving Pro organisations that turned it on, to their owner only: last Lagos
// week's successful total, count and top category. Never a giver's name or email. The caller
// skips it while the `giving` switch is off (as Task 13's Giving Pro jobs do).

const DAY_MS = 86_400_000;
const addDays = (day: string, days: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + days * DAY_MS)
    .toISOString()
    .slice(0, 10);

/**
 * Queues each summary once per organisation and ISO week (`giving_weekly:<org>:<week>`), so a
 * retried or repeated run queues nothing new. A week with no gifts sends nothing, as the personal
 * weekly report does. Suspended organisations get none.
 */
export function sendGivingWeeklySummaries(
  db: Database,
  sealing: MailSealing,
  now: Date,
  onOrganisationFailure?: OnPageFailure,
): Promise<{ queued: number }> {
  return guarded(async () => {
    const isoWeek = previousIsoWeek(now);
    const monday = mondayOf(isoWeek);
    const sunday = addDays(monday, 6);
    const rows = await db.execute<{
      id: string;
      name: string;
      n: number;
      total: string;
      top: string | null;
    }>(sql`
      WITH week AS (
        SELECT g.organisation_id, g.category_id, g.amount_minor
          FROM giving_gifts g
         WHERE g.status = 'successful'
           AND g.created_at >= ${lagosStart(monday)} AND g.created_at < ${lagosEnd(sunday)}
      )
      SELECT o.id, o.name, count(*)::int AS n, sum(w.amount_minor)::text AS total,
             (SELECT c.name FROM week t JOIN giving_categories c ON c.id = t.category_id
               WHERE t.organisation_id = o.id
               GROUP BY c.id, c.name
               ORDER BY sum(t.amount_minor) DESC, c.name, c.id LIMIT 1) AS top
        FROM giving_organisations o
        JOIN week w ON w.organisation_id = o.id
       WHERE o.plan = 'pro' AND o.weekly_summary AND o.status <> 'suspended'
       GROUP BY o.id, o.name
       ORDER BY o.id`);
    let queued = 0;
    await pageByPage(
      rows.rows,
      async (row) => {
        const userId = await givingOwnerUserId(db, row.id);
        if (!userId) return;
        const sent = await mailOwner(db, sealing, {
          userId,
          type: 'giving_weekly_summary',
          data: {
            organisationName: row.name,
            organisationId: row.id,
            isoWeek,
            totalMinor: row.total,
            giftCount: Number(row.n),
            topCategory: row.top,
          },
          dedupeKey: `giving_weekly:${row.id}:${isoWeek}`,
          now,
        });
        if (sent?.created) queued += 1;
      },
      onOrganisationFailure,
    );
    return { queued };
  });
}
