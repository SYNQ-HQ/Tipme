import {
  normaliseReferralCode,
  type MyReferrals,
  type OpsBrmSummary,
  type OpsReferralFlag,
  type OpsReferralRow,
  type ReferralBasis,
  type ReferralFlagKind,
  type ReferralSettings,
  type ReferralStage,
} from '@tipme/contracts';
import { and, eq, isNotNull, isNull, sql } from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import {
  referralBrms,
  referralCodes,
  referralSettings,
  users,
} from '../schema.js';
import { recordAudit } from './audit.js';
import { normaliseEmail } from './email-address.js';
import { guarded, OperationError, sqlStateOf } from './errors.js';
import { newId } from './ids.js';
import { ensureReferralCode, findLiveCode } from './referrals.js';
import { canonicalId, checkedReason } from './staff.js';

/*
 * Referral links, staff side and read models (spec 2026-12-08-referral-links-design §6, §8).
 * Everything in `referrals.manage` is audited here; excluding a referral and changing its referrer
 * are serious actions (a second person), registered in serious-actions-registered.ts, whose work is
 * `excludeReferral` and `reassignReferral` below. No reward or commission is computed anywhere.
 * Audit reasons are plain words and ids: no names, emails or amounts of anyone but staff's own.
 */

const PERMISSION = 'referrals.manage';
const DEFAULT_SETTINGS: ReferralSettings = {
  minTips: 2,
  minTotalMinor: 200_000,
  windowDays: 90,
};
export const REFERRAL_LINK_BASE = 'https://usetipme.xyz';

type Executor = Database | Tx;

const lagosDay = (date: Date): string =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lagos' }).format(date);

/** A calendar day as `YYYY-MM-DD`, or an INVALID_INPUT error. */
function checkedDay(text: string): string {
  if (typeof text !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(text))
    throw new OperationError('INVALID_INPUT');
  const parsed = new Date(`${text}T00:00:00Z`);
  if (
    Number.isNaN(parsed.getTime()) ||
    parsed.toISOString().slice(0, 10) !== text
  )
    throw new OperationError('INVALID_INPUT');
  return text;
}

const iso = (value: unknown): string => new Date(value as Date).toISOString();
const isoOrNull = (value: unknown): string | null =>
  value === null || value === undefined ? null : iso(value);

const stageOf = (row: {
  pageLiveAt: unknown;
  qualifiedAt: unknown;
}): ReferralStage =>
  row.qualifiedAt ? 'qualified' : row.pageLiveAt ? 'page_live' : 'signed_up';

/* Settings */

/** The qualifying rule in force; 2 tips, ₦2,000 and 90 days when the row is missing. */
export async function getReferralSettings(
  db: Executor,
): Promise<ReferralSettings> {
  const [row] = await db
    .select()
    .from(referralSettings)
    .where(eq(referralSettings.id, 1));
  if (!row) return { ...DEFAULT_SETTINGS };
  return {
    minTips: row.minTips,
    minTotalMinor: Number(row.minTotalMinor),
    windowDays: row.windowDays,
  };
}

function checkedSettings(settings: ReferralSettings): ReferralSettings {
  const whole = (value: unknown, min: number, max: number) =>
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= min &&
    value <= max;
  if (
    !whole(settings?.minTips, 1, 50) ||
    !whole(settings?.minTotalMinor, 0, 100_000_000) ||
    !whole(settings?.windowDays, 1, 365)
  )
    throw new OperationError('INVALID_INPUT');
  return {
    minTips: settings.minTips,
    minTotalMinor: settings.minTotalMinor,
    windowDays: settings.windowDays,
  };
}

const rule = (s: ReferralSettings) =>
  `${s.minTips} tips, ${s.minTotalMinor} kobo, ${s.windowDays} days`;

