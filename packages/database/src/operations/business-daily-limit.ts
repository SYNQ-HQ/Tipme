import {
  BUSINESS_DAILY_LIMIT_MINOR,
  businessDailyLimitAllowed,
  lagosDayStart,
} from '@tipme/domain';
import { eq, sql } from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import { businesses } from '../schema.js';
import { recordAudit } from './audit.js';
import { OperationError } from './errors.js';
import { withAuditChange } from './staff.js';

/*
 * The most a business can withdraw in a Lagos day (owner, 28 Dec 2026): ₦2,000,000, or the higher
 * limit staff gave that one business. Read when used, never cached, so a change applies at once.
 * Raising it is the serious action `business.daily_limit`: a second person, a reason, audited.
 */

export const BUSINESS_DAILY_LIMIT_ACTION = 'business.daily_limit';

const DAY_MS = 86_400_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The limit in force, and whether it is the business's own (`own`) or everyone's. */
export async function businessDailyLimitOf(
  db: Database | Tx,
  businessId: string,
): Promise<{ limitMinor: bigint; own: boolean }> {
  if (!UUID.test(businessId)) throw new OperationError('BUSINESS_NOT_FOUND');
  const [row] = await db
    .select({ own: businesses.dailyWithdrawalLimitMinor })
    .from(businesses)
    .where(eq(businesses.id, businessId));
  if (!row) throw new OperationError('BUSINESS_NOT_FOUND');
  return {
    limitMinor: row.own ?? BUSINESS_DAILY_LIMIT_MINOR,
    own: row.own !== null,
  };
}

/**
 * What is left of today's limit: its payouts asked for today that haven't failed count, their fee
 * included, as for a person and an organisation. A request reads this under the business row's
 * lock, so two at once can't both use the same room.
 */
export async function businessWithdrawalRoom(
  tx: Database | Tx,
  businessId: string,
  now: Date,
): Promise<{ limitMinor: bigint; leftMinor: bigint }> {
  const { limitMinor } = await businessDailyLimitOf(tx, businessId);
  const start = lagosDayStart(now);
  const end = new Date(start.getTime() + DAY_MS);
  const result = await tx.execute<{ spent: string }>(sql`
    SELECT COALESCE(SUM(o.amount_minor + o.user_fee_minor), 0)::text AS spent
      FROM payouts o
     WHERE o.business_id = ${businessId} AND o.status <> 'FAILED'
       AND o.created_at >= ${start.toISOString()}::timestamptz
       AND o.created_at < ${end.toISOString()}::timestamptz`);
  const left = limitMinor - BigInt(result.rows[0]?.spent ?? '0');
  return { limitMinor, leftMinor: left > 0n ? left : 0n };
}

/** A limit as a serious action's payload carries it: kobo as digits, or null for everyone's. */
export function checkedDailyLimit(value: unknown): bigint | null {
  if (value === null) return null;
  if (typeof value !== 'string' || !/^[1-9][0-9]{0,11}$/.test(value))
    throw new OperationError('INVALID_INPUT');
  return BigInt(value);
}

/**
 * Gives one business a higher limit, or (null) puts it back on everyone's. Runs inside the serious
 * action: `approvedBy` is the second person, null when a lone holder acted alone. Never lower than
 * everyone's (pausing a business is how staff stop one), and never the limit already in force.
 */
export async function setBusinessDailyLimit(
  tx: Tx,
  input: {
    businessId: string;
    dailyLimitMinor: bigint | null;
    staffUserId: string;
    approvedBy: string | null;
    reason: string;
    now: Date;
  },
): Promise<{ limitMinor: string }> {
  const { businessId, dailyLimitMinor } = input;
  if (!UUID.test(businessId)) throw new OperationError('BUSINESS_NOT_FOUND');
  // The lock a withdrawal takes: one going through now finishes on the limit it was checked against.
  await tx.execute(
    sql`SELECT 1 FROM businesses WHERE id = ${businessId} FOR UPDATE`,
  );
  const from = await businessDailyLimitOf(tx, businessId);
  if (
    dailyLimitMinor === null
      ? !from.own
      : !businessDailyLimitAllowed(dailyLimitMinor) ||
        (from.own && from.limitMinor === dailyLimitMinor)
  )
    throw new OperationError('INVALID_INPUT');
  await tx
    .update(businesses)
    .set({ dailyWithdrawalLimitMinor: dailyLimitMinor })
    .where(eq(businesses.id, businessId));
  // Digits: a serious action's answer goes out as JSON.
  const limitMinor = String(dailyLimitMinor ?? BUSINESS_DAILY_LIMIT_MINOR);
  await recordAudit(tx, {
    staffUserId: input.staffUserId,
    action: 'business.daily_limit_changed',
    permission: 'businesses.manage',
    subjectType: 'business',
    subjectId: businessId,
    reason: withAuditChange(input.reason, {
      from: String(from.limitMinor),
      to: limitMinor,
      approvedBy: input.approvedBy,
    }),
    now: input.now,
  });
  return { limitMinor };
}
