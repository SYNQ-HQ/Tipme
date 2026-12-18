import {
  type MyReferrals,
  type ReferralBasis,
  type ReferralFlagKind,
  type OpsBrmSummary,
  type OpsReferralFlag,
  type OpsReferralRow,
  type ReferralStage,
} from '@tipme/contracts';
import { lagosDateOf } from '@tipme/domain';
import { and, eq, sql } from 'drizzle-orm';
import type { Database } from '../client.js';
import { referralBrms, referralCodes } from '../schema.js';
import { guarded } from './errors.js';
import {
  iso,
  isoOrNull,
  KIND_SQL,
  NAME_SQL,
  type Executor,
} from './referral-admin-shared.js';
import { ensureReferralCode } from './referrals.js';
import { canonicalId } from './staff.js';

/* Referral links, staff side: read models (spec 2026-12-08-referral-links-design §6, §8). */

export const REFERRAL_LINK_BASE = 'https://usetipme.xyz';

const stageOf = (row: {
  pageLiveAt: unknown;
  firstTipAt: unknown;
  qualifiedAt: unknown;
}): ReferralStage =>
  row.qualifiedAt
    ? 'qualified'
    : row.firstTipAt
      ? 'first_tip'
      : row.pageLiveAt
        ? 'page_live'
        : 'signed_up';

/* Read models */

type PersonRow = {
  id: string;
  name: string | null;
  kind: 'person' | 'business';
  created_at: Date;
  page_live_at: Date | null;
  first_tip_at: Date | null;
  qualified_at: Date | null;
};

async function peopleOf(
  db: Executor,
  referrerUserId: string,
): Promise<PersonRow[]> {
  const result = await db.execute<PersonRow>(sql`
    SELECT a.id, ${NAME_SQL} AS name, ${KIND_SQL} AS kind,
           a.created_at, a.page_live_at, a.first_tip_at, a.qualified_at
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
    const today = lagosDateOf(now);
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
        firstTip: people.filter((p) => p.first_tip_at).length,
        qualified: people.filter((p) => p.qualified_at).length,
      },
    };
    if (brm)
      result.people = people.map((p) => ({
        name: p.name,
        kind: p.kind,
        stage: stageOf({
          pageLiveAt: p.page_live_at,
          firstTipAt: p.first_tip_at,
          qualifiedAt: p.qualified_at,
        }),
        signedUpAt: iso(p.created_at),
        pageLiveAt: isoOrNull(p.page_live_at),
        firstTipAt: isoOrNull(p.first_tip_at),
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
  const fromDay = lagosDateOf(range.from);
  const toDay = lagosDateOf(range.to);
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
      first_tip: number;
      qualified: number;
    }>(sql`
      SELECT b.user_id, b.display_name, b.starts_on::text AS starts_on, b.ends_on::text AS ends_on,
             c.code, c.id AS code_id, c.active AS code_active,
             n.signed_up, n.page_live, n.first_tip, n.qualified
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
            count(*) FILTER (WHERE a.first_tip_at >= ${from}::timestamptz AND a.first_tip_at < ${to}::timestamptz)::int AS first_tip,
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
        firstTip: row.first_tip,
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
    first_tip_at: Date | null;
    qualified_at: Date | null;
    excluded_at: Date | null;
  }>(sql`
    SELECT a.id, a.referrer_user_id, c.code AS referrer_code, c.id AS referrer_code_id,
           c.switched_off_at IS NULL AS referrer_code_active, a.user_id,
           ${NAME_SQL} AS name, ${KIND_SQL} AS kind, a.basis,
           a.created_at, a.page_live_at, a.first_tip_at, a.qualified_at, a.excluded_at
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
      firstTipAt: row.first_tip_at,
      qualifiedAt: row.qualified_at,
    }),
    signedUpAt: iso(row.created_at),
    pageLiveAt: isoOrNull(row.page_live_at),
    firstTipAt: isoOrNull(row.first_tip_at),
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
  firstTipAt: string | null;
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
        firstTipAt: p.first_tip_at,
        qualifiedAt: p.qualified_at,
      }),
      signedUpAt: iso(p.created_at),
      pageLiveAt: isoOrNull(p.page_live_at),
      firstTipAt: isoOrNull(p.first_tip_at),
      qualifiedAt: isoOrNull(p.qualified_at),
    }));
  });
}