/** Sets the qualifying rule. A change applies to referrals that have not qualified yet. */
export async function setReferralSettings(
  db: Database,
  input: {
    actorId: string;
    settings: ReferralSettings;
    reason: string;
    now?: Date;
  },
): Promise<ReferralSettings> {
  const settings = checkedSettings(input.settings);
  const reason = checkedReason(input.reason);
  const now = input.now ?? new Date();
  return guarded(() =>
    db.transaction(async (tx) => {
      const before = await getReferralSettings(tx);
      await tx
        .insert(referralSettings)
        .values({
          id: 1,
          minTips: settings.minTips,
          minTotalMinor: BigInt(settings.minTotalMinor),
          windowDays: settings.windowDays,
          updatedAt: now,
          updatedBy: input.actorId,
        })
        .onConflictDoUpdate({
          target: referralSettings.id,
          set: {
            minTips: settings.minTips,
            minTotalMinor: BigInt(settings.minTotalMinor),
            windowDays: settings.windowDays,
            updatedAt: now,
            updatedBy: input.actorId,
          },
        });
      await recordAudit(tx, {
        staffUserId: input.actorId,
        action: 'referral.settings_changed',
        permission: PERMISSION,
        subjectType: 'referral_settings',
        subjectId: '1',
        reason: `${reason} (Was ${rule(before)}; now ${rule(settings)})`,
        now,
      });
      return settings;
    }),
  );
}

/* BRMs and codes */

const lockUser = (tx: Tx, userId: string) =>
  tx.execute(
    sql`SELECT pg_advisory_xact_lock(hashtext(${'referral_user:' + userId}))`,
  );

/** Makes a verified account a BRM from `startsOn`. A past BRM gets a new period. */
export async function makeBrm(
  db: Database,
  input: {
    actorId: string;
    displayName: string;
    startsOn: string;
    now?: Date;
  } & (
    { email: string; accountId?: never } | { accountId: string; email?: never }
  ),
): Promise<{ userId: string; code: string | null }> {
  // By email for a new BRM; by account for "Make again", where an account that is gone or closed
  // (deleted_at set) is refused as BRM_ACCOUNT_NOT_FOUND, never made a BRM on some other account.
  const byAccount = input.accountId !== undefined;
  const email = byAccount ? null : normaliseEmail(input.email ?? '');
  const accountId = byAccount ? canonicalId(input.accountId) : null;
  const displayName =
    typeof input.displayName === 'string' ? input.displayName.trim() : '';
  if (
    byAccount === (input.email !== undefined) ||
    (!byAccount && !email) ||
    displayName.length < 1 ||
    displayName.length > 80
  )
    throw new OperationError('INVALID_INPUT');
  const startsOn = checkedDay(input.startsOn);
  const now = input.now ?? new Date();
  return guarded(async () => {
    const userId = await db.transaction(async (tx) => {
      const [user] = await tx
        .select({ id: users.id })
        .from(users)
        .where(
          and(
            byAccount
              ? accountId
                ? eq(users.id, accountId)
                : sql`false`
              : sql`lower(${users.email}) = ${email}`,
            isNotNull(users.emailVerifiedAt),
            isNull(users.deletedAt),
          ),
        )
        .limit(1);
      if (!user)
        throw new OperationError(
          byAccount ? 'BRM_ACCOUNT_NOT_FOUND' : 'ACCOUNT_NOT_FOUND',
        );
      await lockUser(tx, user.id);
      const [open] = await tx
        .select({ id: referralBrms.id })
        .from(referralBrms)
        .where(
          and(eq(referralBrms.userId, user.id), isNull(referralBrms.endsOn)),
        );
      if (open) throw new OperationError('ALREADY_BRM');
      await tx.insert(referralBrms).values({
        id: newId(),
        userId: user.id,
        displayName,
        startsOn,
        createdBy: input.actorId,
        createdAt: now,
      });
      await recordAudit(tx, {
        staffUserId: input.actorId,
        action: 'referral.brm_made',
        permission: PERMISSION,
        subjectType: 'user',
        subjectId: user.id,
        reason: `Made a BRM from ${startsOn}`,
        now,
      });
      return user.id;
    });
    // A BRM needs a link to hand out. Not part of the change: the code is also made on first open.
    const code = await ensureReferralCode(db, userId).catch(() => null);
    return { userId, code: code?.code ?? null };
  });
}

