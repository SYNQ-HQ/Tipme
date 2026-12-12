import type {
  GiftTally,
  GivingPeriodQuery,
  GivingReportKind,
  OrganisationWithdrawalRow,
} from '@tipme/contracts';
import { LAGOS_TIME_ZONE, branchesInForce } from '@tipme/domain';
import { sql } from 'drizzle-orm';
import type { Database } from '../client.js';
import { givingSeatOf } from './giving-access.js';
import { givingOverview } from './giving-dashboard.js';
import {
  assertSettlementReader,
  settlementAsOf,
} from './giving-settlement-view.js';
import { withdrawalRowOf } from './giving-withdraw-list.js';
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
// The settlement report (slice 3b, Task 16) is the one kind about the organisation's money, not its
// gifts: for the owner, HQ admins and Finance only, Pro only, always the whole organisation.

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
  /** Only the settlement report. */
  settlement: GivingReportSettlement | null;
}

/** One withdrawal the organisation asked for in the period (the settlement report). */
export interface GivingReportWithdrawal {
  /** `TMW-XXXX-XXXX`, as the Withdrawals list shows it. */
  reference: string;
  /** Lagos time, `YYYY-MM-DD HH:MM`. */
  asked: string;
  /** When its last part was paid, Lagos time; null while none has been. */
  paid: string | null;
  /** What it sends to the bank, kobo. */
  amountMinor: string;
  /** The fee the organisation paid on it, kobo. */
  feeMinor: string;
  status: OrganisationWithdrawalRow['status'];
}

/** The settlement report's figures for the period (kobo, integer strings). */
export interface GivingReportSettlement {
  givenMinor: string;
  giftFeesMinor: string;
  withdrawalFeesMinor: string;
  paidOutMinor: string;
  /** At the start of the period. */
  openingPending: {
    heldMinor: string;
    inAccountMinor: string;
    inWithdrawalMinor: string;
  };
  /** At the end of the period. */
  pending: {
    heldMinor: string;
    inAccountMinor: string;
    inWithdrawalMinor: string;
  };
  /** Asked for, paid or failed in the period, oldest first, up to EXPORT_LIMIT. */
  withdrawals: GivingReportWithdrawal[];
  withdrawalsLimited: boolean;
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
    // Settlement is the organisation's money: owner, HQ admins and Finance (a branch admin and a
    // Viewer are refused), always the whole organisation, whatever branch was asked for.
    const settling = kind === 'settlement';
    if (settling)
      assertSettlementReader(await givingSeatOf(db, userId, organisationId));
    const branchId = settling ? null : scope.branchId;
    // The dashboard's numbers, held to the same branch (and its period checks).
    const overview = await givingOverview(db, userId, organisationId, {
      from: q.from,
      to: q.to,
      ...(branchId ? { branchId } : {}),
    });
    const names = await db.execute<{ org: string; branch: string | null }>(sql`
      SELECT o.name AS org, b.name AS branch
        FROM giving_organisations o
        LEFT JOIN giving_branches b ON b.organisation_id = o.id AND b.id = ${branchId}::uuid
       WHERE o.id = ${organisationId}`);
    const branchName = branchId ? (names.rows[0]?.branch ?? null) : null;
    const lines = (
      rows: { name: string; count: number; totalMinor: string }[],
    ): GivingReportLine[] =>
      rows.map((row) => ({
        name: row.name,
        count: row.count,
        totalMinor: row.totalMinor,
      }));
    let byBranch: GivingReportLine[] | null = null;
    if (branchesInForce(scope) && !settling)
      byBranch = branchId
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

    const settlement = settling
      ? await settlementReport(db, organisationId, q)
      : null;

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
      branchId,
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
      settlement,
    };
  });
}

/**
 * The settlement report's figures (spec §11): the organisation's totals at the end of the last day
 * less those at the start of the first, by `settlementAsOf`'s rules (the Settlement view's), so a
 * period's Given less fees is its Paid out plus the change in what is pending. The closing Pending
 * is the figure at the period's end, and the opening Pending the figure at its start. Withdrawals are
 * every one asked for, paid or failed in the period (the ones that move its figures): what each
 * sends, the fee the organisation paid on it, and when its last part was paid.
 */
