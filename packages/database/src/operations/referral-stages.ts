import { sql, type SQL } from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import { guarded } from './errors.js';
import { getReferralSettings } from './referral-admin.js';
import type { ReferralScope } from './referral-check.js';
import { noticeStageMoves, warnNoticeFailed } from './referral-notices.js';
import { canonicalId } from './staff.js';

/*
 * Referral stages (spec 2026-12-08-referral-links-design §6, §7): moves each referred account
 * through signed up → page live → first tip → qualified, and raises the flags that need money, bank or business
 * facts (`same_bank`, `refunded_after_qualify`, `joined_business`). The other flags are raised at
 * sign-up (referrals.ts).
 * No reward and no commission is computed anywhere: a stage is only the time it was first reached.
 * Stages never go back, and an excluded referral never advances. Run by the daily job whatever the
 * switches say; safe to repeat.
 *
 * "Owned business" is a `business_managers` row with role 'owner' and `removed_at IS NULL`. For
 * the stages a business counts only from when the account joined it as an owner (that row's
 * `created_at`): its page live is no earlier than joining, and only its tips from then on count. An
 * account that joined a business already verified gets a `joined_business` flag (the co-owner route:
 * one busy business must not qualify every account added to it).
 * The qualifying rule reads tips as collect-trust.ts does: a tip counts when `status = 'SUCCEEDED'`
 * and it has no `tip_refunds` row that is not FAILED (`tip_refunds_one_per_tip`) and no `disputes`
 * row at all, whatever the dispute's outcome (`disputes_tip`).
 *
 * First tip (owner, 18 Dec 2026): the completed_at of the first tip that counts under that same rule
 * (and inside the window). It is never an amount. Qualified implies it: a referral that qualifies in
 * the same run gets both, and first tip is never later than qualified.
 *
 * Besides the daily run (the safety net), `advanceReferralsFor` moves one referral's stages straight
 * away, from the worker, after a tip completes, a page first goes live, a business is verified, or a
 * refund or dispute lands (each a queued outbox job, so it never fails or slows that path).
 */

const DEVICE_MARK_BATCH = 1000;

const at = (date: Date) => sql`${date.toISOString()}::timestamptz`;

/** The pages and businesses an account owns, by the alias of its user id. */
function ownedBy(user: string) {
  const id = sql.raw(user);
  return {
    profiles: sql`(SELECT p.id FROM profiles p WHERE p.user_id = ${id})`,
    businesses: sql`(SELECT m.business_id FROM business_managers m
        WHERE m.user_id = ${id} AND m.role = 'owner' AND m.removed_at IS NULL)`,
  };
}

/** A tip at, or for the team of, a location of a business `user` owns, made after they joined it. */
function businessTips(
  user: string,
  column: 'business_location_id' | 'team_location_id',
  extra: SQL,
): SQL {
  return sql`
    SELECT t.id, t.completed_at, t.gross_minor FROM tips t
      JOIN business_locations l ON l.id = t.${sql.raw(column)}
      JOIN business_managers m ON m.business_id = l.business_id
     WHERE m.user_id = ${sql.raw(user)} AND m.role = 'owner' AND m.removed_at IS NULL
       AND t.currency = 'NGN' AND t.completed_at >= m.created_at AND ${extra}`;
}

/**
 * Naira tips of the account `user` owns (the thresholds are kobo, so another currency can't be
 * compared, and it doesn't count toward the number of tips either): its pages, and tips at, or for
 * the team of, its businesses' locations from when it joined each business as an owner.
 */
function tipsOf(user: string, extra: SQL): SQL {
  const owned = ownedBy(user);
  return sql`
    SELECT t.id AS tip_id, t.completed_at, t.gross_minor FROM tips t
     WHERE t.profile_id IN ${owned.profiles} AND t.currency = 'NGN' AND ${extra}
    UNION
    ${businessTips(user, 'business_location_id', extra)}
    UNION
    ${businessTips(user, 'team_location_id', extra)}`;
}

const NO_REFUND_OR_DISPUTE = sql`
  NOT EXISTS (SELECT 1 FROM tip_refunds r WHERE r.tip_id = t.id AND r.status <> 'FAILED')
  AND NOT EXISTS (SELECT 1 FROM disputes d WHERE d.tip_id = t.id)`;

/** The stage counts one run returns: rows changed now. */
export interface ReferralStageMoves {
  pageLive: number;
  firstTip: number;
  qualified: number;
  flagged: number;
  noticed: number;
}