/** Closes the account's open BRM period on `endsOn`. Their code stays live and their referrals stay. */
export async function endBrm(
  db: Database,
  input: {
    actorId: string;
    userId: string;
    endsOn: string;
    reason: string;
    now?: Date;
  },
): Promise<void> {
  const endsOn = checkedDay(input.endsOn);
  const reason = checkedReason(input.reason);
  const userId = canonicalId(input.userId);
  const now = input.now ?? new Date();
  return guarded(() =>
    db.transaction(async (tx) => {
      if (!userId) throw new OperationError('BRM_NOT_FOUND');
      await lockUser(tx, userId);
      const [open] = await tx
        .select({ id: referralBrms.id, startsOn: referralBrms.startsOn })
        .from(referralBrms)
        .where(
          and(eq(referralBrms.userId, userId), isNull(referralBrms.endsOn)),
        );
      if (!open) throw new OperationError('BRM_NOT_FOUND');
      if (endsOn < open.startsOn) throw new OperationError('INVALID_INPUT');
      await tx
        .update(referralBrms)
        .set({ endsOn })
        .where(eq(referralBrms.id, open.id));
      await recordAudit(tx, {
        staffUserId: input.actorId,
        action: 'referral.brm_ended',
        permission: PERMISSION,
        subjectType: 'user',
        subjectId: userId,
        reason: `${reason} (BRM period ended ${endsOn})`,
        now,
      });
    }),
  );
}

/**
 * Gives the account a custom code (4-20 letters, digits, hyphen) and switches its live code off.
 * A code never repeats, even switched off, so any code that ever existed, whoever has it, is
 * CODE_TAKEN. An account whose codes are all off gets the custom code live.
 */
export async function setCustomCode(
  db: Database,
  input: { actorId: string; userId: string; code: string; now?: Date },
): Promise<{ id: string; code: string }> {
  const code = normaliseReferralCode(
    typeof input.code === 'string' ? input.code : '',
  );
  if (!code) throw new OperationError('INVALID_INPUT');
  const userId = canonicalId(input.userId);
  const now = input.now ?? new Date();
  return guarded(async () => {
    try {
      return await db.transaction(async (tx) => {
        if (!userId) throw new OperationError('ACCOUNT_NOT_FOUND');
        const [user] = await tx
          .select({ id: users.id })
          .from(users)
          .where(and(eq(users.id, userId), isNull(users.deletedAt)));
        if (!user) throw new OperationError('ACCOUNT_NOT_FOUND');
        await lockUser(tx, userId);
        const [clash] = await tx
          .select({ id: referralCodes.id })
          .from(referralCodes)
          .where(sql`upper(${referralCodes.code}) = ${code}`)
          .limit(1);
        if (clash) throw new OperationError('CODE_TAKEN');
        const [old] = await tx
          .update(referralCodes)
          .set({ switchedOffAt: now })
          .where(
            and(
              eq(referralCodes.userId, userId),
              isNull(referralCodes.switchedOffAt),
            ),
          )
          .returning({ code: referralCodes.code });
        const id = newId();
        await tx.insert(referralCodes).values({
          id,
          code,
          userId,
          custom: true,
          createdAt: now,
        });
        await recordAudit(tx, {
          staffUserId: input.actorId,
          action: 'referral.code_set',
          permission: PERMISSION,
          subjectType: 'user',
          subjectId: userId,
          reason: `Custom referral code set (was ${old?.code ?? 'none'}; now ${code})`,
          now,
        });
        return { id, code };
      });
    } catch (error) {
      // Two staff setting the same code at once: the unique index decides.
      if (sqlStateOf(error) === '23505') throw new OperationError('CODE_TAKEN');
      throw error;
    }
  });
}

