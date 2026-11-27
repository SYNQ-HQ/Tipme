import type {
  GiftTally,
  GivingPeriodQuery,
  GivingReportKind,
} from '@tipme/contracts';
import { LAGOS_TIME_ZONE, branchesInForce } from '@tipme/domain';
import { sql } from 'drizzle-orm';
import type { Database } from '../client.js';
import { givingOverview } from './giving-dashboard.js';
import { recordGivingAudit } from './giving-audit.js';
import {
  lagosEnd,
  lagosStart,
  ownGifts,
  scopeOf,
  type Scope,
} from './giving-scope.js';
import { EXPORT_LIMIT } from './export.js';
import { OperationError, guarded } from './errors.js';
import type { MailSealing } from './mail-queue.js';
import { openSecret } from './secret-box.js';

// TipMe Giving, Task 15 (spec §6.5, §7, §8): Giving Pro's reports. `givingReport` is the one source
// the PDF and the Excel file read (ruling G-R18). It reuses the dashboard's overview, so the
// numbers are the dashboard's: successful gifts only, in Lagos days, a branch admin held to their
// own branch. A GivingReport has no email field: the PDF can't print one. The Excel transactions
// sheet adds shared emails only, through `givingReportContacts`.
// TODO(O1): the settlement report, and every payout figure, wait for how organisations are paid.

/** One row of a breakdown: a category or a branch. */
export interface GivingReportLine {
  name: string;
  count: number;
  totalMinor: string;
}

/** One successful gift in the summary's transactions. */
export interface GivingReportGift {
  giftId: string;
  /** Lagos time, `YYYY-MM-DD HH:MM`. */
  time: string;
  reference: string;
  category: string;
  branch: string | null;
  amountMinor: string;
  method: 'card' | 'bank_transfer' | null;
  source: 'qr' | 'link';
  /** Only when the giver gave it (§8). */
  name: string | null;
}

export interface GivingReport {
  kind: GivingReportKind;
  organisationId: string;
  organisationName: string;
  /** Set when the report is one branch's (a branch admin's, or HQ asking for one). */
  branchId: string | null;
  branchName: string | null;
  from: string;
  to: string;
  /** When it was made (ISO), printed on the report. */
  generatedAt: string;
  totalMinor: string;
  count: number;
  averageMinor: string;
  byCategory: GivingReportLine[];
  /** Null when branches aren't in force. */
  byBranch: GivingReportLine[] | null;
  bySource: { qr: GiftTally; link: GiftTally };
  byMethod: { card: GiftTally; bank_transfer: GiftTally };
  /** The summary's transactions, newest first, up to EXPORT_LIMIT; empty for the other kinds. */
  gifts: GivingReportGift[];
  /** More gifts than EXPORT_LIMIT were in the period. */
  giftsLimited: boolean;
}

const NO_TALLY: GiftTally = { count: 0, totalMinor: '0' };

/**
 * A report (spec §6.5 "Reports (Pro)"): needs Giving Pro and the `reports` permission; a branch
 * admin gets their own branch only; `branch` needs branches in force (Pro with branches on).
 * Writes `export.report` (the kind) to the organisation's audit log.
 */
