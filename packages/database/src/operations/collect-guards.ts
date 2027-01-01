import { createHash } from 'node:crypto';
import { COLLECT_COPY } from '@tipme/contracts';
import { lagosDayStart, lagosDayWords } from '@tipme/domain';
import { sql, type SQL } from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import { notifications, profiles, tipQuotes } from '../schema.js';
import {
  disputeReviewSql,
  HELD_ACCOUNTS,
  heldParts,
  onOldAccountSql,
  refundHeldSql,
} from './balance.js';
import { collectSettingsInForce } from './collect-settings.js';
import { collectAllowanceUsedMinor, tipWaitHours } from './collect-trust.js';
import type { CollectionMode } from './collection-mode.js';
import { guarded, OperationError } from './errors.js';
import { enqueueMail, type MailSealing } from './mail-queue.js';
import { alertAccountProblem } from './phone-alerts.js';

/*
 * You collect's guards (plan Task 12; spec §2.1, §8, §9, §10; ADR-0016, PROPOSED). Money TipMe holds
 * for a recipient who hasn't added bank details is capped: once `cap_minor` is held, or `cap_days`
 * have passed since the first waiting tip, whichever first, their page takes no new tips until they
 * are verified (Task 13 sets `collect_verified_at`). They are reminded on the reminder days. A
 * collect recipient's first withdrawal is capped, and each Lagos day's withdrawals are
 * limited until ID checks exist. Every number is the admin setting in force, read when used. A direct
 * recipient is never touched by any of it.
 */

const DAY_MS = 86_400_000;

/** A share whose money TipMe still holds: not yet paid to the recipient, nor cancelled. */
const HELD_SHARE = sql.raw(`('waiting', 'ready', 'sent', 'unknown', 'review')`);

export interface CollectStatusResult {
  mode: CollectionMode;
  /** The name and bank account were verified (`collect_verified_at`, Task 13). */
  verified: boolean;
  /** What TipMe holds for them now, with any tip from abroad still in dollars (HELD_ACCOUNTS). */
  heldMinor: bigint;
  /** Held while they have no verified bank account: "Kept for you until you add your bank account". */
  keptMinor: bigint;
  /** Held once verified, or still on the account they moved from: "On its way to you". */
  onItsWayMinor: bigint;
  /** RM7: held while a refund of one of their tips is settled (neither of the two above). */
  refundHeldMinor: bigint;
  /**
   * RM11: held in shares in review for a dispute on their tip (none of the three above). The
   * dispute notice includes it (collectDisputeHeldMinor).
   */
  disputeReviewMinor: bigint;
  /** When the oldest tip whose share TipMe still holds settled. */
  firstWaitingAt: Date | null;
  /**
   * S4: when the holding cap's days started (`collect_waiting_since`): the first waiting tip while
   * not verified, fixed until verification. A refund never moves it.
   */
  waitingSince: Date | null;
  /** The page takes no new tips (holding cap reached, not verified). */
  paused: boolean;
  pausedReason: 'amount' | 'days' | null;
  /** When the days part of the cap is reached, while unverified with money waiting. */
  pauseOn: Date | null;
  /** The most their next withdrawal may be, while it is their first since verification. */
  firstWithdrawalCapMinor: bigint | null;
  /** Their limit per Lagos day, for every collect account until ID checks exist (spec §4.4); else null. */
  dailyLimitMinor: bigint | null;
  /** The no-wait allowance in force (the setting); 0 for a direct recipient. */
  allowanceMinor: bigint;
  /**
   * What is left of the no-wait allowance (spec §4.1): the allowance setting less what supporters
   * tipped on the page's shares so far, never below 0. 0 for a direct recipient.
   */
  allowanceLeftMinor: bigint;
  /**
   * The wait a tip arriving now would get (spec §4.2, ruling R1): 0 while the allowance has room,
   * else the delay halved once per clean day. Null when it doesn't apply: zero delay hours, or not
   * on You collect.
   */
  newAccountDelay: { hours: number } | null;
}

