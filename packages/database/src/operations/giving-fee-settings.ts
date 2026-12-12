import { GIVING_FEE_DEFAULTS, givingFeeBpsProblem } from '@tipme/domain';
import { and, desc, eq, lte } from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import {
  approvalRequests,
  givingFeeRates,
  givingOrganisations,
} from '../schema.js';
import { recordAudit } from './audit.js';
import { OperationError } from './errors.js';
import { newId } from './ids.js';
import { percentOf } from './plan-fee-rates.js';
import { withAuditChange } from './staff.js';

/*
 * TipMe's fee on a Giving gift, as staff settings (Giving phase 2, P2-6 and P2-7), modelled on
 * plan-fee-rates.ts: append-only history, the latest row whose `effective_from` has passed is in
 * force, and with no row the coded defaults apply. A gift records the rate it started with, so a
 * change applies to new gifts only. An organisation can also have a fee of its own
 * (`giving_organisations.custom_fee_bps`), which overrides the plan rate on Free and Pro alike. Both
 * changes are serious actions (a second person approves), each audited under `giving.fees`.
 */

export const GIVING_FEES_CHANGE_ACTION = 'giving_fees.change';
export const GIVING_FEE_SET_ACTION = 'giving_fee.set';

export interface GivingFeeRatesInForce {
  freeBps: bigint;
  proBps: bigint;
  /** The stored row in force; null when the coded defaults apply. */
  rowId: string | null;
}

export interface GivingFeeRateRow {
  id: string;
  freeBps: number;
  proBps: number;
  effectiveFrom: Date;
  setBy: string | null;
  approvedBy: string | null;
  reason: string;
  createdAt: Date;
}

/** The rates a gift started at `now` is priced with: the stored row in force, or the defaults. */
export async function givingFeeRatesInForce(
  db: Database | Tx,
  now: Date = new Date(),
): Promise<GivingFeeRatesInForce> {
  const [row] = await db
    .select({
      id: givingFeeRates.id,
      freeBps: givingFeeRates.freeBps,
      proBps: givingFeeRates.proBps,
    })
    .from(givingFeeRates)
    .where(lte(givingFeeRates.effectiveFrom, now))
    .orderBy(desc(givingFeeRates.effectiveFrom), desc(givingFeeRates.createdAt))
    .limit(1);
  // The table's own checks keep a stored pair between 150 and 1000.
  if (!row) return { ...GIVING_FEE_DEFAULTS, rowId: null };
  return {
    freeBps: BigInt(row.freeBps),
    proBps: BigInt(row.proBps),
    rowId: row.id,
  };
}

/** Every stored pair, newest first, for staff. */
export function givingFeeRateHistory(
  db: Database | Tx,
  limit = 50,
): Promise<GivingFeeRateRow[]> {
  return db
    .select({
      id: givingFeeRates.id,
      freeBps: givingFeeRates.freeBps,
      proBps: givingFeeRates.proBps,
      effectiveFrom: givingFeeRates.effectiveFrom,
      setBy: givingFeeRates.staffUserId,
      approvedBy: givingFeeRates.approvedBy,
      reason: givingFeeRates.reason,
      createdAt: givingFeeRates.createdAt,
    })
    .from(givingFeeRates)
    .orderBy(desc(givingFeeRates.effectiveFrom), desc(givingFeeRates.createdAt))
    .limit(limit);
}

/** The organisation's own fee in basis points, or null when it pays the plan rate. */
export async function organisationCustomFee(
  db: Database | Tx,
  organisationId: string,
): Promise<bigint | null> {
  const [row] = await db
    .select({ customFeeBps: givingOrganisations.customFeeBps })
    .from(givingOrganisations)
    .where(eq(givingOrganisations.id, organisationId));
  if (!row) throw new OperationError('GIVING_ORGANISATION_NOT_FOUND');
  return row.customFeeBps === null ? null : BigInt(row.customFeeBps);
}

/** Parses a serious action's payload: whole basis points as digit strings, each in 150 to 1000. */
export function checkedGivingFeeBps(value: unknown): bigint {
  if (typeof value !== 'string' || !/^(0|[1-9][0-9]{0,4})$/.test(value))
    throw new OperationError('INVALID_INPUT');
  const bps = BigInt(value);
  if (givingFeeBpsProblem(bps) !== null)
    throw new OperationError('INVALID_INPUT');
  return bps;
}