/**
 * Switches a code off: new opens record nothing, referrals already made keep counting. A code
 * already off is left as it is and writes no second audit row (`changed: false`).
 */
export async function switchCodeOff(
  db: Database,
  input: { actorId: string; codeId: string; reason: string; now?: Date },
): Promise<{ changed: boolean }> {
  const reason = checkedReason(input.reason);
  const codeId = canonicalId(input.codeId);
  const now = input.now ?? new Date();
  return guarded(() =>
    db.transaction(async (tx) => {
      if (!codeId) throw new OperationError('REFERRAL_NOT_FOUND');
      const [switched] = await tx
        .update(referralCodes)
        .set({ switchedOffAt: now })
        .where(
          and(
            eq(referralCodes.id, codeId),
            isNull(referralCodes.switchedOffAt),
          ),
        )
        .returning({ code: referralCodes.code });
      if (!switched) {
        const [exists] = await tx
          .select({ id: referralCodes.id })
          .from(referralCodes)
          .where(eq(referralCodes.id, codeId));
        if (!exists) throw new OperationError('REFERRAL_NOT_FOUND');
        return { changed: false };
      }
      await recordAudit(tx, {
        staffUserId: input.actorId,
        action: 'referral.code_off',
        permission: PERMISSION,
        subjectType: 'referral_code',
        subjectId: codeId,
        reason,
        now,
      });
      return { changed: true };
    }),
  );
}

/** Marks a flag looked at. A flag already resolved is left as it is, with no second audit row. */
export async function clearFlag(
  db: Database,
  input: { actorId: string; flagId: string; reason: string; now?: Date },
): Promise<{ changed: boolean }> {
  const reason = checkedReason(input.reason);
  const flagId = canonicalId(input.flagId);
  const now = input.now ?? new Date();
  return guarded(() =>
    db.transaction(async (tx) => {
      if (!flagId) throw new OperationError('REFERRAL_NOT_FOUND');
      const result = await tx.execute(sql`
        UPDATE referral_flags
           SET resolved_at = ${now.toISOString()}::timestamptz, resolution = 'cleared',
               resolved_by = ${input.actorId}::uuid
         WHERE id = ${flagId}::uuid AND resolved_at IS NULL
        RETURNING id`);
      if (result.rows.length === 0) {
        const exists = await tx.execute(
          sql`SELECT 1 FROM referral_flags WHERE id = ${flagId}::uuid`,
        );
        if (exists.rows.length === 0)
          throw new OperationError('REFERRAL_NOT_FOUND');
        return { changed: false };
      }
      await recordAudit(tx, {
        staffUserId: input.actorId,
        action: 'referral.flag_cleared',
        permission: PERMISSION,
        subjectType: 'referral_flag',
        subjectId: flagId,
        reason,
        now,
      });
      return { changed: true };
    }),
  );
}

/* The two serious actions' work (registered in serious-actions-registered.ts) */

interface AttributionFacts {
  id: string;
  userId: string;
  referrerUserId: string;
  codeId: string;
  excludedAt: string | null;
}

/** The referral's row, locked when `lock` is set. Anything but a real id is "not found". */
export async function referralFacts(
  tx: Executor,
  attributionId: unknown,
  lock = false,
): Promise<AttributionFacts> {
  const id =
    typeof attributionId === 'string' ? canonicalId(attributionId) : null;
  if (!id) throw new OperationError('REFERRAL_NOT_FOUND');
  const result = await tx.execute<{
    id: string;
    user_id: string;
    referrer_user_id: string;
    code_id: string;
    excluded_at: Date | null;
  }>(
    lock
      ? sql`SELECT id, user_id, referrer_user_id, code_id, excluded_at
              FROM referral_attributions WHERE id = ${id}::uuid FOR UPDATE`
      : sql`SELECT id, user_id, referrer_user_id, code_id, excluded_at
              FROM referral_attributions WHERE id = ${id}::uuid`,
  );
  const row = result.rows[0];
  if (!row) throw new OperationError('REFERRAL_NOT_FOUND');
  return {
    id: row.id,
    userId: row.user_id,
    referrerUserId: row.referrer_user_id,
    codeId: row.code_id,
    excludedAt: isoOrNull(row.excluded_at),
  };
}