interface Facts {
  mode: CollectionMode;
  verifiedAt: Date | null;
  heldMinor: bigint;
  refundHeldMinor: bigint;
  disputeReviewMinor: bigint;
  firstWaitingAt: Date | null;
  waitingSince: Date | null;
  /** Withdrawals asked for and not failed, since verification (all of them before it). */
  withdrawals: number;
  /**
   * What followed them from an older account and hasn't been withdrawn since, as of the start of the day.
   * It was theirs to withdraw without these limits before they moved, so it stands on top of them; it is
   * counted as the first to leave.
   */
  carriedMinor: bigint;
  /** Still on the account they moved from: never held by TipMe, so never in `heldMinor`. */
  movingMinor: bigint;
}

/**
 * A person's own withdrawals from their receive-only account, as payouts aliased `o`: their tips',
 * and (public API step 9, approved default Q7, review I-6) the App earnings of the apps they own,
 * which leave the same account under the same limits and count against the same day.
 */
const ownPayouts = (profile: SQL): SQL => sql`(o.profile_id = ${profile}
  OR o.oauth_app_id IN (SELECT oa.id FROM oauth_apps oa JOIN profiles op ON op.user_id = oa.owner_user_id
                         WHERE op.id = ${profile}))`;

const msOf = (text: string | null) => (text ? new Date(Number(text)) : null);

async function factsOf(
  db: Database | Tx,
  profileId: string,
  now: Date,
): Promise<Facts> {
  const result = await db.execute<{
    mode: string | null;
    verified_ms: string | null;
    held: string;
    refund_held: string;
    dispute_review: string;
    first_ms: string | null;
    waiting_ms: string | null;
    withdrawals: number;
    carried: string;
    moving: string;
  }>(sql`
    SELECT ${profiles.collectionMode} AS mode,
           (extract(epoch FROM profiles.collect_verified_at) * 1000)::bigint::text AS verified_ms,
           (SELECT COALESCE(SUM(CASE WHEN e.side = 'debit' THEN e.amount_minor ELSE -e.amount_minor END), 0)
              FROM ledger_entries e JOIN ledger_accounts a ON a.id = e.account_id
             WHERE a.code IN ${HELD_ACCOUNTS} AND a.profile_id = profiles.id)::text AS held,
           ${refundHeldSql(sql`profiles.id`)}::text AS refund_held,
           ${disputeReviewSql(sql`profiles.id`)}::text AS dispute_review,
           (SELECT (extract(epoch FROM min(t.completed_at)) * 1000)::bigint::text
              FROM collect_transfers c JOIN tips t ON t.id = c.tip_id
             WHERE c.profile_id = profiles.id AND c.kind = 'share' AND c.status IN ${HELD_SHARE}) AS first_ms,
           -- Fix round 1 (I2): the stored clock, else the oldest held tip's, so a clock left unset
           -- (a share booked by older code during the deploy) never switches the cap off.
           (extract(epoch FROM COALESCE(profiles.collect_waiting_since,
              (SELECT min(t.completed_at)
                 FROM collect_transfers c JOIN tips t ON t.id = c.tip_id
                WHERE c.profile_id = profiles.id AND c.kind = 'share' AND c.status IN ${HELD_SHARE})))
             * 1000)::bigint::text AS waiting_ms,
           (SELECT count(*)::int FROM payouts o
             WHERE ${ownPayouts(sql`profiles.id`)} AND o.status <> 'FAILED'
               AND (profiles.collect_verified_at IS NULL
                    OR o.created_at >= profiles.collect_verified_at)) AS withdrawals,
           (SELECT GREATEST(COALESCE(SUM(m.amount_minor), 0) - COALESCE((
                     SELECT SUM(o.amount_minor + o.user_fee_minor) FROM payouts o
                      WHERE ${ownPayouts(sql`profiles.id`)} AND o.status <> 'FAILED'
                        AND o.created_at >= min(m.created_at)
                        AND o.created_at < ${lagosDayStart(now).toISOString()}::timestamptz), 0), 0)
              FROM collect_transfers m
             WHERE m.profile_id = profiles.id AND m.kind = 'moved' AND m.status = 'paid')::text AS carried,
           ${onOldAccountSql(sql`profiles.id`)}::text AS moving
      FROM profiles
     WHERE profiles.id = ${profileId}`);
  const row = result.rows[0];
  if (!row) throw new OperationError('PROFILE_NOT_FOUND');
  return {
    mode: row.mode === 'collect' ? 'collect' : 'direct',
    verifiedAt: msOf(row.verified_ms),
    heldMinor: BigInt(row.held),
    refundHeldMinor: BigInt(row.refund_held),
    disputeReviewMinor: BigInt(row.dispute_review),
    firstWaitingAt: msOf(row.first_ms),
    waitingSince: msOf(row.waiting_ms),
    withdrawals: row.withdrawals,
    carriedMinor: BigInt(row.carried),
    movingMinor: BigInt(row.moving),
  };
}

