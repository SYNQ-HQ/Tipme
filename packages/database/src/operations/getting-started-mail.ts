import { bachsEnvironment, recordedProviderName } from '@tipme/contracts';
import { isReservedHandle, suggestedHandles } from '@tipme/domain';
import { GETTING_STARTED_TYPES, type GettingStartedType } from '@tipme/mail';
import { sql, type SQL } from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import { announcementDailyUse, DAILY_LIMIT_LOCK } from './announcements.js';
import {
  collectionModeOf,
  previewCollectionMode,
  screenCollectionMode,
  signUpCollectionMode,
} from './collection-mode.js';
import { normaliseEmail } from './email-address.js';
import { guarded } from './errors.js';
import { enqueueMail, type MailSealing } from './mail-queue.js';
import { readyForNewTips } from './payment-accounts.js';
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
 * The last three ask for tips, so they go only for a page checkout could take a tip for now.
 *
 * Each goes to a person once, ever, and one email of this sort a week, greetings and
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
/**
 * An email not sent this long after it was queued is dropped (a mail service that was down): what it
 * says may no longer be true, and it may be night. One never tried is worked out afresh next hour.
 */
const EXPIRES_MS = 3_600_000;
/** Dropped this many times, it is given up: a mail service down for days must not pile them up. */
const MAX_DROPPED = 5;
/** Emails that count as the week's one. A service notice doesn't: it isn't marketing. */
const WEEKLY_TYPES = [
  ...GETTING_STARTED_TYPES,
  'member_update',
  'announcement',
] as const;

/** The ones that ask for tips. */
const NEEDS_TIPS: ReadonlySet<GettingStartedType> = new Set([
  'start_share_page',
  'start_first_tip_ideas',
  'start_next_tip',
]);

type Person = {
  user_id: string;
  profile_id: string | null;
  email: string;
  name: string | null;
  handle: string | null;
  bank_saved: boolean | null;
  /** Earlier ones of this type dropped before they were tried. */
  dropped: number;
};

const dedupeKeyOf = (
  type: GettingStartedType,
  { user_id: userId, dropped }: Person,
) => `getting_started.${type}.${userId}${dropped > 0 ? `.${dropped + 1}` : ''}`;

export interface GettingStartedResult {
  /** Emails handed to the mail queue in this run. */
  queued: number;
  /** True when an announcement is going out, so this run did nothing. */
  waiting: boolean;
}

export interface GettingStartedInput {
  now: Date;
  /** The analytics switch. Off, "no visit" isn't known, so nobody is told to share their page. */
  visitsCounted: boolean;
  /** The copy's payment provider (PAYMENT_PROVIDER), to ask what checkout would. */
  paymentProvider: string;
  /** The `live_payments` switch. Off, nobody can tip, so nobody is told to ask for one. */
  paymentsOpen: boolean;
  /** The `you_collect` switch: whether a new page can take tips before it has a bank account. */
  youCollectOn: boolean;
}