/**
 * What a referral is called in words for staff: @handle for a person, the name as it is for a
 * business, or neither.
 */
export async function referralLabel(
  tx: Executor,
  attributionId: string,
): Promise<string> {
  const result = await tx.execute<{
    name: string | null;
    kind: 'person' | 'business';
    code: string;
  }>(sql`
    SELECT ${NAME_SQL} AS name, ${KIND_SQL} AS kind, c.code
      FROM referral_attributions a JOIN referral_codes c ON c.id = a.code_id
     WHERE a.id = ${attributionId}::uuid`);
  const row = result.rows[0];
  if (!row) throw new OperationError('REFERRAL_NOT_FOUND');
  const name = row.name
    ? row.kind === 'person'
      ? `@${row.name}`
      : row.name
    : 'an account with no page yet';
  return `${name} (referred with code ${row.code})`;
}

/** Takes a referral out of every count, whatever stage it reached, and resolves its open flags. */
export async function excludeReferral(
  tx: Tx,
  input: {
    attributionId: string;
    reason: string;
    actorId: string;
    approverId?: string | null;
    now: Date;
  },
): Promise<{ attributionId: string }> {
  const reason = checkedReason(input.reason);
  const facts = await referralFacts(tx, input.attributionId, true);
  if (facts.excludedAt)
    throw new OperationError('INVALID_INPUT', 'already excluded');
  const now = input.now.toISOString();
  await tx.execute(sql`
    UPDATE referral_attributions
       SET excluded_at = ${now}::timestamptz, excluded_reason = ${reason}
     WHERE id = ${facts.id}::uuid`);
  await tx.execute(sql`
    UPDATE referral_flags
       SET resolved_at = ${now}::timestamptz, resolution = 'excluded',
           resolved_by = ${input.actorId}::uuid
     WHERE attribution_id = ${facts.id}::uuid AND resolved_at IS NULL`);
  await recordAudit(tx, {
    staffUserId: input.actorId,
    action: 'referral.excluded',
    permission: PERMISSION,
    subjectType: 'referral',
    subjectId: facts.id,
    reason: `${reason}${input.approverId ? ` (Approved by staff ${input.approverId})` : ''}`,
    now: input.now,
  });
  return { attributionId: facts.id };
}

/** Credits the referral to the live code `toCode` instead. The basis stays as it was. */
export async function reassignReferral(
  tx: Tx,
  input: {
    attributionId: string;
    toCode: string;
    reason: string;
    actorId: string;
    approverId?: string | null;
    now: Date;
  },
): Promise<{
  attributionId: string;
  fromReferrerId: string;
  toReferrerId: string;
}> {
  const reason = checkedReason(input.reason);
  const facts = await referralFacts(tx, input.attributionId, true);
  if (facts.excludedAt) throw new OperationError('INVALID_INPUT', 'excluded');
  const target = await findLiveCode(tx, input.toCode);
  if (!target) throw new OperationError('REFERRAL_NOT_FOUND', 'code');
  // Nobody is credited for bringing themselves, and the same referrer again is no change.
  if (target.userId === facts.userId || target.userId === facts.referrerUserId)
    throw new OperationError('INVALID_INPUT', 'same referrer');
  await tx.execute(sql`
    UPDATE referral_attributions
       SET code_id = ${target.id}::uuid, referrer_user_id = ${target.userId}::uuid
     WHERE id = ${facts.id}::uuid`);
  await recordAudit(tx, {
    staffUserId: input.actorId,
    action: 'referral.reassigned',
    permission: PERMISSION,
    subjectType: 'referral',
    subjectId: facts.id,
    reason: `${reason} (Moved from referrer ${facts.referrerUserId} to referrer ${target.userId}${input.approverId ? `; approved by staff ${input.approverId}` : ''})`,
    now: input.now,
  });
  return {
    attributionId: facts.id,
    fromReferrerId: facts.referrerUserId,
    toReferrerId: target.userId,
  };
}