/**
 * A recipient's You collect state now, from the settings in force. Never writes. The withdrawal
 * first withdrawal after verification is capped (ruling P32), and the daily limit holds for every
 * collect account until ID checks exist (spec §4.4), verified or not.
 */
export async function collectStatus(
  db: Database | Tx,
  profileId: string,
  now: Date,
): Promise<CollectStatusResult> {
  const [facts, settings] = await Promise.all([
    factsOf(db, profileId, now),
    collectSettingsInForce(db, now),
  ]);
  const collecting = facts.mode === 'collect';
  const verified = facts.verifiedAt !== null;
  // The cap holds only money waiting for bank details: a verified recipient's moves on (§5).
  const capped = collecting && !verified;
  // S4: from the stored clock, not the oldest tip still held, so a refund never moves the day.
  const pauseOn =
    capped && facts.waitingSince
      ? new Date(facts.waitingSince.getTime() + settings.capDays * DAY_MS)
      : null;
  const pausedReason =
    capped && facts.heldMinor > 0n && facts.heldMinor >= settings.capMinor
      ? 'amount'
      : pauseOn && now.getTime() >= pauseOn.getTime()
        ? 'days'
        : null;
  const allowanceLeftMinor = collecting
    ? maxZero(
        settings.allowanceMinor -
          (await collectAllowanceUsedMinor(db, profileId)),
      )
    : 0n;
  const parts = heldParts(
    facts.heldMinor,
    facts.refundHeldMinor,
    verified,
    facts.disputeReviewMinor,
  );
  return {
    mode: facts.mode,
    verified,
    heldMinor: facts.heldMinor,
    ...parts,
    onItsWayMinor: parts.onItsWayMinor + facts.movingMinor,
    firstWaitingAt: facts.firstWaitingAt,
    waitingSince: capped ? facts.waitingSince : null,
    paused: pausedReason !== null,
    pausedReason,
    pauseOn,
    firstWithdrawalCapMinor:
      collecting && facts.withdrawals === 0
        ? settings.firstWithdrawalCapMinor + facts.carriedMinor
        : null,
    dailyLimitMinor: collecting
      ? settings.newDailyLimitMinor + facts.carriedMinor
      : null,
    allowanceMinor: collecting ? settings.allowanceMinor : 0n,
    allowanceLeftMinor,
    newAccountDelay:
      !collecting || settings.delayHours <= 0
        ? null
        : {
            hours:
              allowanceLeftMinor > 0n
                ? 0
                : await tipWaitHours(db, profileId, now, settings),
          },
  };
}

const maxZero = (value: bigint) => (value > 0n ? value : 0n);

/**
 * A collect tip to this profile that isn't final yet (ruling P34), as a SQL condition on `tips`
 * joined to its `tip_quotes`: paid and being confirmed, or awaiting payment with an attempt still
 * live. An attempt whose checkout has opened, or is being opened, or whose outcome is unknown
 * (STARTING, INITIATED, PENDING, UNKNOWN) counts whatever its quote's expiry, as a checkout
 * outlives its quote and a late success is still booked. One still CREATED (no checkout opened)
 * counts only until its quote expires: no checkout can open after that, so an abandoned intent
 * stops holding room. Mirrors `balanceQuery`'s "confirming", widened to every live attempt.
 */
