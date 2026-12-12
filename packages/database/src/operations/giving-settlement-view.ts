import { GIVING_SETTLEMENT_ISSUE_KINDS } from '@tipme/contracts';
import { sql } from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import type { GivingSeat } from './giving-access.js';
import { organisationHeld } from './giving-money.js';
import { organisationBalanceIn } from './giving-withdraw-limits.js';
import { OperationError, guarded } from './errors.js';

// Giving phase 2, slice 3b Task 14 (spec §11, call S8): what an organisation reads about its money.
// - Given and gift fees count `successful` gifts with a price snapshot (those booked to the ledger;
//   phase 1 rows have none and never touched organisation_payable).
// - The totals add up, all time:
//     given − giftFees − withdrawalFees = paidOut + held + inAccount + inWithdrawal.
//   organisation_payable moves only when a payout is PAID (amount + user fee), so a withdrawal on its
//   way is counted once: its ₦50 in withdrawalFees, what it sends in inWithdrawal, and inAccount is
//   what can still be withdrawn (organisation_payable − held − amount and fee on their way).
// - Never a partner name or partner reference: issue kinds only.

/** Reconciliation differences an organisation sees: its collect transfers' and payouts' issues. */
const DIFFERENCE_KINDS: readonly string[] = [
  ...GIVING_SETTLEMENT_ISSUE_KINDS,
  'collect_transfer_stuck',
  'collect_transfer_review',
  // Not `collect_in_debt`: it is about TipMe's own partner account and is opened with an empty
  // subject, so it never names an organisation.
  'payout_failed',
  'payout_conflict',
  'payout_unexpected',
  'payout_unresolved',
  'payout_fee_short',
  'payout_fee_adjusted',
  'payout_held',
];

const READERS: readonly string[] = ['owner', 'hq_admin', 'finance'];

export interface OrganisationSettlementTotals {
  /** Successful gifts, all time. */
  givenMinor: bigint;
  /** Their fee_minor. */
  giftFeesMinor: bigint;
  /**
   * What the organisation paid in withdrawal fees: on PAID payouts, what their postings took from
   * its organisation_payable beyond the amount sent (the ₦50, plus a higher partner fee or less a
   * lower one); on payouts on their way, their user_fee_minor.
   */
  withdrawalFeesMinor: bigint;
  /** amount_minor of PAID organisation payouts. */
  paidOutMinor: bigint;
  pending: {
    heldMinor: bigint;
    inAccountMinor: bigint;
    inWithdrawalMinor: bigint;
  };
}

export type OrganisationSettlementView =
  | {
      scope: 'organisation';
      totals: OrganisationSettlementTotals;
      differences: { kind: string; openedAt: Date }[];
    }
  | { scope: 'branch'; givenMinor: bigint; giftFeesMinor: bigint };

/** The owner, HQ admins and Finance read the organisation's money; any other seat is refused. */
export function assertSettlementReader(seat: GivingSeat): void {
  if (!READERS.includes(seat.role))
    throw new OperationError('GIVING_SETTLEMENT_NOT_ALLOWED');
}

/**
 * The settlement view for a seat (call S8, S9). The owner, HQ admins and Finance get the whole
 * organisation; a branch admin, their branch's given and fees only; a Viewer,
 * GIVING_SETTLEMENT_NOT_ALLOWED.
 */