/* Read models */

/** The handle, else the owned business's name, else null (alias `a` is the attribution). */
const NAME_SQL = sql`COALESCE(
  (SELECT p.handle FROM profiles p WHERE p.user_id = a.user_id LIMIT 1),
  (SELECT b.name FROM business_managers m JOIN businesses b ON b.id = m.business_id
    WHERE m.user_id = a.user_id AND m.role = 'owner' AND m.removed_at IS NULL
    ORDER BY b.created_at LIMIT 1))`;
const KIND_SQL = sql`CASE
  WHEN EXISTS (SELECT 1 FROM profiles p WHERE p.user_id = a.user_id) THEN 'person'
  WHEN EXISTS (SELECT 1 FROM business_managers m
                WHERE m.user_id = a.user_id AND m.role = 'owner' AND m.removed_at IS NULL)
    THEN 'business'
  ELSE 'person' END`;

type PersonRow = {
  id: string;
  name: string | null;
  kind: 'person' | 'business';
  created_at: Date;
  page_live_at: Date | null;
  qualified_at: Date | null;
};

async function peopleOf(
  db: Executor,
  referrerUserId: string,
): Promise<PersonRow[]> {
  const result = await db.execute<PersonRow>(sql`
    SELECT a.id, ${NAME_SQL} AS name, ${KIND_SQL} AS kind,
           a.created_at, a.page_live_at, a.qualified_at
      FROM referral_attributions a
     WHERE a.referrer_user_id = ${referrerUserId}::uuid AND a.excluded_at IS NULL
     ORDER BY a.created_at DESC, a.id`);
  return result.rows;
}

/**
 * A person's dashboard: link and counts; for a BRM (an open period covering today) the people they
 * brought in, by handle or business name. Never amounts, never flags, never excluded referrals.
 * Makes the account's code on first call; if staff switched every code off, shows the latest one
 * as inactive.
 */
export function myReferrals(
  db: Database,
  userId: string,
  now: Date,
  webOrigin: string = REFERRAL_LINK_BASE,
): Promise<MyReferrals> {
  return guarded(async () => {
    const live = await ensureReferralCode(db, userId);
    let code = live?.code ?? null;
    if (!code) {
      const [latest] = await db
        .select({ code: referralCodes.code })
        .from(referralCodes)
        .where(eq(referralCodes.userId, userId))
        .orderBy(sql`${referralCodes.createdAt} DESC`)
        .limit(1);
      code = latest?.code ?? '';
    }
    const people = await peopleOf(db, userId);
    const today = lagosDay(now);
    const [brm] = await db
      .select({ id: referralBrms.id })
      .from(referralBrms)
      .where(
        and(
          eq(referralBrms.userId, userId),
          sql`${referralBrms.startsOn} <= ${today}`,
          sql`(${referralBrms.endsOn} IS NULL OR ${referralBrms.endsOn} >= ${today})`,
        ),
      )
      .limit(1);
    const result: MyReferrals = {
      code,
      codeActive: live !== null,
      link: `${webOrigin}/r/${code}`,
      counts: {
        signedUp: people.length,
        pageLive: people.filter((p) => p.page_live_at).length,
        qualified: people.filter((p) => p.qualified_at).length,
      },
    };
    if (brm)
      result.people = people.map((p) => ({
        name: p.name,
        kind: p.kind,
        stage: stageOf({
          pageLiveAt: p.page_live_at,
          qualifiedAt: p.qualified_at,
        }),
        signedUpAt: iso(p.created_at),
        pageLiveAt: isoOrNull(p.page_live_at),
        qualifiedAt: isoOrNull(p.qualified_at),
      }));
    return result;
  });
}

/**
 * Each BRM (one row per account: their latest period that overlaps `[from, to)`), with the
 * stage events of all their non-excluded referrals that happened in `[from, to)`.
 */
