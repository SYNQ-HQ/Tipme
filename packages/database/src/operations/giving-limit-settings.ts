import {
  GIVING_LIMIT_DEFAULTS,
  givingLimitsProblem,
  nairaText,
  type GivingLimits,
} from '@tipme/domain';
import { and, desc, eq, lte } from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import { approvalRequests, givingLimitSettings } from '../schema.js';
import { recordAudit } from './audit.js';
import { OperationError } from './errors.js';
import { newId } from './ids.js';
import { withAuditChange } from './staff.js';

/*
 * The limits on an organisation's gifts, as staff settings (Giving slice 3a, call S13), read like
 * collect-settings.ts: append-only history, the latest row whose `effective_from` has passed is in
 * force, and with no row the coded defaults apply. Read when used, never cached, so a change applies
 * at once. Changing them is the serious action `giving_limits.change`, audited under `giving.fees`.
 */

export const GIVING_LIMITS_CHANGE_ACTION = 'giving_limits.change';

export type GivingLimitsInForce = GivingLimits & {
  /** The stored row in force; null when the coded defaults apply. */
  rowId: string | null;
};

export interface GivingLimitRow extends GivingLimits {
  id: string;
  effectiveFrom: Date;
  setBy: string | null;
  approvedBy: string | null;
  reason: string;
  createdAt: Date;
}

/** The limits a gift settling at `now` is held to: the stored row in force, or the defaults. */
export async function givingLimitsInForce(
  db: Database | Tx,
  now: Date = new Date(),
): Promise<GivingLimitsInForce> {
  const [row] = await db
    .select({
      id: givingLimitSettings.id,
      dailyLimitMinor: givingLimitSettings.dailyLimitMinor,
      firstWithdrawalCapMinor: givingLimitSettings.firstWithdrawalCapMinor,
      allowanceMinor: givingLimitSettings.allowanceMinor,
      delayHours: givingLimitSettings.delayHours,
    })
    .from(givingLimitSettings)
    .where(lte(givingLimitSettings.effectiveFrom, now))
    .orderBy(
      desc(givingLimitSettings.effectiveFrom),
      desc(givingLimitSettings.createdAt),
    )
    .limit(1);
  // The table's own checks keep a stored row inside the bounds.
  if (!row) return { ...GIVING_LIMIT_DEFAULTS, rowId: null };
  return {
    dailyLimitMinor: row.dailyLimitMinor,
    firstWithdrawalCapMinor: row.firstWithdrawalCapMinor,
    allowanceMinor: row.allowanceMinor,
    delayHours: row.delayHours,
    rowId: row.id,
  };
}

/** Every stored set, newest first, for staff. */
export function givingLimitHistory(
  db: Database | Tx,
  limit = 50,
): Promise<GivingLimitRow[]> {
  return db
    .select({
      id: givingLimitSettings.id,
      dailyLimitMinor: givingLimitSettings.dailyLimitMinor,
      firstWithdrawalCapMinor: givingLimitSettings.firstWithdrawalCapMinor,
      allowanceMinor: givingLimitSettings.allowanceMinor,
      delayHours: givingLimitSettings.delayHours,
      effectiveFrom: givingLimitSettings.effectiveFrom,
      setBy: givingLimitSettings.staffUserId,
      approvedBy: givingLimitSettings.approvedBy,
      reason: givingLimitSettings.reason,
      createdAt: givingLimitSettings.createdAt,
    })
    .from(givingLimitSettings)
    .orderBy(
      desc(givingLimitSettings.effectiveFrom),
      desc(givingLimitSettings.createdAt),
    )
    .limit(limit);
}

const AMOUNT = /^(0|[1-9][0-9]{0,11})$/;