export function organisationSettlement(
  db: Database | Tx,
  i: { organisationId: string; seat: GivingSeat },
): Promise<OrganisationSettlementView> {
  return guarded(async () => {
    const { organisationId, seat } = i;
    if (seat.role === 'branch_admin' && seat.branchId !== null) {
      const result = await db.execute<{ given: string; fees: string }>(sql`
        SELECT COALESCE(SUM(amount_minor), 0)::text AS given,
               COALESCE(SUM(fee_minor), 0)::text AS fees
          FROM giving_gifts
         WHERE organisation_id = ${organisationId} AND branch_id = ${seat.branchId}
           AND status = 'successful' AND fee_minor IS NOT NULL`);
      const row = result.rows[0];
      return {
        scope: 'branch',
        givenMinor: BigInt(row?.given ?? '0'),
        giftFeesMinor: BigInt(row?.fees ?? '0'),
      };
    }
    assertSettlementReader(seat);
    const result = await db.execute<{
      given: string;
      fees: string;
      withdrawal_fees: string;
      paid_out: string;
      in_withdrawal: string;
    }>(sql`
      SELECT
        (SELECT COALESCE(SUM(amount_minor), 0) FROM giving_gifts
          WHERE organisation_id = ${organisationId} AND status = 'successful'
            AND fee_minor IS NOT NULL)::text AS given,
        (SELECT COALESCE(SUM(fee_minor), 0) FROM giving_gifts
          WHERE organisation_id = ${organisationId} AND status = 'successful'
            AND fee_minor IS NOT NULL)::text AS fees,
        ((SELECT COALESCE(SUM(CASE WHEN e.side = 'debit' THEN e.amount_minor ELSE -e.amount_minor END), 0)
            FROM ledger_entries e
            JOIN ledger_accounts a ON a.id = e.account_id
            JOIN ledger_transactions t ON t.id = e.transaction_id
            JOIN payouts p ON p.id = t.payout_id
           WHERE a.code = 'organisation_payable' AND a.organisation_id = ${organisationId}
             AND p.organisation_id = ${organisationId} AND p.status = 'PAID')
         - (SELECT COALESCE(SUM(amount_minor), 0) FROM payouts
             WHERE organisation_id = ${organisationId} AND status = 'PAID')
         + (SELECT COALESCE(SUM(user_fee_minor), 0) FROM payouts
             WHERE organisation_id = ${organisationId}
               AND status IN ('REQUESTED', 'PROCESSING')))::text AS withdrawal_fees,
        (SELECT COALESCE(SUM(amount_minor), 0) FROM payouts
          WHERE organisation_id = ${organisationId} AND status = 'PAID')::text AS paid_out,
        (SELECT COALESCE(SUM(amount_minor), 0) FROM payouts
          WHERE organisation_id = ${organisationId}
            AND status IN ('REQUESTED', 'PROCESSING'))::text AS in_withdrawal`);
    const row = result.rows[0];
    const heldMinor = await organisationHeld(db, organisationId);
    // organisation_payable − held − (amount + user fee) of withdrawals on their way: Task 11's read.
    const { availableMinor } = await organisationBalanceIn(db, organisationId);
    const issues = await db.execute<{
      kind: string;
      opened_at: Date | string;
    }>(sql`
      SELECT kind, opened_at FROM issues
       WHERE status = 'open'
         -- Most payout issues name only the payout: the organisation is found through it.
         AND (subject->>'organisationId' = ${organisationId}
              OR subject->>'payoutId' IN (
                SELECT id::text FROM payouts WHERE organisation_id = ${organisationId}))
         AND kind IN (${sql.join(
           DIFFERENCE_KINDS.map((kind) => sql`${kind}`),
           sql`, `,
         )})
       ORDER BY opened_at, id`);
    return {
      scope: 'organisation',
      totals: {
        givenMinor: BigInt(row?.given ?? '0'),
        giftFeesMinor: BigInt(row?.fees ?? '0'),
        withdrawalFeesMinor: BigInt(row?.withdrawal_fees ?? '0'),
        paidOutMinor: BigInt(row?.paid_out ?? '0'),
        pending: {
          heldMinor,
          // Floored at 0 (S8) as a display guard only: the withdrawal fees above count what was
          // actually paid, so this is below zero only if the organisation owes more than it holds.
          inAccountMinor: availableMinor > 0n ? availableMinor : 0n,
          inWithdrawalMinor: BigInt(row?.in_withdrawal ?? '0'),
        },
      },
      differences: issues.rows.map((issue) => ({
        kind: issue.kind,
        openedAt: new Date(issue.opened_at),
      })),
    };
  });
}

/**
 * One gift's fee, the organisation's part and when it was paid out:
 * - You collect: its share's `paid_at` (`tipme-gift-transfer-<giftId>`), to the organisation's
 *   account;
 * - direct: the paid time of the first PAID payout on the organisation's merchant account (by
 *   `account_reference`, in `paid_at` order) at which the payouts' amount + user fee so far cover the
 *   organisation's part of its direct gifts up to and including this one, in `verified_at` order
 *   (first in, first out), to the bank;
 * - otherwise null. A gift without a price snapshot (phase 1) has no fee and is never paid out here.
 */