export function opsBrmSummaries(
  db: Database,
  range: { from: Date; to: Date },
): Promise<OpsBrmSummary[]> {
  const fromDay = lagosDay(range.from);
  const toDay = lagosDay(range.to);
  const from = range.from.toISOString();
  const to = range.to.toISOString();
  return guarded(async () => {
    const result = await db.execute<{
      user_id: string;
      display_name: string;
      starts_on: string;
      ends_on: string | null;
      code: string | null;
      code_id: string | null;
      code_active: boolean | null;
      signed_up: number;
      page_live: number;
      qualified: number;
    }>(sql`
      SELECT b.user_id, b.display_name, b.starts_on::text AS starts_on, b.ends_on::text AS ends_on,
             c.code, c.id AS code_id, c.active AS code_active,
             n.signed_up, n.page_live, n.qualified
        FROM (
          SELECT DISTINCT ON (user_id) *
            FROM referral_brms
           WHERE starts_on < ${toDay}::date AND (ends_on IS NULL OR ends_on >= ${fromDay}::date)
           ORDER BY user_id, starts_on DESC, created_at DESC
        ) b
        LEFT JOIN LATERAL (
          SELECT rc.id, rc.code, rc.switched_off_at IS NULL AS active FROM referral_codes rc
           WHERE rc.user_id = b.user_id
           ORDER BY (rc.switched_off_at IS NULL) DESC, rc.created_at DESC LIMIT 1) c ON true
        CROSS JOIN LATERAL (
          SELECT
            count(*) FILTER (WHERE a.created_at >= ${from}::timestamptz AND a.created_at < ${to}::timestamptz)::int AS signed_up,
            count(*) FILTER (WHERE a.page_live_at >= ${from}::timestamptz AND a.page_live_at < ${to}::timestamptz)::int AS page_live,
            count(*) FILTER (WHERE a.qualified_at >= ${from}::timestamptz AND a.qualified_at < ${to}::timestamptz)::int AS qualified
            FROM referral_attributions a
           WHERE a.referrer_user_id = b.user_id AND a.excluded_at IS NULL) n
       ORDER BY b.starts_on DESC, b.user_id`);
    return result.rows.map((row) => ({
      accountId: row.user_id,
      displayName: row.display_name,
      code: row.code ?? '',
      codeId: row.code_id,
      codeActive: row.code_active === true,
      startsOn: row.starts_on,
      endsOn: row.ends_on,
      counts: {
        signedUp: row.signed_up,
        pageLive: row.page_live,
        qualified: row.qualified,
      },
    }));
  });
}

