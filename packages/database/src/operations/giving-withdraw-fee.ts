import { sql } from 'drizzle-orm';

// Giving slice 3b: what a payout cost the organisation, in one place for the withdrawals list and
// the settlement report so they always agree.

/**
 * SQL for the fee one payout cost its organisation, in kobo. `alias` names the payouts row in the
 * query (a plain identifier). A PAID payout: the organisation_payable debit its ledger transaction
 * made, less the amount (so the partner's actual fee, whatever it was). On its way (REQUESTED or
 * PROCESSING): the fee it asked for. Failed or reversed: nothing was paid.
 */
export const payoutFeePaidSql = (alias: string) => {
  const p = sql.raw(alias);
  return sql`CASE
    WHEN ${p}.status = 'PAID' THEN
      (SELECT COALESCE(SUM(CASE WHEN e.side = 'debit' THEN e.amount_minor ELSE -e.amount_minor END), 0)
         FROM ledger_entries e
         JOIN ledger_accounts a ON a.id = e.account_id
         JOIN ledger_transactions t ON t.id = e.transaction_id
        WHERE t.payout_id = ${p}.id AND a.code = 'organisation_payable'
          AND a.organisation_id = ${p}.organisation_id) - ${p}.amount_minor
    WHEN ${p}.status IN ('REQUESTED', 'PROCESSING') THEN ${p}.user_fee_minor
    ELSE 0
  END`;
};