/**
 * Sets `page_live_at`, `first_tip_at`, `qualified_at` and the flags, for every referral that has not
 * reached them yet (or one referrer's, when `referrerUserId` is given, or the one referral of a
 * referred account, when `referredUserId` is). Counts are of rows changed now.
 * With `notices`, each stage's move and its in-app notices to the referrers are one transaction, so
 * a referral is told exactly once; a notice that fails is logged and never undoes the move.
 * Whatever `notices` is, the stages move exactly the same.
 */
export function advanceReferralStages(
  db: Database,
  input: {
    now: Date;
    referrerUserId?: string;
    referredUserId?: string;
    notices?: boolean;
  },
): Promise<ReferralStageMoves> {
  const { now } = input;
  let noticed = 0;
  /** Referrals whose first tip the qualified statement filled (see there). */
  let filledFirstTip = 0;
  type Moved = { id: string; first_tip_filled?: boolean };
  /**
   * Runs a stage's UPDATE … RETURNING a.id; with notices on, tells the referrers in the same
   * transaction. A row the qualified statement also gave its first tip (`first_tip_filled`) is told
   * its first tip before it is told it qualified, as the daily run tells them in order.
   */
  const moved = async (
    stage: 'page_live' | 'first_tip' | 'qualified',
    update: (executor: Database | Tx) => Promise<{ rows: Moved[] }>,
  ): Promise<number> => {
    const tell = async (tx: Tx, rows: Moved[]) => {
      const filled = rows.filter((row) => row.first_tip_filled === true);
      try {
        noticed += await tx.transaction(async (sp) => {
          let written = 0;
          if (filled.length > 0)
            written += await noticeStageMoves(sp, {
              stage: 'first_tip',
              attributionIds: filled.map((row) => row.id),
              now,
            });
          return (
            written +
            (await noticeStageMoves(sp, {
              stage,
              attributionIds: rows.map((row) => row.id),
              now,
            }))
          );
        });
      } catch (error) {
        warnNoticeFailed(error);
      }
    };
    const count = (rows: Moved[]) => {
      filledFirstTip += rows.filter(
        (row) => row.first_tip_filled === true,
      ).length;
      return rows.length;
    };
    if (!input.notices) return count((await update(db)).rows);
    return db.transaction(async (tx) => {
      const { rows } = await update(tx);
      await tell(tx, rows);
      return count(rows);
    });
  };
  const only = (alias: string) => {
    const a = sql.raw(alias);
    return sql`${
      input.referrerUserId
        ? sql`AND ${a}.referrer_user_id = ${input.referrerUserId}::uuid`
        : sql``
    } ${
      input.referredUserId
        ? sql`AND ${a}.user_id = ${input.referredUserId}::uuid`
        : sql``
    }`;
  };
  return guarded(async () => {
    const settings = await getReferralSettings(db);

    // Page live: the earliest of the page's first publication and an owned business's verification,
    // a business counting no earlier than when the account joined it as an owner.
    const live = await moved('page_live', (executor) =>
      executor.execute<{ id: string }>(sql`
      UPDATE referral_attributions a
         SET page_live_at = found.at
        FROM (
          SELECT x.id, LEAST(
            (SELECT min(p.first_published_at) FROM profiles p WHERE p.user_id = x.user_id),
            (SELECT min(GREATEST(b.verified_at, m.created_at)) FROM business_managers m
               JOIN businesses b ON b.id = m.business_id
              WHERE m.user_id = x.user_id AND m.role = 'owner' AND m.removed_at IS NULL
                AND b.verified_at IS NOT NULL)
          ) AS at
            FROM referral_attributions x
           WHERE x.page_live_at IS NULL AND x.excluded_at IS NULL ${only('x')}
        ) found
       WHERE a.id = found.id AND found.at IS NOT NULL
         AND a.page_live_at IS NULL AND a.excluded_at IS NULL
      RETURNING a.id`),
    );

    // The tips that count for a referral in `candidates` (alias c): SUCCEEDED naira tips inside the
    // window from sign-up, none refunded or disputed, each once however many ways the account owns it.
    const counting = sql`(${tipsOf(
      'c.user_id',
      sql`t.status = 'SUCCEEDED' AND t.completed_at >= c.created_at
          AND t.completed_at <= c.ends_at AND t.completed_at <= ${at(now)}
          AND ${NO_REFUND_OR_DISPUTE}`,
    )})`;
    // Qualified locks its candidates (in id order, so runs never deadlock) to read each one's
    // first_tip_at as it is now, not as the statement's snapshot had it: a run that set first tip
    // in between has told it, so this one must not count or tell it again.
    const candidates = (unreached: 'first_tip_at' | 'qualified_at') => sql`
        SELECT x.id, x.user_id, x.created_at, x.first_tip_at,
               x.created_at + make_interval(days => ${settings.windowDays}::int) AS ends_at
          FROM referral_attributions x
         WHERE x.${sql.raw(unreached)} IS NULL AND x.excluded_at IS NULL ${only('x')}
         ${unreached === 'qualified_at' ? sql`ORDER BY x.id FOR UPDATE OF x` : sql``}`;

    // First tip: the completed_at of the first tip that counts. Before qualified, so a referral that
    // qualifies in this run has its first tip too (and is told in order).
    const firstTip = await moved('first_tip', (executor) =>
      executor.execute<{ id: string }>(sql`
      WITH candidates AS (${candidates('first_tip_at')}),
      reached AS (
        SELECT c.id AS attribution_id, min(t.completed_at) AS at
          FROM candidates c CROSS JOIN LATERAL ${counting} t
         GROUP BY c.id
      )
      UPDATE referral_attributions a
         SET first_tip_at = reached.at
        FROM reached
       WHERE a.id = reached.attribution_id
         AND a.first_tip_at IS NULL AND a.excluded_at IS NULL
      RETURNING a.id`),
    );

    // Qualified: the completed_at of the tip at which both thresholds were first met, counting each
    // tip once (the UNION) however many ways the account owns it, inside the window from sign-up.
    // Qualified implies first tip: one still unset (a tip completing between the two statements)
    // takes the first counting tip here, and is counted and told as a first tip too, exactly once.
    const qualified = await moved('qualified', (executor) =>
      executor.execute<Moved>(sql`
      WITH candidates AS (${candidates('qualified_at')}),
      pool AS (
        SELECT c.id AS attribution_id, t.tip_id, t.completed_at, t.gross_minor
          FROM candidates c CROSS JOIN LATERAL ${counting} t
      ), running AS (
        SELECT attribution_id, completed_at,
               count(*) OVER w AS n, sum(gross_minor) OVER w AS total
          FROM pool
        WINDOW w AS (PARTITION BY attribution_id ORDER BY completed_at, tip_id)
      ), reached AS (
        SELECT attribution_id, min(completed_at) AS at,
               bool_and(c.first_tip_at IS NULL) AS first_tip_filled,
               (SELECT min(p.completed_at) FROM pool p
                 WHERE p.attribution_id = running.attribution_id) AS first_at
          FROM running JOIN candidates c ON c.id = running.attribution_id
         WHERE n >= ${settings.minTips} AND total >= ${String(settings.minTotalMinor)}::numeric
         GROUP BY attribution_id
      )
      UPDATE referral_attributions a
         SET qualified_at = reached.at,
             first_tip_at = COALESCE(a.first_tip_at, reached.first_at)
        FROM reached
       WHERE a.id = reached.attribution_id
         AND a.qualified_at IS NULL AND a.excluded_at IS NULL
      RETURNING a.id, reached.first_tip_filled`),
    );

    // Same bank account on both sides (any account the person or a business they own ever saved).
    const accountOf = (user: string) => {
      const owned = ownedBy(user);
      return sql`SELECT d.account_hash FROM payout_destinations d
        WHERE d.account_hash IS NOT NULL
          AND (d.profile_id IN ${owned.profiles} OR d.business_id IN ${owned.businesses})`;
    };
    const sameBank = await db.execute(sql`
      INSERT INTO referral_flags (id, attribution_id, kind, created_at)
      SELECT gen_random_uuid(), a.id, 'same_bank', ${at(now)}
        FROM referral_attributions a
       WHERE a.excluded_at IS NULL ${only('a')}
         AND NOT EXISTS (SELECT 1 FROM referral_flags f
                          WHERE f.attribution_id = a.id AND f.kind = 'same_bank')
         AND EXISTS (
           SELECT 1 FROM (${accountOf('a.user_id')}) referred
             JOIN (${accountOf('a.referrer_user_id')}) referrer
               ON referrer.account_hash = referred.account_hash)
      ON CONFLICT DO NOTHING
      RETURNING id`);

    // A refund or dispute that arrived after the referral qualified: the stage stays, staff look.
    const refunded = await db.execute(sql`
      INSERT INTO referral_flags (id, attribution_id, kind, created_at)
      SELECT gen_random_uuid(), a.id, 'refunded_after_qualify', ${at(now)}
        FROM referral_attributions a
       WHERE a.qualified_at IS NOT NULL AND a.excluded_at IS NULL ${only('a')}
         AND NOT EXISTS (SELECT 1 FROM referral_flags f
                          WHERE f.attribution_id = a.id AND f.kind = 'refunded_after_qualify')
         AND EXISTS (
           SELECT 1 FROM (${tipsOf(
             'a.user_id',
             sql`t.status = 'SUCCEEDED' AND t.completed_at >= a.created_at
                 AND t.completed_at <= a.qualified_at`,
           )}) t
           WHERE EXISTS (SELECT 1 FROM tip_refunds r WHERE r.tip_id = t.tip_id
                          AND r.status <> 'FAILED' AND r.created_at > a.qualified_at)
              OR EXISTS (SELECT 1 FROM disputes d WHERE d.tip_id = t.tip_id
                          AND d.created_at > a.qualified_at))
      ON CONFLICT DO NOTHING
      RETURNING id`);

    // Joined a business that was already verified: the co-owner route, for staff to look at.
    const joined = await db.execute(sql`
      INSERT INTO referral_flags (id, attribution_id, kind, created_at)
      SELECT gen_random_uuid(), a.id, 'joined_business', ${at(now)}
        FROM referral_attributions a
       WHERE a.excluded_at IS NULL ${only('a')}
         AND NOT EXISTS (SELECT 1 FROM referral_flags f
                          WHERE f.attribution_id = a.id AND f.kind = 'joined_business')
         AND EXISTS (
           SELECT 1 FROM business_managers m JOIN businesses b ON b.id = m.business_id
            WHERE m.user_id = a.user_id AND m.role = 'owner' AND m.removed_at IS NULL
              AND b.verified_at IS NOT NULL AND b.verified_at < m.created_at)
      ON CONFLICT DO NOTHING
      RETURNING id`);

    return {
      pageLive: live,
      firstTip: firstTip + filledFirstTip,
      qualified,
      flagged: sameBank.rows.length + refunded.rows.length + joined.rows.length,
      noticed,
    };
  });
}