function unfinishedTip(now: Date) {
  return sql`(tips.status = 'PENDING_VERIFICATION'
    OR (tips.status = 'AWAITING_PAYMENT' AND EXISTS (
          SELECT 1 FROM payment_attempts pa
           WHERE pa.intent_id = tips.intent_id
             AND (pa.status IN ('STARTING', 'INITIATED', 'PENDING', 'UNKNOWN')
                  OR (pa.status = 'CREATED'
                      AND tip_quotes.expires_at > ${now.toISOString()}::timestamptz)))))`;
}

/** Unfinished collect intents one supporter address may hold on a page at once (ruling P34). */
export const UNFINISHED_INTENTS_PER_ADDRESS = 2;

/**
 * The holding cap's upper bound (spec §2.1 step 7, rulings P31 and P34; fix rounds 2 and 3), for a
 * tip to an unverified collect page: what is held, plus the recipient's net on every collect tip
 * that isn't final yet (`unfinishedTip`), plus this tip's net, may never exceed `cap_minor`. The
 * net counted is the tip's whole net to the recipient, before any business share is taken from it:
 * on purpose, as counting too much only errs safe. Bare quotes never count: they are anonymous and
 * free, so counting them would let anyone block a page. The quote asks this as a courtesy; the
 * intent's ask (`binding`) is the one that holds, after taking the profile row lock, so intents
 * made at once are counted one after another and together never overshoot. At the intent one
 * supporter address (`addressKey`) may also hold at most `UNFINISHED_INTENTS_PER_ADDRESS`
 * unfinished intents on the page, so one person's abandoned checkouts can't keep it paused. Every
 * refusal is the same `PAGE_PAUSED`, paused, no room or too many from one address alike, so trying
 * amounts reveals nothing about what is held (§2.2). A verified page has no cap, and is never
 * locked here.
 */
export async function refuseOverHoldingCap(
  tx: Tx,
  i: {
    profileId: string;
    now: Date;
    /** This tip's net to the recipient. */
    addMinor: bigint;
    /** The intent's check: take the profile lock first. */
    binding: boolean;
    /** At the intent: the keyed hash of the supporter's address, when it is known. */
    addressKey?: string | undefined;
  },
): Promise<void> {
  const [mark] = (
    await tx.execute<{ verified: boolean }>(
      sql`SELECT profiles.collect_verified_at IS NOT NULL AS verified
            FROM profiles WHERE profiles.id = ${i.profileId}`,
    )
  ).rows;
  if (!mark || mark.verified) return;
  if (i.binding)
    await tx.execute(
      sql`SELECT 1 FROM profiles WHERE profiles.id = ${i.profileId} FOR UPDATE`,
    );
  // Tips still being paid are read BEFORE held money, and the order matters. Each statement sees
  // what had committed when it began (READ COMMITTED), and a booking moves a tip from one to the
  // other in one commit. Read in this order, a booking committing between the two is counted twice
  // (safe: a refusal); the other way round it would be in neither, and the cap could be overshot.
  const open = await tx.execute<{ pending: string; mine: number }>(sql`
    SELECT COALESCE(SUM(tip_quotes.recipient_net_minor), 0)::text AS pending,
           count(*) FILTER (WHERE payment_intents.address_key = ${i.addressKey ?? null})::int AS mine
      FROM tips
      JOIN payment_intents ON payment_intents.id = tips.intent_id
      JOIN tip_quotes ON tip_quotes.id = payment_intents.quote_id
     WHERE tips.profile_id = ${i.profileId}
       AND ${tipQuotes.collectionMode} = 'collect'
       AND ${unfinishedTip(i.now)}`);
  const pending = BigInt(open.rows[0]?.pending ?? '0');
  const status = await collectStatus(tx, i.profileId, i.now);
  // Verified while this waited for the lock: no cap any more.
  if (status.verified) return;
  if (status.paused) throw new OperationError('PAGE_PAUSED');
  if (
    i.binding &&
    i.addressKey &&
    (open.rows[0]?.mine ?? 0) >= UNFINISHED_INTENTS_PER_ADDRESS
  )
    throw new OperationError('PAGE_PAUSED');
  const settings = await collectSettingsInForce(tx, i.now);
  if (status.heldMinor + pending + i.addMinor > settings.capMinor)
    throw new OperationError('PAGE_PAUSED');
}

