import { isAllowedProPrice, oldPriceProblem } from '@tipme/contracts';
import { and, desc, eq, lte } from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import { approvalRequests, PRO_PRICE_PLANS, proPrices } from '../schema.js';
import { recordAudit } from './audit.js';
import { OperationError } from './errors.js';
import { newId } from './ids.js';
import { withAuditChange } from './staff.js';

/** Paid Pro (ADR-0015): the price lives here, never in the web app or mail. */
export interface ProPriceRow {
  id: string;
  amountMinor: bigint;
  /** Shown struck through next to the price; null for none (owner, 13 Dec 2026). */
  oldAmountMinor: bigint | null;
  currency: 'NGN';
  effectiveFrom: Date;
  setBy: string | null;
  approvedBy: string | null;
  reason: string;
  /** Which Pro the price is for (Business Pro, plan Task A3; Giving Pro, Task 13). */
  plan: ProPricePlan;
  createdAt: Date;
}

/** A person's page Pro, Business Pro, or Giving Pro (an organisation's). */
export type ProPricePlan = (typeof PRO_PRICE_PLANS)[number];

const asRow = (row: typeof proPrices.$inferSelect): ProPriceRow => ({
  ...row,
  // The table only holds NGN (pro_prices_currency_ngn) and these plans (pro_prices_plan).
  currency: 'NGN',
  plan: row.plan as ProPricePlan,
});

/**
 * The latest price for `plan` whose `effective_from` has passed; null only if none was ever set.
 * Each plan's price moves separately. Giving Pro has no launch row: null until staff set it (O3).
 */
export async function currentProPrice(
  db: Database | Tx,
  now: Date = new Date(),
  plan: ProPricePlan = 'personal',
): Promise<ProPriceRow | null> {
  const [row] = await db
    .select()
    .from(proPrices)
    .where(and(lte(proPrices.effectiveFrom, now), eq(proPrices.plan, plan)))
    .orderBy(desc(proPrices.effectiveFrom), desc(proPrices.createdAt))
    .limit(1);
  return row ? asRow(row) : null;
}

/** Every price for one plan, newest first, for staff. */
export async function proPriceHistory(
  db: Database | Tx,
  limit = 50,
  plan: ProPricePlan = 'personal',
): Promise<ProPriceRow[]> {
  const rows = await db
    .select()
    .from(proPrices)
    .where(eq(proPrices.plan, plan))
    .orderBy(desc(proPrices.effectiveFrom), desc(proPrices.createdAt))
    .limit(limit);
  return rows.map(asRow);
}

/** "₦2,500": whole naira, for staff summaries. */
export const nairaOf = (amountMinor: bigint): string =>
  `₦${(amountMinor / 100n).toLocaleString('en-NG')}`;

/** Parses the serious action's payload: digits only, an allowed price. */
export function checkedProPrice(amountMinor: unknown): bigint {
  if (
    typeof amountMinor !== 'string' ||
    !/^[1-9][0-9]{0,11}$/.test(amountMinor)
  )
    throw new OperationError('INVALID_INPUT');
  const amount = BigInt(amountMinor);
  if (!isAllowedProPrice(amount)) throw new OperationError('INVALID_INPUT');
  return amount;
}

/**
 * Parses the serious action's old price: left out or null is none; otherwise digits, an allowed
 * price, above `amountMinor`.
 */
export function checkedOldPrice(
  oldAmountMinor: unknown,
  amountMinor: bigint,
): bigint | null {
  if (oldAmountMinor === undefined || oldAmountMinor === null) return null;
  if (
    typeof oldAmountMinor !== 'string' ||
    !/^[1-9][0-9]{0,11}$/.test(oldAmountMinor)
  )
    throw new OperationError('INVALID_INPUT');
  const old = BigInt(oldAmountMinor);
  if (oldPriceProblem(amountMinor, old) !== null)
    throw new OperationError('INVALID_INPUT');
  return old;
}

const PRICE_CHANGED: Record<ProPricePlan, string> = {
  personal: 'pro.price_changed',
  business: 'business_pro.price_changed',
  giving: 'giving_pro.price_changed',
};

/**
 * Sets a new price from now, for new months only (purchases keep their own). Runs inside the
 * serious action, so `approvedBy` is the second person, or null when they acted alone.
 */
export async function setProPrice(
  tx: Tx,
  input: {
    amountMinor: bigint;
    staffUserId: string;
    approvedBy: string | null;
    reason: string;
    now: Date;
    /** Business Pro's or Giving Pro's price; personal when left out. */
    plan?: ProPricePlan;
    /** The old price shown struck through (owner, 13 Dec 2026); none when left out. */
    oldAmountMinor?: bigint | null;
  },
): Promise<{ id: string; amountMinor: bigint; previousMinor: bigint | null }> {
  const plan = input.plan ?? 'personal';
  const oldAmountMinor = input.oldAmountMinor ?? null;
  if (!isAllowedProPrice(input.amountMinor))
    throw new OperationError('INVALID_INPUT');
  if (oldPriceProblem(input.amountMinor, oldAmountMinor) !== null)
    throw new OperationError('INVALID_INPUT');
  const previous = await currentProPrice(tx, input.now, plan);
  // Nothing new is refused: the same price with the same old price. The old price alone may change.
  if (
    previous?.amountMinor === input.amountMinor &&
    previous.oldAmountMinor === oldAmountMinor
  )
    throw new OperationError('INVALID_INPUT');
  const id = newId();
  await tx.insert(proPrices).values({
    id,
    amountMinor: input.amountMinor,
    oldAmountMinor,
    currency: 'NGN',
    effectiveFrom: input.now,
    setBy: input.staffUserId,
    approvedBy: input.approvedBy,
    reason: input.reason,
    plan,
    createdAt: input.now,
  });
  await recordAudit(tx, {
    staffUserId: input.staffUserId,
    action: PRICE_CHANGED[plan],
    permission: 'pro.price',
    subjectType: 'pro_price',
    subjectId: id,
    reason: withAuditChange(input.reason, {
      from: previous ? String(previous.amountMinor) : null,
      to: String(input.amountMinor),
      // The old price, audited like the price, only once either side has one.
      ...(previous?.oldAmountMinor != null || oldAmountMinor !== null
        ? {
            oldFrom:
              previous?.oldAmountMinor != null
                ? String(previous.oldAmountMinor)
                : null,
            oldTo: oldAmountMinor === null ? null : String(oldAmountMinor),
          }
        : {}),
      approvedBy: input.approvedBy,
    }),
    now: input.now,
  });
  return {
    id,
    amountMinor: input.amountMinor,
    previousMinor: previous?.amountMinor ?? null,
  };
}

/** A price change still waiting for a second person, so the screen says so. */
export async function waitingProPriceRequest(
  db: Database | Tx,
  action:
    | 'pro_price.change'
    | 'business_pro_price.change'
    | 'giving_pro_price.change' = 'pro_price.change',
): Promise<string | null> {
  const [row] = await db
    .select({ id: approvalRequests.id })
    .from(approvalRequests)
    .where(
      and(
        eq(approvalRequests.action, action),
        eq(approvalRequests.status, 'pending'),
      ),
    )
    .orderBy(desc(approvalRequests.createdAt))
    .limit(1);
  return row?.id ?? null;
}