/** Queues every automatic email that is due, in one transaction. */
export function queueGettingStartedMail(
  db: Database,
  sealing: MailSealing,
  input: GettingStartedInput,
): Promise<GettingStartedResult> {
  const { now, visitsCounted, paymentsOpen, youCollectOn } = input;
  const before = (ms: number) =>
    sql`${new Date(now.getTime() - ms).toISOString()}::timestamptz`;
  /** `at` was at least `days` ago, and not longer ago than the window after that. */
  const due = (at: SQL, days: number) =>
    sql`${at} <= ${before(days * DAY_MS)} AND ${at} > ${before(days * DAY_MS + WINDOW_MS)}`;

  const online = sql`p.page_state = 'live' AND p.status = 'active' AND p.rehearsal_run_id IS NULL`;
  const tipped = sql`EXISTS (SELECT 1 FROM tips t
    WHERE t.profile_id = p.id AND t.status = 'SUCCEEDED')`;
  const visited = sql`EXISTS (SELECT 1 FROM analytics_events e
    WHERE e.name = 'profile_viewed' AND NOT e.rehearsal
      -- Visits before a username change are under the old one.
      AND (e.handle = p.handle_lower OR e.handle IN (
        SELECT a.handle_lower FROM handle_aliases a WHERE a.profile_id = p.id))
      AND e.at_minute >= date_trunc('minute', p.first_published_at))`;
  // Removed since still counts: they came for that, not for a page of their own.
  const invited = (table: SQL) =>
    sql`EXISTS (SELECT 1 FROM ${table} i WHERE i.email_lower = lower(u.email)
      AND i.accepted_at IS NULL AND i.declined_at IS NULL AND i.revoked_at IS NULL
      AND i.expires_at > ${before(0)})`;
  const hereForSomethingElse = sql`(
    EXISTS (SELECT 1 FROM businesses b WHERE b.created_by = u.id)
    OR EXISTS (SELECT 1 FROM business_managers m WHERE m.user_id = u.id)
    OR EXISTS (SELECT 1 FROM giving_admins g WHERE g.user_id = u.id)
    OR EXISTS (SELECT 1 FROM staff s WHERE s.user_id = u.id)
    OR EXISTS (SELECT 1 FROM api_keys k WHERE k.user_id = u.id)
    OR EXISTS (SELECT 1 FROM oauth_apps o WHERE o.owner_user_id = u.id)
    OR ${invited(sql`business_invitations`)}
    OR ${invited(sql`giving_invitations`)})`;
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

  // Dropped without a try, so it can't have arrived.
  const dropped = sql`(m.status = 'expired' AND m.attempts = 0)`;

  const people = async (tx: Tx, type: GettingStartedType, rule: SQL) => {
    const { rows } = await tx.execute<Person>(sql`
      SELECT u.id AS user_id, p.id AS profile_id, u.email, p.display_name AS name, p.handle_lower AS handle,
             (p.collect_verified_at IS NOT NULL
               OR EXISTS (SELECT 1 FROM payout_destinations d
                           WHERE d.profile_id = p.id AND d.replaced_at IS NULL
                             AND d.status IN ('usable', 'pending_review'))) AS bank_saved,
             (SELECT count(*)::int FROM mail_messages m
               WHERE m.user_id = u.id AND m.type = ${type}) AS dropped
        FROM users u
        LEFT JOIN profiles p ON p.user_id = u.id
        LEFT JOIN mail_preferences mp ON mp.user_id = u.id
       WHERE u.email IS NOT NULL AND u.email_verified_at IS NOT NULL
         AND u.deleted_at IS NULL AND u.status = 'active'
         -- Guides is their own switch; someone who turned tips and updates off wants neither.
         AND mp.engagement IS NOT FALSE AND mp.updates IS NOT FALSE
         AND ${rule}
         AND NOT EXISTS (SELECT 1 FROM mail_messages m
                          WHERE m.user_id = u.id AND m.type = ${type} AND NOT ${dropped})
         AND (SELECT count(*) FROM mail_messages m
               WHERE m.user_id = u.id AND m.type = ${type}) < ${MAX_DROPPED}
         AND NOT EXISTS (SELECT 1 FROM mail_messages m
                          WHERE m.user_id = u.id AND m.created_at > ${before(WEEK_MS)}
                            AND NOT ${dropped}
                            AND m.type IN (${sql.join(
                              WEEKLY_TYPES.map((t) => sql`${t}`),
                              sql`, `,
                            )}))
       ORDER BY u.created_at, u.id`);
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
      const bankLater =
        (await signUpCollectionMode(tx, youCollectOn)) === 'collect';
      for (const type of GETTING_STARTED_TYPES) {
        const rule = rules[type];
        if (!rule || remaining <= 0) continue;
        if (NEEDS_TIPS.has(type) && !paymentsOpen) continue;
        for (const person of await people(tx, type, rule)) {
          if (remaining <= 0) break;
          if (
            NEEDS_TIPS.has(type) &&
            !(await canTakeTips(tx, person.profile_id!, input))
          )
            continue;
          const to = normaliseEmail(person.email);
          if (!to) continue;
          const { created } = await enqueueMail(tx, sealing, {
            type,
            to,
            userId: person.user_id,
            data:
              type === 'start_finish_page'
                ? {
                    username: await freeUsername(
                      tx,
                      person.email,
                      offered,
                      now,
                    ),
                    bankLater,
                  }
                : await dataFor(tx, type, person),
            dedupeKey: dedupeKeyOf(type, person),
            expiresAt: new Date(now.getTime() + EXPIRES_MS),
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

/**
 * Whether checkout could take a tip for this page now, by its own rules (readyForNewTips), asked as
 * the API's tipReadiness does for a public page.
 */
async function canTakeTips(
  tx: Tx,
  profileId: string,
  { paymentProvider, youCollectOn }: GettingStartedInput,
): Promise<boolean> {
  const environment = bachsEnvironment(paymentProvider);
  const provider = recordedProviderName(paymentProvider);
  const inputs = {
    profileId,
    switchOn: youCollectOn,
    provider,
    environment: environment ?? 'sandbox',
  };
  return readyForNewTips(tx, profileId, {
    startsSoon: async () => (await screenCollectionMode(tx, inputs)).startsSoon,
    ...(environment && {
      requiredAccount: { provider, environment },
      modeOf: () => previewCollectionMode(tx, inputs),
    }),
  });
}

/** What the emails about someone's own page say. */
async function dataFor(
  tx: Tx,
  type: GettingStartedType,
  { name, handle, ...person }: Person,
): Promise<Record<string, unknown>> {
  if (type === 'start_share_page') return { name, handle };
  if (type === 'start_next_tip') {
    // A page that isn't collected for is paid straight to its own bank.
    const direct =
      (await collectionModeOf(tx, person.profile_id!)) === 'direct';
    return { name, bankSaved: direct || person.bank_saved === true };
  }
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