/**
 * Stores new plan rates from now, for new gifts only. Runs inside the serious action, so
 * `approvedBy` is the second person (null when a lone admin acted alone, with the alert). Refuses a
 * rate outside 150 to 1000 or the pair already in force, before anything is written.
 */
export async function setGivingFeeRates(
  tx: Tx,
  input: {
    freeBps: bigint;
    proBps: bigint;
    staffUserId: string;
    approvedBy: string | null;
    reason: string;
    now: Date;
  },
): Promise<{ id: string }> {
  if (
    givingFeeBpsProblem(input.freeBps) !== null ||
    givingFeeBpsProblem(input.proBps) !== null
  )
    throw new OperationError('INVALID_INPUT');
  const previous = await givingFeeRatesInForce(tx, input.now);
  if (previous.freeBps === input.freeBps && previous.proBps === input.proBps)
    throw new OperationError('INVALID_INPUT');
  const id = newId();
  await tx.insert(givingFeeRates).values({
    id,
    freeBps: Number(input.freeBps),
    proBps: Number(input.proBps),
    effectiveFrom: input.now,
    staffUserId: input.staffUserId,
    approvedBy: input.approvedBy,
    reason: input.reason,
    createdAt: input.now,
  });
  await recordAudit(tx, {
    staffUserId: input.staffUserId,
    action: 'giving_fees.changed',
    permission: 'giving.fees',
    subjectType: 'giving_fee_rates',
    subjectId: id,
    reason: withAuditChange(input.reason, {
      from: {
        freeBps: String(previous.freeBps),
        proBps: String(previous.proBps),
      },
      to: { freeBps: String(input.freeBps), proBps: String(input.proBps) },
      approvedBy: input.approvedBy,
    }),
    now: input.now,
  });
  return { id };
}

/**
 * Sets, or with null clears, one organisation's own fee. In force for gifts that start after it;
 * a gift already started keeps its snapshot. Refuses a fee outside 150 to 1000, a missing
 * organisation, or no change, before anything is written.
 */
export async function setOrganisationFee(
  tx: Tx,
  input: {
    organisationId: string;
    customBps: bigint | null;
    staffUserId: string;
    approvedBy: string | null;
    reason: string;
    now: Date;
  },
): Promise<{ customBps: bigint | null }> {
  if (input.customBps !== null && givingFeeBpsProblem(input.customBps) !== null)
    throw new OperationError('INVALID_INPUT');
  const [row] = await tx
    .select({ customFeeBps: givingOrganisations.customFeeBps })
    .from(givingOrganisations)
    .where(eq(givingOrganisations.id, input.organisationId))
    .for('update');
  if (!row) throw new OperationError('GIVING_ORGANISATION_NOT_FOUND');
  const previous = row.customFeeBps === null ? null : BigInt(row.customFeeBps);
  if (previous === input.customBps) throw new OperationError('INVALID_INPUT');
  await tx
    .update(givingOrganisations)
    .set({
      customFeeBps: input.customBps === null ? null : Number(input.customBps),
    })
    .where(eq(givingOrganisations.id, input.organisationId));
  await recordAudit(tx, {
    staffUserId: input.staffUserId,
    action: 'giving_fee.set',
    permission: 'giving.fees',
    subjectType: 'giving_organisation',
    subjectId: input.organisationId,
    reason: withAuditChange(input.reason, {
      from: previous === null ? null : String(previous),
      to: input.customBps === null ? null : String(input.customBps),
      approvedBy: input.approvedBy,
    }),
    now: input.now,
  });
  return { customBps: input.customBps };
}

/** "Free 3% and Pro 2.5%", the words an approver reads. */
export const givingRatesWords = (rates: {
  freeBps: bigint;
  proBps: bigint;
}): string =>
  `Free ${percentOf(rates.freeBps)} and Pro ${percentOf(rates.proBps)}`;

/** A change to the plan rates still waiting for a second person, so the screen says so. */
export async function waitingGivingFeesRequest(
  db: Database | Tx,
): Promise<string | null> {
  const [row] = await db
    .select({ id: approvalRequests.id })
    .from(approvalRequests)
    .where(
      and(
        eq(approvalRequests.action, GIVING_FEES_CHANGE_ACTION),
        eq(approvalRequests.status, 'pending'),
      ),
    )
    .orderBy(desc(approvalRequests.createdAt))
    .limit(1);
  return row?.id ?? null;
}
