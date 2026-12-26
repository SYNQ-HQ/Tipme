import { isReservedHandle, suggestedHandles } from '@tipme/domain';
import { GETTING_STARTED_TYPES, type GettingStartedType } from '@tipme/mail';
import { sql, type SQL } from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import { announcementDailyUse, DAILY_LIMIT_LOCK } from './announcements.js';
import { normaliseEmail } from './email-address.js';
import { guarded } from './errors.js';
import { enqueueMail, type MailSealing } from './mail-queue.js';
import { activeReservation, isTaken } from './profiles.js';

/*
 * The four automatic emails (owner-approved, 26 Dec 2026), for people getting started. Each is
 * worked out from what is true now, so nobody is told to do what they have done:
 *
 * - `start_finish_page`: 1 day after signing up, with no page. Not for someone who is here for a
 *   business, a Giving organisation, the API or TipMe's own staff.
 * - `start_go_online`: 1 day after making a page that has never been online.
 * - `start_share_page`: 2 days online, no visit counted and no tip.
 * - `start_first_tip_ideas`: 7 days online and no tip.
 * - `start_next_tip`: the day after a first tip.
 *
 * Each goes to a person once, ever (the dedupe key), and one email of this sort a week, greetings and
 * news included. They share the announcements' daily limit and stand aside while one is going out.
 * Settings, bounces and deleted accounts are checked again when it is sent (mailGate).
 */

const DAY_MS = 86_400_000;
/** One a week: this long after the last of `WEEKLY_TYPES`. */
const WEEK_MS = 7 * DAY_MS;
/**
 * How long after its moment an email may still go: a week's wait and some days over. It also means
 * that turning the switch on mails only people whose moment is recent, not every old account.
 */
const WINDOW_MS = 10 * DAY_MS;
/** Emails that count as the week's one. A service notice doesn't: it isn't marketing. */
const WEEKLY_TYPES = [
  ...GETTING_STARTED_TYPES,
  'member_update',
  'announcement',
] as const;

type Person = {
  user_id: string;
  email: string;
  name: string | null;
  handle: string | null;
  bank_saved: boolean | null;
};

const dedupeKeyOf = (type: GettingStartedType, userId: string) =>
  `getting_started.${type}.${userId}`;

export interface GettingStartedResult {
  /** Emails handed to the mail queue in this run. */
  queued: number;
  /** True when an announcement is going out, so this run did nothing. */
  waiting: boolean;
}

/**
 * Queues every automatic email that is due, in one transaction. `visitsCounted` is the analytics
 * switch: while visits aren't counted, "no visit" isn't known, so nobody is told to share their page.
 */