/**
 * What a collect recipient may still withdraw under the new-account guards (spec §8), at `now`:
 * the first-withdrawal cap while they have none, and what is left of the Lagos day's limit while
 * their account is young (withdrawals asked for and not failed count, their fee included). Null
 * where a guard doesn't apply, and both null for a direct recipient. Called under the profile lock
 * a withdrawal request holds, so two at once can't both use the same room.
 */
export async function collectWithdrawalRoom(
  tx: Database | Tx,
  profileId: string,
  now: Date,
): Promise<{
  firstCapMinor: bigint | null;
  dailyLimitMinor: bigint | null;
  dailyLeftMinor: bigint | null;
}> {
  const status = await collectStatus(tx, profileId, now);
  if (status.dailyLimitMinor === null)
    return {
      firstCapMinor: status.firstWithdrawalCapMinor,
      dailyLimitMinor: null,
      dailyLeftMinor: null,
    };
  const start = lagosDayStart(now);
  const end = new Date(start.getTime() + DAY_MS);
  const result = await tx.execute<{ spent: string }>(sql`
    SELECT COALESCE(SUM(o.amount_minor + o.user_fee_minor), 0)::text AS spent
      FROM payouts o
     WHERE ${ownPayouts(sql`${profileId}::uuid`)} AND o.status <> 'FAILED'
       AND o.created_at >= ${start.toISOString()}::timestamptz
       AND o.created_at < ${end.toISOString()}::timestamptz`);
  const spent = BigInt(result.rows[0]?.spent ?? '0');
  const left = status.dailyLimitMinor - spent;
  return {
    firstCapMinor: status.firstWithdrawalCapMinor,
    dailyLimitMinor: status.dailyLimitMinor,
    dailyLeftMinor: left > 0n ? left : 0n,
  };
}

/** Refuses an amount above the room left (the limit rides as the error's detail, for its words). */
export function refuseOverCollectLimits(
  amountMinor: bigint,
  room: Awaited<ReturnType<typeof collectWithdrawalRoom>>,
): void {
  if (room.firstCapMinor !== null && amountMinor > room.firstCapMinor)
    throw new OperationError(
      'WITHDRAWAL_FIRST_CAP',
      String(room.firstCapMinor),
    );
  if (
    room.dailyLimitMinor !== null &&
    room.dailyLeftMinor !== null &&
    amountMinor > room.dailyLeftMinor
  )
    throw new OperationError(
      'WITHDRAWAL_DAILY_LIMIT',
      String(room.dailyLimitMinor),
    );
}

/** The most the guards let leave now, against `withdrawable`. */
export function withinCollectLimits(
  withdrawableMinor: bigint,
  room: Awaited<ReturnType<typeof collectWithdrawalRoom>>,
): bigint {
  let most = withdrawableMinor;
  if (room.firstCapMinor !== null && room.firstCapMinor < most)
    most = room.firstCapMinor;
  if (room.dailyLeftMinor !== null && room.dailyLeftMinor < most)
    most = room.dailyLeftMinor;
  return most;
}

const naira = (minor: bigint) =>
  `₦${new Intl.NumberFormat('en').format(minor / 100n)}${
    minor % 100n === 0n ? '' : `.${String(minor % 100n).padStart(2, '0')}`
  }`;

/**
 * A notification's id from its dedupe key, so a reminder is stored once per (profile, day) however
 * often the sweep runs or races itself: the primary key is the dedupe, and no column is needed.
 * Shaped as a version-5-style UUID from the key's SHA-256.
 */