export function giftSettlementOf(
  db: Database | Tx,
  giftId: string,
): Promise<{
  feeMinor: bigint;
  organisationMinor: bigint;
  paidOutAt: Date | null;
  paidOutTo: 'account' | 'bank' | null;
}> {
  return guarded(async () => {
    const result = await db.execute<{
      organisation_id: string;
      route: string;
      status: string;
      fee: string;
      organisation: string;
      priced: boolean;
      transfer_paid_at: Date | string | null;
    }>(sql`
      SELECT g.organisation_id, g.route, g.status,
             COALESCE(g.fee_minor, 0)::text AS fee,
             COALESCE(g.organisation_minor, g.amount_minor)::text AS organisation,
             g.fee_minor IS NOT NULL AS priced,
             (SELECT c.paid_at FROM collect_transfers c
               WHERE c.idempotency_key = 'tipme-gift-transfer-' || g.id::text) AS transfer_paid_at
        FROM giving_gifts g
       WHERE g.id = ${giftId}::uuid`);
    const gift = result.rows[0];
    if (!gift) throw new OperationError('NOT_A_GIVING_ADMIN');
    const parts = {
      feeMinor: BigInt(gift.fee),
      organisationMinor: BigInt(gift.organisation),
    };
    if (gift.route === 'collect' && gift.transfer_paid_at)
      return {
        ...parts,
        paidOutAt: new Date(gift.transfer_paid_at),
        paidOutTo: 'account',
      };
    if (
      gift.route === 'direct' &&
      gift.status === 'successful' &&
      gift.priced
    ) {
      const covered = await db.execute<{ paid_at: Date | string | null }>(sql`
        WITH gifts AS (
          SELECT id, SUM(organisation_minor) OVER (ORDER BY verified_at, id) AS upto
            FROM giving_gifts
           WHERE organisation_id = ${gift.organisation_id} AND route = 'direct'
             AND status = 'successful' AND organisation_minor IS NOT NULL
             AND verified_at IS NOT NULL),
        paid AS (
          SELECT p.paid_at,
                 SUM(p.amount_minor + p.user_fee_minor) OVER (ORDER BY p.paid_at, p.id) AS covered
            FROM payouts p
           WHERE p.organisation_id = ${gift.organisation_id} AND p.status = 'PAID'
             AND p.paid_at IS NOT NULL
             AND p.account_reference IN (
               SELECT a.provider_account_reference FROM payment_accounts a
                WHERE a.organisation_id = ${gift.organisation_id} AND NOT a.receive_only
                  AND a.provider_account_reference IS NOT NULL))
        SELECT min(paid.paid_at) AS paid_at
          FROM paid, gifts
         WHERE gifts.id = ${giftId}::uuid AND paid.covered >= gifts.upto`);
      const paidAt = covered.rows[0]?.paid_at;
      if (paidAt)
        return { ...parts, paidOutAt: new Date(paidAt), paidOutTo: 'bank' };
    }
    return { ...parts, paidOutAt: null, paidOutTo: null };
  });
}

/** What the organisation's PAID withdrawals sent with `paid_at` in [from, to). */
export function paidOutInPeriod(
  db: Database | Tx,
  i: { organisationId: string; from: Date; to: Date },
): Promise<bigint> {
  return guarded(async () => {
    const result = await db.execute<{ paid: string }>(sql`
      SELECT COALESCE(SUM(amount_minor), 0)::text AS paid FROM payouts
       WHERE organisation_id = ${i.organisationId} AND status = 'PAID'
         AND paid_at >= ${i.from.toISOString()}::timestamptz
         AND paid_at < ${i.to.toISOString()}::timestamptz`);
    return BigInt(result.rows[0]?.paid ?? '0');
  });
}

/**
 * The organisation's totals as they stood at `asOf` (a settlement report's period start and end),
 * by the same rules as `organisationSettlement`:
 * - Given and gift fees: successful, priced gifts made before `asOf`;
 * - a PAID payout counts from its `paid_at`: its amount in Paid out and what its postings took from
 *   the organisation_payable beyond the amount in withdrawal fees;
 * - a payout made before `asOf` and not yet paid then (still REQUESTED or PROCESSING, or paid later)
 *   is on its way: its amount in `inWithdrawalMinor`, its user fee in withdrawal fees. A payout that
 *   failed counts as on its way only if it is still, because a failure's time is not kept;
 * - held and organisation_payable are the ledger's entries made before `asOf`.
 * At a time after everything, it equals `organisationSettlement`'s totals.
 */
