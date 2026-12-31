import { inArray, sql, type SQL } from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import { unsettledDisputeSql } from './dispute-state.js';

/*
 * Tips from abroad (ADR-0018): what a paid dollar tip still holds, read from its own postings. Cents and
 * kobo are separate columns and never meet in one sum.
 */

/** A paid dollar tip, and what is left of it after any money given back. */
export interface DollarTipState {
  tipId: string;
  profileId: string;
  provider: string;
  environment: 'sandbox' | 'live';
  chargeReference: string | null;
  paidAt: Date;
  /** Its dollars were exchanged: the creator's naira is held by TipMe or was sent on. */
  exchanged: boolean;
  /** Cents of the tip not given back. */
  dollarsMinor: bigint;
  /** Kobo promised for those cents. */
  promisedMinor: bigint;
  /** Kobo of that still waiting for its exchange, the creator's. Zero once exchanged. */
  awaitingMinor: bigint;
}

/** One row per paid dollar tip that `where` keeps, on `p` (tip_dollar_payments) and `t` (tips). */
const stateSql = (where: SQL) => sql`
  SELECT p.tip_id, t.profile_id, p.provider, p.environment::text AS environment, p.charge_reference,
         (extract(epoch FROM p.paid_at) * 1000)::bigint::text AS paid_ms, x.tip_id IS NOT NULL AS exchanged,
         COALESCE(SUM(CASE e.side WHEN 'credit' THEN e.amount_minor ELSE -e.amount_minor END)
           FILTER (WHERE l.currency = 'USD' AND a.code = 'currency_exchange'), 0)::text AS dollars,
         COALESCE(SUM(CASE e.side WHEN 'debit' THEN e.amount_minor ELSE -e.amount_minor END)
           FILTER (WHERE l.currency = 'NGN' AND a.code IN ('currency_exchange', 'awaiting_exchange')), 0)::text AS promised,
         (CASE WHEN x.tip_id IS NULL THEN
           COALESCE(SUM(CASE e.side WHEN 'debit' THEN e.amount_minor ELSE -e.amount_minor END)
             FILTER (WHERE l.currency = 'NGN' AND a.code = 'awaiting_exchange'), 0) ELSE 0 END)::text AS awaiting
    FROM tip_dollar_payments p
    JOIN tips t ON t.id = p.tip_id
    LEFT JOIN dollar_exchange_tips x ON x.tip_id = p.tip_id
    JOIN ledger_transactions l ON l.tip_id = p.tip_id
    JOIN ledger_entries e ON e.transaction_id = l.id
    JOIN ledger_accounts a ON a.id = e.account_id
   WHERE ${where}
   GROUP BY p.tip_id, t.profile_id, x.tip_id`;

type StateRow = {
  tip_id: string;
  profile_id: string;
  provider: string;
  environment: 'sandbox' | 'live';
  charge_reference: string | null;
  paid_ms: string;
  exchanged: boolean;
  dollars: string;
  promised: string;
  awaiting: string;
};
const stateOf = (row: StateRow): DollarTipState => ({
  tipId: row.tip_id,
  profileId: row.profile_id,
  provider: row.provider,
  environment: row.environment,
  chargeReference: row.charge_reference,
  paidAt: new Date(Number(row.paid_ms)),
  exchanged: row.exchanged,
  dollarsMinor: BigInt(row.dollars),
  promisedMinor: BigInt(row.promised),
  awaitingMinor: BigInt(row.awaiting),
});

/** Null for a naira tip, and for a dollar one not paid. Read under the tip's lock to act on. */
export async function dollarTipState(
  db: Database | Tx,
  tipId: string,
): Promise<DollarTipState | null> {
  const { rows } = await db.execute<StateRow>(
    stateSql(sql`p.tip_id = ${tipId}`),
  );
  return rows[0] ? stateOf(rows[0]) : null;
}

/**
 * A refund's booking (the refund's id as SQL): both its postings, or for a tip whose naira had all gone
 * back already, the one in dollars.
 */
export const refundBookedSql = (refundId: SQL): SQL =>
  sql`EXISTS (SELECT 1 FROM ledger_transactions b
    WHERE b.operation_key IN ('collect_refund.' || ${refundId}::text, 'collect_refund.' || ${refundId}::text || '.usd'))`;

/** A refund of the dollar tip that may still give dollars back, or did and isn't booked. */
export function unfinishedDollarRefundSql(tipId: SQL): SQL {
  return sql`EXISTS (
    SELECT 1 FROM tip_refunds r
     WHERE r.tip_id = ${tipId}
       AND (r.status <> 'FAILED' OR r.dollar_refunded_minor IS NOT NULL)
       AND NOT ${refundBookedSql(sql`r.id`)})`;
}

