import { bachsEnvironment, recordedProviderName } from '@tipme/contracts';
import { lagosDayStart } from '@tipme/domain';
import { and, eq, isNull, sql } from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import {
  collectBankNameReviews,
  givingAdmins,
  givingOrganisations,
  withdrawalHolds,
} from '../schema.js';
import { OperationError } from './errors.js';
import { givingLimitsInForce } from './giving-limit-settings.js';
import { organisationHeld } from './giving-money.js';
import { organisationBankView } from './giving-settlement-bank.js';

// Giving phase 2, slice 3b (spec §7, §8): what an organisation may withdraw, and who may ask.

const DAY_MS = 86_400_000;

/**
 * What TipMe owes an organisation now and it may draw on: its `organisation_payable`, less what its
 * withdrawals in flight reserve (amount and the fee it pays) and what TipMe still holds for it (a You
 * collect gift not yet transferred to its account), as for a person's balance. May be below zero.
 */
export async function organisationBalanceIn(
  tx: Database | Tx,
  organisationId: string,
): Promise<{ availableMinor: bigint }> {
  const result = await tx.execute<{
    payable: string;
    reserved: string;
    held: string;
  }>(sql`
    SELECT
      (SELECT COALESCE(SUM(CASE WHEN e.side = 'credit' THEN e.amount_minor ELSE -e.amount_minor END), 0)
         FROM ledger_entries e JOIN ledger_accounts a ON a.id = e.account_id
        WHERE a.code = 'organisation_payable' AND a.organisation_id = ${organisationId})::text AS payable,
      (SELECT COALESCE(SUM(p.amount_minor + p.user_fee_minor), 0) FROM payouts p
        WHERE p.organisation_id = ${organisationId} AND p.status IN ('REQUESTED', 'PROCESSING'))::text AS reserved,
      (SELECT COALESCE(SUM(CASE WHEN e.side = 'debit' THEN e.amount_minor ELSE -e.amount_minor END), 0)
         FROM ledger_entries e JOIN ledger_accounts a ON a.id = e.account_id
        WHERE a.code = 'held_for_recipients' AND a.organisation_id = ${organisationId})::text AS held`);
  const row = result.rows[0];
  return {
    availableMinor:
      BigInt(row?.payable ?? '0') -
      BigInt(row?.reserved ?? '0') -
      BigInt(row?.held ?? '0'),
  };
}

/**
 * Closing an account: refused while a Giving organisation the person owns has money in it, or on its
 * way to it (a gift still being paid) or to its bank (a withdrawal). A balance below zero, a debt,
 * doesn't refuse, as for a page. An organisation has one owner and nobody else can take the seat, so
 * closing would leave its money with nobody to withdraw it.
 *
 * Each organisation's row is locked, which conflicts with a new gift's or withdrawal's `FOR KEY SHARE`.
 */
export async function refuseWhileGivingHoldsMoney(
  tx: Tx,
  ownerUserId: string,
): Promise<void> {
  const owned = await tx.execute<{ id: string }>(sql`
    SELECT o.id FROM giving_organisations o
     WHERE EXISTS (SELECT 1 FROM giving_admins g
                    WHERE g.organisation_id = o.id AND g.user_id = ${ownerUserId}
                      AND g.role = 'owner' AND g.removed_at IS NULL)
     ORDER BY o.id
       FOR UPDATE OF o`);
  for (const { id } of owned.rows) {
    const { availableMinor } = await organisationBalanceIn(tx, id);
    if (availableMinor > 0n || (await organisationHeld(tx, id)) > 0n)
      throw new OperationError('GIVING_ORG_HAS_MONEY');
    const moving = await tx.execute<{ moving: boolean }>(sql`
      SELECT EXISTS (SELECT 1 FROM payouts p
                      WHERE p.organisation_id = ${id} AND p.status IN ('REQUESTED', 'PROCESSING'))
          OR EXISTS (SELECT 1 FROM giving_gifts g
                      WHERE g.organisation_id = ${id} AND g.status = 'pending') AS moving`);
    if (moving.rows[0]?.moving)
      throw new OperationError('GIVING_ORG_HAS_MONEY');
  }
}