export function queueGettingStartedMail(
  db: Database,
  sealing: MailSealing,
  input: { now: Date; visitsCounted?: boolean },
): Promise<GettingStartedResult> {
  const { now, visitsCounted = true } = input;
  const before = (ms: number) =>
    sql`${new Date(now.getTime() - ms).toISOString()}::timestamptz`;
  /** `at` was at least `days` ago, and not longer ago than the window after that. */
  const due = (at: SQL, days: number) =>
    sql`${at} <= ${before(days * DAY_MS)} AND ${at} > ${before(days * DAY_MS + WINDOW_MS)}`;

  const online = sql`p.page_state = 'live' AND p.status = 'active' AND p.rehearsal_run_id IS NULL`;
  const tipped = sql`EXISTS (SELECT 1 FROM tips t
    WHERE t.profile_id = p.id AND t.status = 'SUCCEEDED')`;
  const visited = sql`EXISTS (SELECT 1 FROM analytics_events e
    WHERE e.name = 'profile_viewed' AND e.handle = p.handle_lower AND NOT e.rehearsal
      AND e.at_minute >= date_trunc('minute', p.first_published_at))`;
  const hereForSomethingElse = sql`(
    EXISTS (SELECT 1 FROM businesses b WHERE b.created_by = u.id)
    OR EXISTS (SELECT 1 FROM business_managers m WHERE m.user_id = u.id AND m.removed_at IS NULL)
    OR EXISTS (SELECT 1 FROM giving_admins g WHERE g.user_id = u.id AND g.removed_at IS NULL)
    OR EXISTS (SELECT 1 FROM staff s WHERE s.user_id = u.id AND s.revoked_at IS NULL)
    OR EXISTS (SELECT 1 FROM api_keys k WHERE k.user_id = u.id)
    OR EXISTS (SELECT 1 FROM oauth_apps o WHERE o.owner_user_id = u.id))`;
  // The first tip that ever completed, so a later one is never called the first.
  const firstTip = sql`(SELECT min(t.completed_at) FROM tips t
    WHERE t.profile_id = p.id AND t.status = 'SUCCEEDED')`;
  // Sent back or disputed: not a thing to celebrate.
  const standingTip = sql`EXISTS (SELECT 1 FROM tips t
    WHERE t.profile_id = p.id AND t.status = 'SUCCEEDED'
      AND NOT EXISTS (SELECT 1 FROM tip_refunds r WHERE r.tip_id = t.id AND r.status <> 'FAILED')
      AND NOT EXISTS (SELECT 1 FROM disputes d WHERE d.tip_id = t.id))`;

  const rules: Record<GettingStartedType, SQL | null> = {
    start_finish_page: sql`p.id IS NULL AND ${due(sql`u.created_at`, 1)} AND NOT ${hereForSomethingElse}`,
    start_go_online: sql`p.page_state = 'not_live' AND p.first_published_at IS NULL
      AND p.status = 'active' AND p.rehearsal_run_id IS NULL AND ${due(sql`p.created_at`, 1)}`,
    start_share_page: visitsCounted
      ? sql`${online} AND ${due(sql`p.first_published_at`, 2)} AND NOT ${tipped} AND NOT ${visited}`
      : null,
    start_first_tip_ideas: sql`${online} AND ${due(sql`p.first_published_at`, 7)} AND NOT ${tipped}`,
    start_next_tip: sql`${online} AND ${due(firstTip, 1)} AND ${standingTip}`,
  };

  const people = async (
    tx: Tx,
    type: GettingStartedType,
    rule: SQL,
    limit: number,
  ) => {
    const { rows } = await tx.execute<Person>(sql`
      SELECT u.id AS user_id, u.email, p.display_name AS name, p.handle_lower AS handle,
             -- A page that isn't collected for is paid straight to its own bank.
             (p.collection_mode IS DISTINCT FROM 'collect' OR p.collect_verified_at IS NOT NULL
               OR EXISTS (SELECT 1 FROM payout_destinations d
                           WHERE d.profile_id = p.id AND d.replaced_at IS NULL
                             AND d.status IN ('usable', 'pending_review'))) AS bank_saved
        FROM users u
        LEFT JOIN profiles p ON p.user_id = u.id
        LEFT JOIN mail_preferences mp ON mp.user_id = u.id
       WHERE u.email IS NOT NULL AND u.email_verified_at IS NOT NULL
         AND u.deleted_at IS NULL AND u.status = 'active'
         -- Guides is their own switch; someone who turned tips and updates off wants neither.
         AND mp.engagement IS NOT FALSE AND mp.updates IS NOT FALSE
         AND ${rule}
         AND NOT EXISTS (SELECT 1 FROM mail_messages m
                          WHERE m.dedupe_key = ${dedupeKeyOf(type, '')} || u.id::text)
         AND NOT EXISTS (SELECT 1 FROM mail_messages m
                          WHERE m.user_id = u.id AND m.created_at > ${before(WEEK_MS)}
                            AND m.type IN (${sql.join(
                              WEEKLY_TYPES.map((t) => sql`${t}`),
                              sql`, `,
                            )}))
       ORDER BY u.created_at, u.id
       LIMIT ${limit}`);
    return rows;
  };

  return guarded(() =>
    db.transaction(async (tx) => {
      // One run, or one announcement batch, counts and queues at a time (queueAnnouncementBatch).
      await tx.execute(sql`SELECT pg_advisory_xact_lock(${DAILY_LIMIT_LOCK})`);
      const sending = await tx.execute(
        sql`SELECT 1 FROM announcements WHERE status = 'sending' LIMIT 1`,
      );
      if (sending.rows.length > 0) return { queued: 0, waiting: true };
      let { remaining } = await announcementDailyUse(tx, now);
      let queued = 0;
      const offered = new Set<string>();
      for (const type of GETTING_STARTED_TYPES) {
        const rule = rules[type];
        if (!rule || remaining === 0) continue;
        for (const person of await people(tx, type, rule, remaining)) {
          const to = normaliseEmail(person.email);
          if (!to) continue;
          const { created } = await enqueueMail(tx, sealing, {
            type,
            to,
            userId: person.user_id,
            data: await dataFor(tx, type, person, offered, now),
            dedupeKey: dedupeKeyOf(type, person.user_id),
            now,
          });
          if (!created) continue;
          queued += 1;
          remaining -= 1;
        }
      }
      return { queued, waiting: false };
    }),
  );
}

async function dataFor(
  tx: Tx,
  type: GettingStartedType,
  person: Person,
  offered: Set<string>,
  now: Date,
): Promise<Record<string, unknown>> {
  if (type === 'start_finish_page')
    return { username: await freeUsername(tx, person.email, offered, now) };
  const name = person.name;
  if (type === 'start_share_page') return { name, handle: person.handle };
  if (type === 'start_next_tip') return { name, bankSaved: person.bank_saved };
  return { name };
}

/**
 * The best username for this address that is free now, or null. It isn't held for them: someone may
 * take it first, and sign-up then says so. Never the same one to two people in one run.
 */
async function freeUsername(
  tx: Tx,
  email: string,
  offered: Set<string>,
  now: Date,
): Promise<string | null> {
  for (const handle of suggestedHandles(email)) {
    if (offered.has(handle) || isReservedHandle(handle)) continue;
    if (await activeReservation(tx, handle)) continue;
    if (await isTaken(tx, handle, now)) continue;
    offered.add(handle);
    return handle;
  }
  return null;
}