/** Parses a serious action's payload: the four limits, amounts as digit strings, each within its bounds. */
export function checkedGivingLimits(payload: {
  dailyLimitMinor: unknown;
  firstWithdrawalCapMinor: unknown;
  allowanceMinor: unknown;
  delayHours: unknown;
}): GivingLimits {
  const amount = (value: unknown): bigint => {
    if (typeof value !== 'string' || !AMOUNT.test(value))
      throw new OperationError('INVALID_INPUT');
    return BigInt(value);
  };
  const limits: GivingLimits = {
    dailyLimitMinor: amount(payload.dailyLimitMinor),
    firstWithdrawalCapMinor: amount(payload.firstWithdrawalCapMinor),
    allowanceMinor: amount(payload.allowanceMinor),
    delayHours: payload.delayHours as number,
  };
  if (
    typeof limits.delayHours !== 'number' ||
    givingLimitsProblem(limits) !== null
  )
    throw new OperationError('INVALID_INPUT');
  return limits;
}

/** The limits as the strings a serious action's payload and its pin carry. */
export const givingLimitsPayload = (l: GivingLimits) => ({
  dailyLimitMinor: String(l.dailyLimitMinor),
  firstWithdrawalCapMinor: String(l.firstWithdrawalCapMinor),
  allowanceMinor: String(l.allowanceMinor),
  delayHours: l.delayHours,
});

const same = (a: GivingLimits, b: GivingLimits) =>
  JSON.stringify(givingLimitsPayload(a)) ===
  JSON.stringify(givingLimitsPayload(b));

/** "Daily limit ₦2,000,000, first withdrawal ₦500,000, no-wait allowance ₦200,000, wait 24 hours". */
export const givingLimitsWords = (l: GivingLimits): string =>
  `daily limit ${nairaText(l.dailyLimitMinor)}, first withdrawal ${nairaText(l.firstWithdrawalCapMinor)}, no-wait allowance ${nairaText(l.allowanceMinor)}, wait ${l.delayHours} hours`;

/**
 * Stores new limits from now, for gifts that settle after it. Runs inside the serious action, so
 * `approvedBy` is the second person (null when a lone admin acted alone, with the alert). Refuses
 * limits outside their bounds or the set already in force, before anything is written.
 */
export async function setGivingLimits(
  tx: Tx,
  input: GivingLimits & {
    staffUserId: string;
    approvedBy: string | null;
    reason: string;
    now: Date;
  },
): Promise<{ id: string }> {
  if (givingLimitsProblem(input) !== null)
    throw new OperationError('INVALID_INPUT');
  const previous = await givingLimitsInForce(tx, input.now);
  if (same(previous, input)) throw new OperationError('INVALID_INPUT');
  const id = newId();
  await tx.insert(givingLimitSettings).values({
    id,
    dailyLimitMinor: input.dailyLimitMinor,
    firstWithdrawalCapMinor: input.firstWithdrawalCapMinor,
    allowanceMinor: input.allowanceMinor,
    delayHours: input.delayHours,
    effectiveFrom: input.now,
    staffUserId: input.staffUserId,
    approvedBy: input.approvedBy,
    reason: input.reason,
    createdAt: input.now,
  });
  await recordAudit(tx, {
    staffUserId: input.staffUserId,
    action: 'giving_limits.changed',
    permission: 'giving.fees',
    subjectType: 'giving_limit_settings',
    subjectId: id,
    reason: withAuditChange(input.reason, {
      from: givingLimitsPayload(previous),
      to: givingLimitsPayload(input),
      approvedBy: input.approvedBy,
    }),
    now: input.now,
  });
  return { id };
}

/** A change to the limits still waiting for a second person, so the screen says so. */
export async function waitingGivingLimitsRequest(
  db: Database | Tx,
): Promise<string | null> {
  const [row] = await db
    .select({ id: approvalRequests.id })
    .from(approvalRequests)
    .where(
      and(
        eq(approvalRequests.action, GIVING_LIMITS_CHANGE_ACTION),
        eq(approvalRequests.status, 'pending'),
      ),
    )
    .orderBy(desc(approvalRequests.createdAt))
    .limit(1);
  return row?.id ?? null;
}