/** The accounts `scope` belongs to that were referred and not excluded. */
function referredAccountsOf(scope: ReferralScope, id: string): SQL {
  const owners =
    'tipId' in scope
      ? sql`SELECT p.user_id FROM tips t JOIN profiles p ON p.id = t.profile_id
             WHERE t.id = ${id}::uuid
            UNION
            SELECT m.user_id FROM tips t
              JOIN business_locations l
                ON l.id = t.business_location_id OR l.id = t.team_location_id
              JOIN business_managers m ON m.business_id = l.business_id
             WHERE t.id = ${id}::uuid AND m.role = 'owner' AND m.removed_at IS NULL`
      : 'profileId' in scope
        ? sql`SELECT p.user_id FROM profiles p WHERE p.id = ${id}::uuid`
        : sql`SELECT m.user_id FROM business_managers m
               WHERE m.business_id = ${id}::uuid AND m.role = 'owner' AND m.removed_at IS NULL`;
  return sql`SELECT a.user_id FROM referral_attributions a
     WHERE a.excluded_at IS NULL AND a.user_id IN (${owners})
     ORDER BY a.user_id`;
}

/**
 * The instant path (owner, 18 Dec 2026): moves the stages of the referrals `scope` belongs to, each
 * scoped to its referred account, now rather than at the 01:00 run. A refund or dispute can't move a
 * stage back; asking after one only stops a later stage using that tip and raises the after-qualify
 * flag at once. With `notices` (the `referrals` switch), the moves are told in-app as the daily run
 * tells them, and never twice. Called from the worker after the change committed.
 */
