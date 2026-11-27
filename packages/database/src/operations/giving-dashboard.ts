import type {
  GiftDetail,
  GiftListQuery,
  GiftRow,
  GiftStatus,
  GiftTally,
  GivingAuditAction,
  GivingAuditRow,
  GivingOverview,
  GivingPage,
  GivingPeriodQuery,
} from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import {
  GIVING_FREE_RANGE_DAYS,
  GIVING_PRO_RANGE_DAYS,
  LAGOS_TIME_ZONE,
  branchesInForce,
  type GivingAction,
} from '@tipme/domain';
import { sql, type SQL } from 'drizzle-orm';
import type { Database } from '../client.js';
import { givingAdminOf, givingSeatOf } from './giving-access.js';
import { recordGivingAudit } from './giving-audit.js';
import { EXPORT_LIMIT, csvCell } from './export.js';
import { OperationError, guarded } from './errors.js';
import type { MailSealing } from './mail-queue.js';
import { openSecret } from './secret-box.js';

// TipMe Giving, Task 11 (spec §6.5, §8): what an organisation's admins read about its gifts.
// - Totals count `successful` gifts only: the server has read those back from the payment (§8).
// - A branch admin's every answer is filtered to their own branch; asking for another branch, or
//   another branch's gift, is an unknown organisation's answer (NOT_A_GIVING_ADMIN, 404).
// - The giver's email leaves the database only when they ticked "Share my contact with
//   {Organisation}" (the CASE in the detail and export queries); the hint never leaves it.
// - No Paid out figure anywhere: TODO(O1) how organisations are paid decides it.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY_MS = 86_400_000;
const PAGE = 50;
const RECENT = 5;

interface Scope {
  userId: string;
  /** Set when every answer is one branch's. */
  branchId: string | null;
  plan: 'free' | 'pro';
  branchesOn: boolean;
}

/**
 * Who may read, and how far. A branch admin is always held to their own branch; anyone asking for
 * one branch must be allowed it; otherwise the whole organisation needs `view_all` (or `export`).
 */
async function scopeOf(
  db: Database,
  userId: string,
  organisationId: string,
  branchId: string | undefined,
  whole: GivingAction,
  branch: GivingAction,
): Promise<Scope> {
  const seat = await givingSeatOf(db, userId, organisationId);
  let scoped: string | null = null;
  if (branchId !== undefined) {
    await givingAdminOf(db, userId, organisationId, {
      action: branch,
      branchId,
    });
    scoped = branchId;
  } else if (seat.role === 'branch_admin' && seat.branchId) {
    await givingAdminOf(db, userId, organisationId, {
      action: branch,
      branchId: seat.branchId,
    });
    scoped = seat.branchId;
  } else {
    await givingAdminOf(db, userId, organisationId, { action: whole });
  }
  const found = await db.execute<{ branches_on: boolean }>(sql`
    SELECT branches_on FROM giving_organisations WHERE id = ${organisationId}`);
  return {
    userId,
    branchId: scoped,
    plan: seat.plan,
    branchesOn: Boolean(found.rows[0]?.branches_on),
  };
}

/** The timestamp a Lagos day starts at. */
const lagosStart = (day: string) =>
  sql`((${day})::date::timestamp AT TIME ZONE ${LAGOS_TIME_ZONE})`;
/** The timestamp after a Lagos day ends. */
const lagosEnd = (day: string) =>
  sql`(((${day})::date + 1)::timestamp AT TIME ZONE ${LAGOS_TIME_ZONE})`;

/** `g` rows of the organisation, held to the scope's branch. */
const ownGifts = (organisationId: string, scope: Scope) =>
  sql`g.organisation_id = ${organisationId}${
    scope.branchId ? sql` AND g.branch_id = ${scope.branchId}::uuid` : sql``
  }`;