async function settlementReport(
  db: Database,
  organisationId: string,
  q: GivingPeriodQuery,
): Promise<GivingReportSettlement> {
  const bounds = await db.execute<{ start: Date | string; end: Date | string }>(
    sql`SELECT ${lagosStart(q.from)} AS start, ${lagosEnd(q.to)} AS "end"`,
  );
  const start = new Date(bounds.rows[0]?.start ?? 0);
  const end = new Date(bounds.rows[0]?.end ?? 0);
  const [opening, closing] = await Promise.all([
    settlementAsOf(db, { organisationId, asOf: start }),
    settlementAsOf(db, { organisationId, asOf: end }),
  ]);
  const result = await db.execute<{
    group_id: string;
    created_at: Date | string;
    amount: string;
    fee: string;
    asked: string;
    paid: string | null;
    parts: { amount: string; status: string }[];
  }>(sql`
    WITH own AS (
      SELECT p.*, COALESCE(p.withdrawal_group_id, p.id) AS group_id,
             CASE
               WHEN p.status = 'PAID' THEN
                 (SELECT COALESCE(SUM(CASE WHEN e.side = 'debit' THEN e.amount_minor ELSE -e.amount_minor END), 0)
                    FROM ledger_entries e
                    JOIN ledger_accounts a ON a.id = e.account_id
                    JOIN ledger_transactions t ON t.id = e.transaction_id
                   WHERE t.payout_id = p.id AND a.code = 'organisation_payable'
                     AND a.organisation_id = p.organisation_id) - p.amount_minor
               WHEN p.status IN ('REQUESTED', 'PROCESSING') THEN p.user_fee_minor
               ELSE 0
             END AS fee_paid,
             (SELECT min(x.created_at) FROM status_transitions x
               WHERE x.entity_type = 'payout' AND x.entity_id = p.id
                 AND x.to_status IN ('FAILED', 'REVERSED')) AS failed_at
        FROM payouts p
       WHERE p.organisation_id = ${organisationId}),
    grouped AS (
      SELECT group_id,
             min(created_at) AS created_at,
             sum(amount_minor)::text AS amount,
             sum(fee_paid)::text AS fee,
             to_char(min(created_at) AT TIME ZONE ${LAGOS_TIME_ZONE}, 'YYYY-MM-DD HH24:MI') AS asked,
             to_char(max(paid_at) FILTER (WHERE status = 'PAID') AT TIME ZONE ${LAGOS_TIME_ZONE},
                     'YYYY-MM-DD HH24:MI') AS paid,
             json_agg(json_build_object('amount', amount_minor::text, 'status', status)
                      ORDER BY group_part NULLS FIRST, created_at, id) AS parts,
             bool_or(status = 'PAID' AND paid_at >= ${start.toISOString()}::timestamptz
                     AND paid_at < ${end.toISOString()}::timestamptz) AS paid_in,
             bool_or(failed_at >= ${start.toISOString()}::timestamptz
                     AND failed_at < ${end.toISOString()}::timestamptz) AS failed_in
        FROM own GROUP BY group_id)
    SELECT * FROM grouped
     WHERE (created_at >= ${start.toISOString()}::timestamptz
            AND created_at < ${end.toISOString()}::timestamptz)
        OR paid_in OR failed_in
     ORDER BY created_at, group_id
     LIMIT ${EXPORT_LIMIT + 1}`);
  const withdrawals = result.rows
    .slice(0, EXPORT_LIMIT)
    .map((row): GivingReportWithdrawal => {
      const base = withdrawalRowOf(row);
      return {
        reference: base.reference,
        asked: row.asked,
        paid: row.paid,
        amountMinor: base.amountMinor,
        feeMinor: row.fee,
        status: base.status,
      };
    });
  const change = (now: bigint, before: bigint) => String(now - before);
  return {
    givenMinor: change(closing.givenMinor, opening.givenMinor),
    giftFeesMinor: change(closing.giftFeesMinor, opening.giftFeesMinor),
    withdrawalFeesMinor: change(
      closing.withdrawalFeesMinor,
      opening.withdrawalFeesMinor,
    ),
    paidOutMinor: change(closing.paidOutMinor, opening.paidOutMinor),
    openingPending: {
      heldMinor: String(opening.pending.heldMinor),
      inAccountMinor: String(opening.pending.inAccountMinor),
      inWithdrawalMinor: String(opening.pending.inWithdrawalMinor),
    },
    pending: {
      heldMinor: String(closing.pending.heldMinor),
      inAccountMinor: String(closing.pending.inAccountMinor),
      inWithdrawalMinor: String(closing.pending.inWithdrawalMinor),
    },
    withdrawals,
    withdrawalsLimited: result.rows.length > EXPORT_LIMIT,
  };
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