export function advanceReferralsFor(
  db: Database,
  scope: ReferralScope,
  input: { now: Date; notices: boolean },
): Promise<ReferralStageMoves> {
  const total: ReferralStageMoves = {
    pageLive: 0,
    firstTip: 0,
    qualified: 0,
    flagged: 0,
    noticed: 0,
  };
  const id = canonicalId(Object.values(scope)[0] as string);
  return guarded(async () => {
    if (!id) return total;
    const accounts = await db.execute<{ user_id: string }>(
      referredAccountsOf(scope, id),
    );
    for (const { user_id: referredUserId } of accounts.rows) {
      const moved = await advanceReferralStages(db, {
        now: input.now,
        referredUserId,
        notices: input.notices,
      });
      for (const key of Object.keys(total) as (keyof ReferralStageMoves)[])
        total[key] += moved[key];
    }
    return total;
  });
}

/**
 * Deletes device marks past their `expires_at`, 1,000 at a time (spec §10). Safe to repeat: a
 * second run finds nothing. Runs whatever the switches say, like every retention job.
 */
export function purgeExpiredDeviceMarks(
  db: Database,
  input: { now: Date },
): Promise<{ deleted: number }> {
  return guarded(async () => {
    let deleted = 0;
    for (;;) {
      const result = await db.execute(sql`
        DELETE FROM referral_device_marks
         WHERE id IN (
           SELECT id FROM referral_device_marks
            WHERE expires_at <= ${at(input.now)}
            ORDER BY id
            LIMIT ${DEVICE_MARK_BATCH})
        RETURNING id`);
      deleted += result.rows.length;
      if (result.rows.length < DEVICE_MARK_BATCH) return { deleted };
    }
  });
}
