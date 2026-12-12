import type { OrganisationWithdrawalRow } from '@tipme/contracts';
import { sql } from 'drizzle-orm';
import type { Database } from '../client.js';
import { OperationError, guarded } from './errors.js';
import { givingSeatOf } from './giving-access.js';
import { payoutFeePaidSql } from './giving-withdraw-fee.js';

// Giving slice 3b (spec §8): the withdrawals an organisation asked for, one row per request.

const PAGE = 20;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const PART_STATUS: Record<
  string,
  OrganisationWithdrawalRow['parts'][number]['status']
> = {
  REQUESTED: 'requested',
  PROCESSING: 'processing',
  PAID: 'paid',
  FAILED: 'failed',
  REVERSED: 'failed',
};

/**
 * The reference a withdrawal is known by, in the shape of a gift's. From the random tail of its
 * group id: the head of a time-ordered id is the clock, the same for withdrawals made together.
 */
export const withdrawalReference = (groupId: string): string => {
  const tail = groupId.replaceAll('-', '').slice(-8).toUpperCase();
  return `TMW-${tail.slice(0, 4)}-${tail.slice(4)}`;
};

/** A grouped withdrawal as the organisation reads it (the list's and the settlement report's rows). */
export function withdrawalRowOf(row: {
  group_id: string;
  created_at: Date | string;
  amount: string;
  fee: string;
  parts: { amount: string; status: string }[];
}): OrganisationWithdrawalRow {
  const parts = row.parts.map((part) => ({
    amountMinor: part.amount,
    status: PART_STATUS[part.status] ?? 'processing',
  }));
  const paid = parts.filter((part) => part.status === 'paid').length;
  const failed = parts.filter((part) => part.status === 'failed').length;
  const settled = paid + failed === parts.length;
  return {
    groupId: row.group_id,
    reference: withdrawalReference(row.group_id),
    createdAt: new Date(row.created_at).toISOString(),
    amountMinor: row.amount,
    feeMinor: row.fee,
    parts,
    status: !settled
      ? 'on_the_way'
      : failed === 0
        ? 'paid'
        : paid === 0
          ? 'failed'
          : 'part_paid',
  };
}

/**
 * Who sees the list: the owner, HQ admins and Finance. No seat reads as an unknown organisation
 * (NOT_A_GIVING_ADMIN); another seat is GIVING_SETTLEMENT_NOT_ALLOWED. Newest first, `PAGE` to a
 * page; `next` is the last row's group id, to pass back as the cursor. Never a partner reference
 * or a provider name.
 */
export function listOrganisationWithdrawals(
  db: Database,
  input: { userId: string; organisationId: string; cursor?: string },
): Promise<{ rows: OrganisationWithdrawalRow[]; next: string | null }> {
  return guarded(async () => {
    const seat = await givingSeatOf(db, input.userId, input.organisationId);
    if (!['owner', 'hq_admin', 'finance'].includes(seat.role))
      throw new OperationError('GIVING_SETTLEMENT_NOT_ALLOWED');
    if (input.cursor !== undefined && !UUID.test(input.cursor))
      throw new OperationError('INVALID_INPUT');
    const after = input.cursor
      ? sql`WHERE (g.created_at, g.group_id) < (
              SELECT k.created_at, k.group_id FROM grouped k WHERE k.group_id = ${input.cursor}::uuid)`
      : sql``;
    const result = await db.execute<{
      group_id: string;
      created_at: Date | string;
      amount: string;
      fee: string;
      parts: { amount: string; status: string }[];
    }>(sql`
      WITH own AS (
        SELECT p.*, COALESCE(p.withdrawal_group_id, p.id) AS group_id,
               ${payoutFeePaidSql('p')} AS fee_paid
          FROM payouts p
         WHERE p.organisation_id = ${input.organisationId}),
      grouped AS (
        SELECT group_id,
               min(created_at) AS created_at,
               sum(amount_minor)::text AS amount,
               sum(fee_paid)::text AS fee,
               json_agg(json_build_object('amount', amount_minor::text, 'status', status)
                        ORDER BY group_part NULLS FIRST, created_at, id) AS parts
          FROM own GROUP BY group_id)
      SELECT g.group_id, g.created_at, g.amount, g.fee, g.parts
        FROM grouped g ${after}
       ORDER BY g.created_at DESC, g.group_id DESC
       LIMIT ${PAGE + 1}`);
    const rows = result.rows.slice(0, PAGE).map(withdrawalRowOf);
    return {
      rows,
      next:
        result.rows.length > PAGE
          ? (rows[rows.length - 1]?.groupId ?? null)
          : null,
    };
  });
}

/** Whether this organisation already has a payout made under the Idempotency-Key (a replay). */
export function givingWithdrawalKeyUsed(
  db: Database,
  input: { organisationId: string; key: string },
): Promise<boolean> {
  return guarded(async () => {
    const result = await db.execute(sql`
      SELECT 1 FROM payouts
       WHERE idempotency_key = ${input.key} AND organisation_id = ${input.organisationId}
       LIMIT 1`);
    return result.rows.length > 0;
  });
}