/** First cap only while the organisation has never withdrawn and has had a You collect gift (call S10); the daily limit always. Counts non-FAILED payouts' amount + user fee in the Lagos day. */
export async function organisationWithdrawalRoom(
  tx: Database | Tx,
  organisationId: string,
  now: Date,
): Promise<{
  firstCapMinor: bigint | null;
  dailyLimitMinor: bigint | null;
  dailyLeftMinor: bigint | null;
}> {
  const limits = await givingLimitsInForce(tx, now);
  const start = lagosDayStart(now);
  const end = new Date(start.getTime() + DAY_MS);
  const result = await tx.execute<{
    spent: string;
    withdrew: boolean;
    collected: boolean;
  }>(sql`
    SELECT
      (SELECT COALESCE(SUM(o.amount_minor + o.user_fee_minor), 0) FROM payouts o
        WHERE o.organisation_id = ${organisationId} AND o.status <> 'FAILED'
          AND o.created_at >= ${start.toISOString()}::timestamptz
          AND o.created_at < ${end.toISOString()}::timestamptz)::text AS spent,
      EXISTS (SELECT 1 FROM payouts o
               WHERE o.organisation_id = ${organisationId} AND o.status <> 'FAILED') AS withdrew,
      EXISTS (SELECT 1 FROM giving_gifts g
               WHERE g.organisation_id = ${organisationId} AND g.route = 'collect'
                 AND g.status IN ('successful', 'refunded')) AS collected`);
  const row = result.rows[0];
  const left = limits.dailyLimitMinor - BigInt(row?.spent ?? '0');
  return {
    firstCapMinor:
      row?.collected === true && row.withdrew !== true
        ? limits.firstWithdrawalCapMinor
        : null,
    dailyLimitMinor: limits.dailyLimitMinor,
    dailyLeftMinor: left > 0n ? left : 0n,
  };
}

/** Owner always; an HQ admin with may_withdraw who isn't lapse-suspended; nobody else. Throws GIVING_WITHDRAW_NOT_ALLOWED. */
export async function mayWithdrawUnderLock(
  tx: Database | Tx,
  userId: string,
  organisationId: string,
): Promise<void> {
  const [seat] = await tx
    .select({
      role: givingAdmins.role,
      mayWithdraw: givingAdmins.mayWithdraw,
      lapseSuspendedAt: givingAdmins.lapseSuspendedAt,
    })
    .from(givingAdmins)
    .where(
      and(
        eq(givingAdmins.organisationId, organisationId),
        eq(givingAdmins.userId, userId),
        isNull(givingAdmins.removedAt),
      ),
    )
    .limit(1);
  const allowed =
    seat?.role === 'owner' ||
    (seat?.role === 'hq_admin' &&
      seat.mayWithdraw &&
      seat.lapseSuspendedAt === null);
  if (!allowed) throw new OperationError('GIVING_WITHDRAW_NOT_ALLOWED');
}

/**
 * Whether the person asking has a reported account takeover open, on their account or its page
 * (`withdrawal_holds`, reason `account_takeover`, not released). As a business's withdrawals stop
 * when an owner's account is frozen (R2-B), an organisation's withdrawal by that person waits:
 * whoever holds the account may be the one who took it. Refused as `WITHDRAWALS_PAUSED`.
 */
export async function refuseAskerUnderTakeover(
  tx: Database | Tx,
  userId: string,
): Promise<void> {
  const [held] = await tx
    .select({ id: withdrawalHolds.id })
    .from(withdrawalHolds)
    .where(
      and(
        eq(withdrawalHolds.reason, 'account_takeover'),
        sql`(${withdrawalHolds.userId} = ${userId} OR ${withdrawalHolds.profileId} IN (
          SELECT p.id FROM profiles p WHERE p.user_id = ${userId}))`,
        isNull(withdrawalHolds.releasedAt),
      ),
    )
    .limit(1);
  if (held) throw new OperationError('WITHDRAWALS_PAUSED');
}

/**
 * Whether the organisation's money may leave at all (call S12): only a verified organisation's. A
 * suspended one's withdrawals wait until staff lift the suspension; false for a missing one.
 */
export async function organisationMayPayOut(
  tx: Database | Tx,
  organisationId: string,
): Promise<boolean> {
  const [row] = await tx
    .select({ status: givingOrganisations.status })
    .from(givingOrganisations)
    .where(eq(givingOrganisations.id, organisationId));
  return row?.status === 'verified';
}

/**
 * Why the organisation's bank at `provider` can't be paid to yet, from what slice 3a stores
 * (`organisationBankView`, spec §8): no current bank is `no_destination`; a name not yet passed
 * (`review`, or no check at all), an open bank-name review, or a replacing bank still in its 24
 * hours is `destination_pending`. Null when withdrawals may go to it.
 */
export async function organisationBankBlock(
  tx: Database | Tx,
  input: { organisationId: string; provider: string; now: Date },
): Promise<'no_destination' | 'destination_pending' | null> {
  const view = await organisationBankView(tx, {
    organisationId: input.organisationId,
    provider: recordedProviderName(input.provider),
    now: input.now,
    environment: bachsEnvironment(input.provider) ?? undefined,
  });
  if (!view) return 'no_destination';
  if (view.nameCheck === 'review' || view.heldUntil !== null)
    return 'destination_pending';
  const [open] = await tx
    .select({ id: collectBankNameReviews.id })
    .from(collectBankNameReviews)
    .where(
      and(
        eq(collectBankNameReviews.organisationId, input.organisationId),
        eq(collectBankNameReviews.status, 'open'),
      ),
    )
    .limit(1);
  return open ? 'destination_pending' : null;
}