async function referralRows(
  db: Executor,
  where: SQLChunk,
  order: SQLChunk,
  limit: number | null,
): Promise<OpsReferralRow[]> {
  const result = await db.execute<{
    id: string;
    referrer_user_id: string;
    referrer_code: string;
    referrer_code_id: string;
    referrer_code_active: boolean;
    user_id: string;
    name: string | null;
    kind: 'person' | 'business';
    basis: ReferralBasis;
    created_at: Date;
    page_live_at: Date | null;
    qualified_at: Date | null;
    excluded_at: Date | null;
  }>(sql`
    SELECT a.id, a.referrer_user_id, c.code AS referrer_code, c.id AS referrer_code_id,
           c.switched_off_at IS NULL AS referrer_code_active, a.user_id,
           ${NAME_SQL} AS name, ${KIND_SQL} AS kind, a.basis,
           a.created_at, a.page_live_at, a.qualified_at, a.excluded_at
      FROM referral_attributions a JOIN referral_codes c ON c.id = a.code_id
     WHERE ${where}
     ORDER BY ${order}
     ${limit === null ? sql`` : sql`LIMIT ${limit}`}`);
  if (result.rows.length === 0) return [];
  const ids = sql.join(
    result.rows.map((row) => sql`${row.id}::uuid`),
    sql`, `,
  );
  const flagRows = await db.execute<{
    id: string;
    attribution_id: string;
    kind: ReferralFlagKind;
    created_at: Date;
    resolved_at: Date | null;
  }>(sql`
    SELECT id, attribution_id, kind, created_at, resolved_at
      FROM referral_flags WHERE attribution_id IN (${ids})
     ORDER BY created_at, id`);
  const flagsOf = new Map<string, OpsReferralFlag[]>();
  for (const flag of flagRows.rows) {
    const list = flagsOf.get(flag.attribution_id) ?? [];
    list.push({
      id: flag.id,
      kind: flag.kind,
      raisedAt: iso(flag.created_at),
      clearedAt: isoOrNull(flag.resolved_at),
    });
    flagsOf.set(flag.attribution_id, list);
  }
  return result.rows.map((row) => ({
    id: row.id,
    referrerId: row.referrer_user_id,
    referrerCode: row.referrer_code,
    referrerCodeId: row.referrer_code_id,
    referrerCodeActive: row.referrer_code_active,
    referredId: row.user_id,
    name: row.name,
    kind: row.kind,
    basis: row.basis,
    stage: stageOf({
      pageLiveAt: row.page_live_at,
      qualifiedAt: row.qualified_at,
    }),
    signedUpAt: iso(row.created_at),
    pageLiveAt: isoOrNull(row.page_live_at),
    qualifiedAt: isoOrNull(row.qualified_at),
    excluded: row.excluded_at !== null,
    flags: flagsOf.get(row.id) ?? [],
  }));
}

type SQLChunk = ReturnType<typeof sql>;

/** Every referral one referrer has, excluded ones too (marked), with all their flags. For staff. */
export function opsReferralRows(
  db: Database,
  input: { referrerUserId: string },
): Promise<OpsReferralRow[]> {
  const referrerId = canonicalId(input.referrerUserId);
  return guarded(async () => {
    if (!referrerId) return [];
    return referralRows(
      db,
      sql`a.referrer_user_id = ${referrerId}::uuid`,
      sql`a.created_at DESC, a.id`,
      null,
    );
  });
}

/**
 * The flag queue: referrals with at least one flag nobody has looked at, oldest flag first. Each
 * row carries all its flags (the open ones have `clearedAt: null`).
 */
export function opsOpenFlags(
  db: Database,
  input: { limit: number },
): Promise<OpsReferralRow[]> {
  const limit = Math.min(Math.max(Math.trunc(input.limit) || 0, 1), 500);
  return guarded(() =>
    referralRows(
      db,
      sql`a.excluded_at IS NULL AND EXISTS (
            SELECT 1 FROM referral_flags f WHERE f.attribution_id = a.id AND f.resolved_at IS NULL)`,
      sql`(SELECT min(f.created_at) FROM referral_flags f
            WHERE f.attribution_id = a.id AND f.resolved_at IS NULL), a.id`,
      limit,
    ),
  );
}

/** What HR gets for a BRM: who they brought in and when, never an email, an amount or a flag. */
export interface BrmExportRow {
  name: string | null;
  kind: 'person' | 'business';
  stage: ReferralStage;
  signedUpAt: string;
  pageLiveAt: string | null;
  qualifiedAt: string | null;
}

/** A BRM's non-excluded referrals, oldest first, for the CSV export. */
export function brmExportRows(
  db: Database,
  input: { userId: string },
): Promise<BrmExportRow[]> {
  const userId = canonicalId(input.userId);
  return guarded(async () => {
    if (!userId) return [];
    const people = (await peopleOf(db, userId)).reverse();
    return people.map((p) => ({
      name: p.name,
      kind: p.kind,
      stage: stageOf({
        pageLiveAt: p.page_live_at,
        qualifiedAt: p.qualified_at,
      }),
      signedUpAt: iso(p.created_at),
      pageLiveAt: isoOrNull(p.page_live_at),
      qualifiedAt: isoOrNull(p.qualified_at),
    }));
  });
}