export function settlementAsOf(
  db: Database | Tx,
  i: { organisationId: string; asOf: Date },
): Promise<OrganisationSettlementTotals> {
  return guarded(async () => {
    const at = sql`${i.asOf.toISOString()}::timestamptz`;
    const result = await db.execute<{
      given: string;
      fees: string;
      withdrawal_fees: string;
      paid_out: string;
      in_withdrawal: string;
      in_withdrawal_fee: string;
      payable: string;
      held: string;
    }>(sql`
      SELECT
        (SELECT COALESCE(SUM(amount_minor), 0) FROM giving_gifts
          WHERE organisation_id = ${i.organisationId} AND status = 'successful'
            AND fee_minor IS NOT NULL AND created_at < ${at})::text AS given,
        (SELECT COALESCE(SUM(fee_minor), 0) FROM giving_gifts
          WHERE organisation_id = ${i.organisationId} AND status = 'successful'
            AND fee_minor IS NOT NULL AND created_at < ${at})::text AS fees,
        ((SELECT COALESCE(SUM(CASE WHEN e.side = 'debit' THEN e.amount_minor ELSE -e.amount_minor END), 0)
            FROM ledger_entries e
            JOIN ledger_accounts a ON a.id = e.account_id
            JOIN ledger_transactions t ON t.id = e.transaction_id
            JOIN payouts p ON p.id = t.payout_id
           WHERE a.code = 'organisation_payable' AND a.organisation_id = ${i.organisationId}
             AND p.organisation_id = ${i.organisationId} AND p.status = 'PAID' AND p.paid_at < ${at})
         - (SELECT COALESCE(SUM(amount_minor), 0) FROM payouts
             WHERE organisation_id = ${i.organisationId} AND status = 'PAID' AND paid_at < ${at}))::text
          AS withdrawal_fees,
        (SELECT COALESCE(SUM(amount_minor), 0) FROM payouts
          WHERE organisation_id = ${i.organisationId} AND status = 'PAID' AND paid_at < ${at})::text AS paid_out,
        (SELECT COALESCE(SUM(amount_minor), 0) FROM payouts
          WHERE organisation_id = ${i.organisationId} AND created_at < ${at}
            AND (status IN ('REQUESTED', 'PROCESSING') OR (status = 'PAID' AND paid_at >= ${at})))::text
          AS in_withdrawal,
        (SELECT COALESCE(SUM(user_fee_minor), 0) FROM payouts
          WHERE organisation_id = ${i.organisationId} AND created_at < ${at}
            AND (status IN ('REQUESTED', 'PROCESSING') OR (status = 'PAID' AND paid_at >= ${at})))::text
          AS in_withdrawal_fee,
        (SELECT COALESCE(SUM(CASE WHEN e.side = 'credit' THEN e.amount_minor ELSE -e.amount_minor END), 0)
           FROM ledger_entries e
           JOIN ledger_accounts a ON a.id = e.account_id
           JOIN ledger_transactions t ON t.id = e.transaction_id
           LEFT JOIN payouts p ON p.id = t.payout_id
          WHERE a.code = 'organisation_payable' AND a.organisation_id = ${i.organisationId}
            AND CASE WHEN p.status = 'PAID' THEN p.paid_at < ${at} ELSE e.created_at < ${at} END)::text
          AS payable,
        (SELECT COALESCE(SUM(CASE WHEN e.side = 'debit' THEN e.amount_minor ELSE -e.amount_minor END), 0)
           FROM ledger_entries e JOIN ledger_accounts a ON a.id = e.account_id
          WHERE a.code = 'held_for_recipients' AND a.organisation_id = ${i.organisationId}
            AND e.created_at < ${at})::text AS held`);
    const row = result.rows[0];
    const inWithdrawalMinor = BigInt(row?.in_withdrawal ?? '0');
    const inWithdrawalFee = BigInt(row?.in_withdrawal_fee ?? '0');
    const heldMinor = BigInt(row?.held ?? '0');
    const available =
      BigInt(row?.payable ?? '0') -
      heldMinor -
      inWithdrawalMinor -
      inWithdrawalFee;
    return {
      givenMinor: BigInt(row?.given ?? '0'),
      giftFeesMinor: BigInt(row?.fees ?? '0'),
      withdrawalFeesMinor:
        BigInt(row?.withdrawal_fees ?? '0') + inWithdrawalFee,
      paidOutMinor: BigInt(row?.paid_out ?? '0'),
      pending: {
        heldMinor,
        inAccountMinor: available > 0n ? available : 0n,
        inWithdrawalMinor,
      },
    };
  });
}