export function idFromKey(key: string): string {
  const hex = createHash('sha256').update(key).digest('hex');
  const variant = ((parseInt(hex[16] ?? '0', 16) & 0x3) | 0x8).toString(16);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

/**
 * The words of the paused page's banner, to-do, notice and email (S4; fix round 1: one line
 * everywhere, the spec's own).
 */
export const COLLECT_PAUSED_WORDS = COLLECT_COPY.pausedRecipient;

const WEEK_MS = 7 * DAY_MS;
/** Fix round 1: the weekly paused reminders stop after this many weeks (the in-app to-do stays). */
export const PAUSED_REMINDER_WEEKS = 8;

/** A day's name in a key: its Lagos calendar day (UTC+1, no daylight saving). */
const lagosDayKey = (at: Date) =>
  new Date(at.getTime() + 3_600_000).toISOString().slice(0, 10);

type ReminderRecipient = {
  user_id: string;
  display_name: string;
  email: string | null;
  email_verified: boolean;
  deleted: boolean;
  verified: boolean;
  /** Suspended by TipMe or taken offline: adding a bank would not start tips there. */
  away: boolean;
  /** A bank saved and not refused or replaced (being checked, or usable), any provider's. */
  bank_on_file: boolean;
};

/** The recipient, locked, for one notice: null once verified meanwhile (no reminder then). */
async function lockedRecipient(
  tx: Tx,
  profileId: string,
): Promise<ReminderRecipient | null> {
  const facts = await tx.execute<ReminderRecipient>(sql`
    SELECT p.user_id, p.display_name, u.email,
           u.email_verified_at IS NOT NULL AS email_verified,
           u.deleted_at IS NOT NULL AS deleted,
           p.collect_verified_at IS NOT NULL AS verified,
           (p.status <> 'active' OR p.page_state <> 'live') AS away,
           EXISTS (SELECT 1 FROM payout_destinations d
                    WHERE d.profile_id = p.id AND d.replaced_at IS NULL
                      AND d.status IN ('usable', 'pending_review')) AS bank_on_file
      FROM profiles p JOIN users u ON u.id = p.user_id
     WHERE p.id = ${profileId}
     FOR UPDATE OF p`);
  const row = facts.rows[0];
  return row && !row.verified ? row : null;
}

const firstNameOf = (row: ReminderRecipient) =>
  row.display_name.split(/\s+/)[0] || row.display_name || 'there';

/**
 * Reminds collect recipients with money waiting and no verified bank details (spec §2.1 step 3):
 * an in-app notice and an email, on each day in `reminder_days` after their first waiting tip,
 * once per (profile, waiting spell, day) by the dedupe key `collect_reminder.<profileId>.<spell>.<day>`
 * (the spell is the Lagos day of `collect_waiting_since`, S4). Only the latest
 * reminder day reached is sent, so a sweep that missed a day never sends two at once. The last
 * reminder day says when the page pauses: `collect_waiting_since + cap_days`, on the Lagos calendar.
 *
 * Once the page has paused (by amount or days), the reminders stop and the paused notice goes
 * instead (S4, owner 18 Dec 2026): one notice and one email when it is first seen paused
 * (`collect_page_paused.<profileId>.<spell>.paused`), then one a week while it stays paused
 * (`….week<n>`, for at most PAUSED_REMINDER_WEEKS weeks). None while a bank is on file (being
 * checked: the screens say so) or the page is suspended or offline, and all of it stops the moment
 * they are verified. Returns how many were sent.
 */
export function sendCollectReminders(
  db: Database,
  i: { now: Date; sealing: MailSealing },
): Promise<number> {
  return guarded(async () => {
    const settings = await collectSettingsInForce(db, i.now);
    const lastDay = Math.max(...settings.reminderDays);
    // A paused page may hold nothing now (its held shares refunded): its clock still stands.
    const result = await db.execute<{ id: string }>(sql`
      SELECT profiles.id FROM profiles
       WHERE ${profiles.collectionMode} = 'collect' AND profiles.collect_verified_at IS NULL
         AND profiles.user_id IS NOT NULL
         AND (profiles.collect_waiting_since IS NOT NULL
              OR EXISTS (SELECT 1 FROM collect_transfers c
                          WHERE c.profile_id = profiles.id AND c.kind = 'share' AND c.status IN ${HELD_SHARE}))`);
    let sent = 0;
    for (const { id: profileId } of result.rows) {
      const status = await collectStatus(db, profileId, i.now);
      if (status.mode !== 'collect' || status.verified || !status.waitingSince)
        continue;
      const spell = lagosDayKey(status.waitingSince);
      if (status.paused) {
        if (await sendPausedNotice(db, i, profileId, spell)) sent += 1;
        continue;
      }
      if (status.heldMinor <= 0n) continue;
      const elapsed = i.now.getTime() - status.waitingSince.getTime();
      const due = settings.reminderDays.filter((d) => elapsed >= d * DAY_MS);
      const day = due.at(-1);
      if (day === undefined) continue;
      const kind = day === lastDay ? 'last' : 'waiting';
      const byDate = lagosDayWords(
        new Date(status.waitingSince.getTime() + settings.capDays * DAY_MS),
      );
      const body =
        kind === 'last'
          ? `Add your bank account by ${byDate}, or your page will pause new tips.`
          : `You have ${naira(status.heldMinor)} in tips waiting. Add your bank account to withdraw it.`;
      const dedupeKey = `collect_reminder.${profileId}.${spell}.${day}`;
      const created = await db.transaction(async (tx) => {
        const row = await lockedRecipient(tx, profileId);
        // Verified meanwhile: their money is on its way, no reminder.
        if (!row) return false;
        const inserted = await tx
          .insert(notifications)
          .values({
            id: idFromKey(dedupeKey),
            userId: row.user_id,
            kind: 'collect_reminder',
            title: 'Add your bank account',
            body,
            createdAt: i.now,
          })
          .onConflictDoNothing()
          .returning({ id: notifications.id });
        if (inserted.length === 0) return false;
        if (row.email && row.email_verified && !row.deleted)
          await enqueueMail(tx, i.sealing, {
            type: 'collect_reminder',
            to: row.email,
            userId: row.user_id,
            data: {
              firstName: firstNameOf(row),
              kind,
              heldMinor: status.heldMinor.toString(),
              byDate,
            },
            dedupeKey,
            now: i.now,
          });
        return true;
      });
      if (created) sent += 1;
    }
    return sent;
  });
}

/**
 * The paused page's notice and email (S4): the first when no paused notice of this spell exists
 * yet, else one in each full week after it (week 1 to PAUSED_REMINDER_WEEKS), each keyed by its
 * week, so this profile's own notices decide it (fix round 1, M9). Decided under the profile lock,
 * so two sweeps at once send one; the key dedupes the rest. Whether one was sent.
 */
function sendPausedNotice(
  db: Database,
  i: { now: Date; sealing: MailSealing },
  profileId: string,
  spell: string,
): Promise<boolean> {
  return db.transaction(async (tx) => {
    const row = await lockedRecipient(tx, profileId);
    if (!row) return false;
    // A bank being checked: the screens say so, and there is nothing to add. Suspended or offline:
    // a bank would not start tips. The in-app to-do stays either way.
    if (row.bank_on_file || row.away) return false;
    const prefix = `collect_page_paused.${profileId}.${spell}.`;
    const [first] = (
      await tx.execute<{ created_ms: string }>(sql`
        SELECT (extract(epoch FROM created_at) * 1000)::bigint::text AS created_ms
          FROM notifications WHERE id = ${idFromKey(`${prefix}paused`)}`)
    ).rows;
    let kind: 'paused' | 'still_paused' = 'paused';
    let dedupeKey = `${prefix}paused`;
    if (first) {
      const week = Math.floor(
        (i.now.getTime() - Number(first.created_ms)) / WEEK_MS,
      );
      if (week < 1 || week > PAUSED_REMINDER_WEEKS) return false;
      kind = 'still_paused';
      dedupeKey = `${prefix}week${week}`;
    }
    const notice = {
      title: 'Add your bank account',
      body: COLLECT_PAUSED_WORDS,
    };
    const inserted = await tx
      .insert(notifications)
      .values({
        id: idFromKey(dedupeKey),
        userId: row.user_id,
        kind: 'collect_page_paused',
        ...notice,
        createdAt: i.now,
      })
      .onConflictDoNothing()
      .returning({ id: notifications.id });
    if (inserted.length === 0) return false;
    await alertAccountProblem(tx, {
      userId: row.user_id,
      key: dedupeKey,
      notice,
      href: '/dashboard/withdraw',
    });
    if (row.email && row.email_verified && !row.deleted)
      await enqueueMail(tx, i.sealing, {
        type: 'collect_page_paused',
        to: row.email,
        userId: row.user_id,
        data: { firstName: firstNameOf(row), kind },
        dedupeKey,
        now: i.now,
      });
    return true;
  });
}