/**
 * The tip's dollars are in an exchange whose outcome isn't known yet. Nothing may give any of them back
 * until it is: the exchange is booked for exactly the dollars its tips held. Read under the tip's lock.
 */
export async function dollarExchangeOpen(
  db: Database | Tx,
  tipId: string,
): Promise<boolean> {
  const { rows } = await db.execute(sql`
    SELECT 1 FROM dollar_exchange_request_tips rt
      JOIN dollar_exchange_requests r ON r.id = rt.request_id
     WHERE rt.tip_id = ${tipId} AND r.status = 'asked' LIMIT 1`);
  return rows.length > 0;
}

/** Cents that refunds asked for still have to give back, from the partner's dollar balance. */
export async function dollarsOwedToRefunds(db: Database | Tx): Promise<bigint> {
  const { rows } = await db.execute<{ owed: string }>(sql`
    SELECT COALESCE(SUM(r.dollar_minor), 0)::text AS owed FROM tip_refunds r
     WHERE r.dollar_minor IS NOT NULL AND r.status <> 'FAILED' AND r.dollar_refunded_minor IS NULL`);
  return BigInt(rows[0]?.owed ?? '0');
}

/**
 * A person's kobo still waiting as dollars, on the tips `when` keeps (it is given the tip's id): the parts
 * the balance shows as held for a refund or a dispute instead of on its way.
 */
export function awaitingOnTipsSql(
  profile: SQL,
  when: (tipId: SQL) => SQL,
): SQL {
  return sql`(SELECT COALESCE(SUM(CASE w.side WHEN 'debit' THEN w.amount_minor ELSE -w.amount_minor END), 0)
     FROM ledger_accounts wa
     JOIN ledger_entries w ON w.account_id = wa.id
     JOIN ledger_transactions wt ON wt.id = w.transaction_id
    WHERE wa.code = 'awaiting_exchange' AND wa.profile_id = ${profile} AND wt.tip_id IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM dollar_exchange_tips wx WHERE wx.tip_id = wt.tip_id)
      AND ${when(sql`wt.tip_id`)})`;
}

/**
 * Paid dollar tips an exchange may take now, oldest first, on `p`: not exchanged, and with nothing
 * about to give some of their dollars back (a refund not finished, or a dispute not settled).
 */
const exchangeableSql = sql`x.tip_id IS NULL
  AND NOT ${unfinishedDollarRefundSql(sql`p.tip_id`)}
  AND NOT ${unsettledDisputeSql(sql`p.tip_id`, { closed: 'unsettled' })}`;

export async function exchangeableDollarTips(
  db: Database | Tx,
  i: {
    provider: string;
    environment: 'sandbox' | 'live';
    limit: number;
    /** Only these, when given. */
    tipIds?: string[];
  },
): Promise<DollarTipState[]> {
  const { rows } = await db.execute<StateRow>(sql`
    SELECT * FROM (${stateSql(sql`p.provider = ${i.provider} AND p.environment = ${i.environment}
      AND ${i.tipIds ? inArray(sql`p.tip_id`, i.tipIds) : sql`true`} AND ${exchangeableSql}`)}) s
     WHERE s.dollars::bigint > 0
     ORDER BY s.paid_ms::bigint, s.tip_id
     LIMIT ${i.limit}`);
  return rows.map(stateOf);
}

/** How many of those were paid before `before`, their dollars, and when the oldest was. */
export async function dollarsWaitingSince(
  db: Database | Tx,
  before: Date,
): Promise<{ tips: number; dollarsMinor: bigint; oldest: Date } | null> {
  const { rows } = await db.execute<{
    tips: number;
    dollars: string | null;
    oldest_ms: string | null;
  }>(sql`
    SELECT count(*)::int AS tips, sum(s.dollars::bigint)::text AS dollars,
           min(s.paid_ms::bigint)::text AS oldest_ms
      FROM (${stateSql(sql`p.paid_at < ${before.toISOString()}::timestamptz AND ${exchangeableSql}`)}) s
     WHERE s.dollars::bigint > 0`);
  const row = rows[0];
  return row?.dollars && row.oldest_ms
    ? {
        tips: row.tips,
        dollarsMinor: BigInt(row.dollars),
        oldest: new Date(Number(row.oldest_ms)),
      }
    : null;
}