export function givingReport(
  db: Database,
  userId: string,
  organisationId: string,
  kind: GivingReportKind,
  q: GivingPeriodQuery,
  now: Date = new Date(),
): Promise<GivingReport> {
  return guarded(async () => {
    const scope = await scopeOf(
      db,
      userId,
      organisationId,
      q.branchId,
      'reports',
      'reports',
    );
    if (scope.plan !== 'pro') throw new OperationError('GIVING_PRO_REQUIRED');
    // Branches count only while in force (G-R8): the same refusal a Free organisation gets.
    if (kind === 'branch' && !branchesInForce(scope))
      throw new OperationError('GIVING_PRO_REQUIRED');
    // The dashboard's numbers, held to the same branch (and its period checks).
    const overview = await givingOverview(db, userId, organisationId, {
      from: q.from,
      to: q.to,
      ...(scope.branchId ? { branchId: scope.branchId } : {}),
    });
    const names = await db.execute<{ org: string; branch: string | null }>(sql`
      SELECT o.name AS org, b.name AS branch
        FROM giving_organisations o
        LEFT JOIN giving_branches b ON b.organisation_id = o.id AND b.id = ${scope.branchId}::uuid
       WHERE o.id = ${organisationId}`);
    const branchName = scope.branchId ? (names.rows[0]?.branch ?? null) : null;
    const lines = (
      rows: { name: string; count: number; totalMinor: string }[],
    ): GivingReportLine[] =>
      rows.map((row) => ({
        name: row.name,
        count: row.count,
        totalMinor: row.totalMinor,
      }));
    let byBranch: GivingReportLine[] | null = null;
    if (branchesInForce(scope))
      byBranch = scope.branchId
        ? [
            {
              name: branchName ?? '',
              count: overview.count,
              totalMinor: overview.totalMinor,
            },
          ]
        : lines(overview.byBranch ?? []);

    let gifts: GivingReportGift[] = [];
    let giftsLimited = false;
    if (kind === 'summary') {
      const result = await db.execute<{
        id: string;
        at: string;
        reference: string;
        category: string;
        branch: string | null;
        amount: string;
        method: string | null;
        source: string;
        giver_name: string | null;
      }>(sql`
        SELECT g.id, to_char(g.created_at AT TIME ZONE ${LAGOS_TIME_ZONE}, 'YYYY-MM-DD HH24:MI') AS at,
               g.reference, c.name AS category, b.name AS branch, g.amount_minor::text AS amount,
               g.method, g.source, g.giver_name
          FROM giving_gifts g
          JOIN giving_categories c ON c.id = g.category_id
          LEFT JOIN giving_branches b ON b.id = g.branch_id
         WHERE ${ownGifts(organisationId, scope)} AND g.status = 'successful'
           AND g.created_at >= ${lagosStart(q.from)} AND g.created_at < ${lagosEnd(q.to)}
         ORDER BY g.created_at DESC, g.id DESC
         LIMIT ${EXPORT_LIMIT + 1}`);
      giftsLimited = result.rows.length > EXPORT_LIMIT;
      gifts = result.rows.slice(0, EXPORT_LIMIT).map((row) => ({
        giftId: row.id,
        time: row.at,
        reference: row.reference,
        category: row.category,
        branch: row.branch,
        amountMinor: row.amount,
        method: row.method as GivingReportGift['method'],
        source: row.source as GivingReportGift['source'],
        name: row.giver_name || null,
      }));
    }

    await recordGivingAudit(db, {
      organisationId,
      actorUserId: userId,
      action: 'export.report',
      subjectId: kind,
      now,
    });
    return {
      kind,
      organisationId,
      organisationName: names.rows[0]?.org ?? '',
      branchId: scope.branchId,
      branchName,
      from: q.from,
      to: q.to,
      generatedAt: now.toISOString(),
      totalMinor: overview.totalMinor,
      count: overview.count,
      averageMinor: overview.averageMinor,
      byCategory: lines(overview.byCategory),
      byBranch,
      bySource: overview.bySource,
      // Pro always has it; the overview answers null only on Free.
      byMethod: overview.byMethod ?? {
        card: NO_TALLY,
        bank_transfer: NO_TALLY,
      },
      gifts,
      giftsLimited,
    };
  });
}

/**
 * The shared emails of a report's gifts, by gift id, for the Excel transactions sheet: only gifts
 * whose giver ticked "Share my contact with {Organisation}" (§8), opened with the mail sealing key.
 * An unshared email never leaves the database (the CASE, as in the CSV export).
 *
 * A list of contacts is an export, so it needs `export` for the report's scope, as the CSV does
 * (spec §3: a Viewer gets reports only). Null when the caller lacks it, or when the report's scope
 * isn't the caller's own (a branch admin reading a whole-organisation report): then the sheet has
 * no contact column at all.
 */
export function givingReportContacts(
  db: Database,
  sealing: MailSealing,
  userId: string,
  report: Pick<GivingReport, 'organisationId' | 'branchId' | 'gifts'>,
): Promise<ReadonlyMap<string, string> | null> {
  return guarded(async () => {
    let scope: Scope;
    try {
      scope = await scopeOf(
        db,
        userId,
        report.organisationId,
        report.branchId ?? undefined,
        'export',
        'export',
      );
    } catch (error) {
      if (
        error instanceof OperationError &&
        error.code === 'NOT_A_GIVING_ADMIN'
      )
        return null;
      throw error;
    }
    if (scope.branchId !== report.branchId) return null;
    const contacts = new Map<string, string>();
    if (report.gifts.length === 0) return contacts;
    const ids = report.gifts.map((gift) => gift.giftId);
    const result = await db.execute<{
      id: string;
      shared_sealed: string | null;
    }>(sql`
      SELECT g.id, CASE WHEN g.share_contact THEN g.receipt_email_sealed END AS shared_sealed
        FROM giving_gifts g
       WHERE ${ownGifts(report.organisationId, scope)}
         AND g.id = ANY(${`{${ids.join(',')}}`}::uuid[])`);
    for (const row of result.rows)
      if (row.shared_sealed)
        contacts.set(row.id, openSecret(sealing.key, row.shared_sealed));
    return contacts;
  });
}