const dayValid = (day: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(day) && !Number.isNaN(Date.parse(day));

/** A period's length in Lagos days, both ends included; INVALID_INPUT when it runs backwards. */
function periodDays(from: string, to: string): number {
  if (!dayValid(from) || !dayValid(to))
    throw new OperationError('INVALID_INPUT');
  const days = (Date.parse(to) - Date.parse(from)) / DAY_MS + 1;
  if (days < 1) throw new OperationError('INVALID_INPUT');
  return days;
}

type GiftSqlRow = {
  id: string;
  reference: string;
  created_at: Date | string;
  category: string;
  branch: string | null;
  amount: string;
  status: string;
  giver_name: string | null;
};

const ROW_COLUMNS = sql`g.id, g.reference, g.created_at, c.name AS category, b.name AS branch,
  g.amount_minor::text AS amount, g.status, g.giver_name`;
const ROW_FROM = sql`FROM giving_gifts g
  JOIN giving_categories c ON c.id = g.category_id
  LEFT JOIN giving_branches b ON b.id = g.branch_id`;

const iso = (value: Date | string) => new Date(value).toISOString();

function toGiftRow(row: GiftSqlRow): GiftRow {
  return {
    id: row.id,
    reference: row.reference,
    createdAt: iso(row.created_at),
    category: row.category,
    branch: row.branch,
    amountMinor: row.amount,
    status: row.status as GiftStatus,
    // The name only when the giver gave it (§8).
    giver: row.giver_name || 'Guest',
  };
}

const tally = (
  rows: { key: string; n: number; total: string }[],
  key: string,
): GiftTally => {
  const found = rows.find((row) => row.key === key);
  return {
    count: found ? Number(found.n) : 0,
    totalMinor: found?.total ?? '0',
  };
};

/**
 * The Giving view (spec §6.5): the period's successful gifts, as cards, a daily trend, and
 * breakdowns. Free reads up to GIVING_FREE_RANGE_DAYS (longer is GIVING_PRO_REQUIRED, G7); by
 * branch needs branches in force and the whole organisation; how people paid is Pro's.
 */
export function givingOverview(
  db: Database,
  userId: string,
  organisationId: string,
  q: GivingPeriodQuery,
): Promise<GivingOverview> {
  return guarded(async () => {
    const scope = await scopeOf(
      db,
      userId,
      organisationId,
      q.branchId,
      'view_all',
      'view_branch',
    );
    const days = periodDays(q.from, q.to);
    if (scope.plan === 'free' && days > GIVING_FREE_RANGE_DAYS)
      throw new OperationError('GIVING_PRO_REQUIRED');
    if (days > GIVING_PRO_RANGE_DAYS) throw new OperationError('INVALID_INPUT');
    const where: SQL = sql`${ownGifts(organisationId, scope)}
      AND g.status = 'successful'
      AND g.created_at >= ${lagosStart(q.from)} AND g.created_at < ${lagosEnd(q.to)}`;

    const totals = await db.execute<{ n: number; total: string }>(sql`
      SELECT count(*)::int AS n, COALESCE(sum(g.amount_minor), 0)::text AS total
        FROM giving_gifts g WHERE ${where}`);
    const count = Number(totals.rows[0]?.n ?? 0);
    const total = BigInt(totals.rows[0]?.total ?? '0');

    const trend = await db.execute<{ day: string; total: string }>(sql`
      SELECT to_char(d.day, 'YYYY-MM-DD') AS day, COALESCE(s.total, 0)::text AS total
        FROM generate_series((${q.from})::date, (${q.to})::date, interval '1 day') AS d(day)
        LEFT JOIN (
          SELECT (g.created_at AT TIME ZONE ${LAGOS_TIME_ZONE})::date AS day, sum(g.amount_minor) AS total
            FROM giving_gifts g WHERE ${where} GROUP BY 1
        ) s ON s.day = d.day::date
       ORDER BY d.day`);

    const categories = await db.execute<{
      id: string;
      name: string;
      n: number;
      total: string;
    }>(sql`
      SELECT c.id, c.name, count(*)::int AS n, sum(g.amount_minor)::text AS total
        FROM giving_gifts g JOIN giving_categories c ON c.id = g.category_id
       WHERE ${where}
       GROUP BY c.id, c.name
       ORDER BY sum(g.amount_minor) DESC, c.name, c.id`);

    let byBranch: GivingOverview['byBranch'] = null;
    if (branchesInForce(scope) && !scope.branchId) {
      const branches = await db.execute<{
        id: string;
        name: string;
        n: number;
        total: string;
      }>(sql`
        SELECT b.id, b.name, count(*)::int AS n, sum(g.amount_minor)::text AS total
          FROM giving_gifts g JOIN giving_branches b ON b.id = g.branch_id
         WHERE ${where}
         GROUP BY b.id, b.name
         ORDER BY sum(g.amount_minor) DESC, b.name, b.id`);
      byBranch = branches.rows.map((row) => ({
        branchId: row.id,
        name: row.name,
        totalMinor: row.total,
        count: Number(row.n),
      }));
    }

    const sources = await db.execute<{
      key: string;
      n: number;
      total: string;
    }>(sql`
      SELECT g.source AS key, count(*)::int AS n, sum(g.amount_minor)::text AS total
        FROM giving_gifts g WHERE ${where} GROUP BY g.source`);
    let byMethod: GivingOverview['byMethod'] = null;
    if (scope.plan === 'pro') {
      const methods = await db.execute<{
        key: string;
        n: number;
        total: string;
      }>(sql`
        SELECT g.method AS key, count(*)::int AS n, sum(g.amount_minor)::text AS total
          FROM giving_gifts g WHERE ${where} AND g.method IS NOT NULL GROUP BY g.method`);
      byMethod = {
        card: tally(methods.rows, 'card'),
        bank_transfer: tally(methods.rows, 'bank_transfer'),
      };
    }

    const recent = await db.execute<GiftSqlRow>(sql`
      SELECT ${ROW_COLUMNS} ${ROW_FROM}
       WHERE ${where}
       ORDER BY g.created_at DESC, g.id DESC
       LIMIT ${RECENT}`);

    return {
      totalMinor: String(total),
      count,
      averageMinor: count === 0 ? '0' : String(total / BigInt(count)),
      trend: trend.rows.map((row) => ({ day: row.day, totalMinor: row.total })),
      byCategory: categories.rows.map((row) => ({
        categoryId: row.id,
        name: row.name,
        totalMinor: row.total,
        count: Number(row.n),
      })),
      byBranch,
      bySource: {
        qr: tally(sources.rows, 'qr'),
        link: tally(sources.rows, 'link'),
      },
      byMethod,
      recent: recent.rows.map(toGiftRow),
    };
  });
}

/** `q` as plain text inside LIKE: its own % and _ match only themselves. */
const likeText = (q: string) => q.replace(/[\\%_]/g, (c) => `\\${c}`);

/** Transactions' filters (every status), held to the scope. */
function listWhere(
  organisationId: string,
  scope: Scope,
  q: GiftListQuery,
): SQL {
  const parts: SQL[] = [ownGifts(organisationId, scope)];
  if (q.q)
    parts.push(
      sql`upper(g.reference) LIKE ${`%${likeText(q.q.toUpperCase())}%`}`,
    );
  if (q.categoryId) parts.push(sql`g.category_id = ${q.categoryId}::uuid`);
  if (q.status) parts.push(sql`g.status = ${q.status}`);
  if (q.from) {
    if (!dayValid(q.from)) throw new OperationError('INVALID_INPUT');
    parts.push(sql`g.created_at >= ${lagosStart(q.from)}`);
  }
  if (q.to) {
    if (!dayValid(q.to)) throw new OperationError('INVALID_INPUT');
    parts.push(sql`g.created_at < ${lagosEnd(q.to)}`);
  }
  return sql.join(parts, sql` AND `);
}

/**
 * Transactions (spec §6.5): every gift, newest first, with search and filters, 50 to a page. Keyset
 * paging on (created_at, id): `cursor` is the last row's id, looked up within this organisation, so
 * another organisation's id finds nothing.
 */
export function listGifts(
  db: Database,
  userId: string,
  organisationId: string,
  q: GiftListQuery,
): Promise<GivingPage<GiftRow>> {
  return guarded(async () => {
    const scope = await scopeOf(
      db,
      userId,
      organisationId,
      q.branchId,
      'view_all',
      'view_branch',
    );
    if (q.cursor !== undefined && !UUID.test(q.cursor))
      throw new OperationError('INVALID_INPUT');
    const limit = q.limit ?? PAGE;
    const after = q.cursor
      ? sql` AND (g.created_at, g.id) < (SELECT k.created_at, k.id FROM giving_gifts k
             WHERE k.id = ${q.cursor}::uuid AND k.organisation_id = ${organisationId})`
      : sql``;
    const result = await db.execute<GiftSqlRow>(sql`
      SELECT ${ROW_COLUMNS} ${ROW_FROM}
       WHERE ${listWhere(organisationId, scope, q)}${after}
       ORDER BY g.created_at DESC, g.id DESC
       LIMIT ${limit + 1}`);
    const rows = result.rows.slice(0, limit).map(toGiftRow);
    return {
      rows,
      next:
        result.rows.length > limit ? (rows[rows.length - 1]?.id ?? null) : null,
    };
  });
}

/**
 * One gift (spec §6.5 "Gift detail"): how the giver paid, their note and the "Other" purpose, and
 * the timeline Payment received → Verified. TODO(O1): the Paid out step and the refund action.
 * The email is opened only when the giver shared it.
 */
export function giftDetail(
  db: Database,
  sealing: MailSealing,
  userId: string,
  organisationId: string,
  giftId: string,
): Promise<GiftDetail> {
  return guarded(async () => {
    const scope = await scopeOf(
      db,
      userId,
      organisationId,
      undefined,
      'view_all',
      'view_branch',
    );
    if (!UUID.test(giftId)) throw new OperationError('NOT_A_GIVING_ADMIN');
    const result = await db.execute<
      GiftSqlRow & {
        method: string | null;
        source: string;
        note: string | null;
        purpose_note: string | null;
        shared_sealed: string | null;
        verified_at: Date | string | null;
      }
    >(sql`
      SELECT ${ROW_COLUMNS}, g.method, g.source, g.note, g.purpose_note, g.verified_at,
             CASE WHEN g.share_contact THEN g.receipt_email_sealed END AS shared_sealed
        ${ROW_FROM}
       WHERE ${ownGifts(organisationId, scope)} AND g.id = ${giftId}::uuid`);
    const row = result.rows[0];
    // Another organisation's or another branch's gift reads like an unknown organisation.
    if (!row) throw new OperationError('NOT_A_GIVING_ADMIN');
    return {
      ...toGiftRow(row),
      method: row.method as GiftDetail['method'],
      source: row.source as GiftDetail['source'],
      note: row.note,
      purposeNote: row.purpose_note,
      contact: row.shared_sealed
        ? openSecret(sealing.key, row.shared_sealed)
        : null,
      timeline: {
        received: iso(row.created_at),
        verified: row.verified_at ? iso(row.verified_at) : null,
      },
    };
  });
}

/**
 * Whether this login may see one gift (its organisation, and its branch for a branch admin), with
 * nothing read about the giver: the admin receipt's check (G-R22), so a shared email is never
 * opened only to be thrown away. Another organisation's or branch's gift: NOT_A_GIVING_ADMIN.
 */
export function assertGiftInScope(
  db: Database,
  userId: string,
  organisationId: string,
  giftId: string,
): Promise<void> {
  return guarded(async () => {
    const scope = await scopeOf(
      db,
      userId,
      organisationId,
      undefined,
      'view_all',
      'view_branch',
    );
    if (!UUID.test(giftId)) throw new OperationError('NOT_A_GIVING_ADMIN');
    const found = await db.execute<{ id: string }>(sql`
      SELECT g.id FROM giving_gifts g
       WHERE ${ownGifts(organisationId, scope)} AND g.id = ${giftId}::uuid`);
    if (!found.rows[0]) throw new OperationError('NOT_A_GIVING_ADMIN');
  });
}

const CSV_HEADER = 'time,reference,category,branch,amount,status,name,contact';

/** Plain decimal naira from integer kobo ("5000.00"), so spreadsheets read a number. */
const naira = (minor: string) => {
  const kobo = BigInt(minor);
  return `${kobo / 100n}.${String(kobo % 100n).padStart(2, '0')}`;
};

/**
 * Transactions as CSV, the same filters as the list, newest first, up to EXPORT_LIMIT rows. Needs
 * `export` (a Viewer has none). The name only when the giver gave it; the email only when shared
 * (§8). Writes `export.csv` to the organisation's audit log.
 */
export function exportGiftsCsv(
  db: Database,
  sealing: MailSealing,
  userId: string,
  organisationId: string,
  q: GiftListQuery,
  now: Date = new Date(),
): Promise<string> {
  return guarded(async () => {
    const scope = await scopeOf(
      db,
      userId,
      organisationId,
      q.branchId,
      'export',
      'export',
    );
    const result = await db.execute<{
      at: string;
      reference: string;
      category: string;
      branch: string | null;
      amount: string;
      status: string;
      giver_name: string | null;
      shared_sealed: string | null;
    }>(sql`
      SELECT to_char(g.created_at AT TIME ZONE ${LAGOS_TIME_ZONE}, 'YYYY-MM-DD HH24:MI') AS at,
             g.reference, c.name AS category, b.name AS branch, g.amount_minor::text AS amount,
             g.status, g.giver_name,
             CASE WHEN g.share_contact THEN g.receipt_email_sealed END AS shared_sealed
        ${ROW_FROM}
       WHERE ${listWhere(organisationId, scope, q)}
       ORDER BY g.created_at DESC, g.id DESC
       LIMIT ${EXPORT_LIMIT}`);
    const words = GIVING_COPY.dashboard.status;
    const lines = [CSV_HEADER];
    for (const row of result.rows)
      lines.push(
        [
          row.at,
          row.reference,
          row.category,
          row.branch ?? '',
          naira(row.amount),
          words[row.status as GiftStatus] ?? row.status,
          row.giver_name ?? '',
          row.shared_sealed ? openSecret(sealing.key, row.shared_sealed) : '',
        ]
          .map(csvCell)
          .join(','),
      );
    await recordGivingAudit(db, {
      organisationId,
      actorUserId: userId,
      action: 'export.csv',
      now,
    });
    return `${lines.join('\r\n')}\r\n`;
  });
}

/**
 * The organisation's audit log (spec §6.5), newest first, 50 to a page: who changed what, and
 * when. For whoever reads the whole organisation (a branch admin has no audit log).
 */
export function listGivingAudit(
  db: Database,
  userId: string,
  organisationId: string,
  cursor?: string,
): Promise<GivingPage<GivingAuditRow>> {
  return guarded(async () => {
    await givingAdminOf(db, userId, organisationId, { action: 'view_all' });
    if (cursor !== undefined && !UUID.test(cursor))
      throw new OperationError('INVALID_INPUT');
    const after = cursor
      ? sql` AND (e.created_at, e.id) < (SELECT k.created_at, k.id FROM giving_audit_events k
             WHERE k.id = ${cursor}::uuid AND k.organisation_id = ${organisationId})`
      : sql``;
    const result = await db.execute<{
      id: string;
      action: string;
      created_at: Date | string;
      actor_user_id: string | null;
      display_name: string | null;
      subject_id: string | null;
    }>(sql`
      SELECT e.id, e.action, e.created_at, e.actor_user_id, p.display_name, e.subject_id
        FROM giving_audit_events e
        LEFT JOIN profiles p ON p.user_id = e.actor_user_id AND p.page_state <> 'deleted'
       WHERE e.organisation_id = ${organisationId}${after}
       ORDER BY e.created_at DESC, e.id DESC
       LIMIT ${PAGE + 1}`);
    const rows = result.rows.slice(0, PAGE).map((row) => ({
      id: row.id,
      action: row.action as GivingAuditAction,
      at: iso(row.created_at),
      actor: row.actor_user_id
        ? row.display_name || GIVING_COPY.dashboard.audit.someone
        : null,
      you: row.actor_user_id === userId,
      subjectId: row.subject_id,
    }));
    return {
      rows,
      next:
        result.rows.length > PAGE ? (rows[rows.length - 1]?.id ?? null) : null,
    };
  });
}
