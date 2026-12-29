import type { AppFeePayer, AppFeeSetting } from '@tipme/domain';
import { and, desc, eq, lte, sql } from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import {
  appFeeCapSettings,
  appFeeSandboxTests,
  approvalRequests,
  oauthApps,
} from '../schema.js';
import { recordAudit } from './audit.js';
import { OperationError } from './errors.js';
import { featureOn } from './feature-switches.js';
import { newId } from './ids.js';
import { withAuditChange } from './staff.js';

/*
 * App fees (public API step 9, plan Task 4 and 9): the app fee cap and who pays processing on the app
 * fee, append-only as the card costs (card-cost-settings.ts). NO coded default and NO seed row: both
 * are open money items until the owner's margin check. With no row in force `appFeeCapInForce` is
 * null, no checkout carries an app fee, and `developer_app_fees` refuses to turn on.
 *
 * Also an app's custom TipMe rate (F9), set on the app row.
 */

export const APP_FEE_CAP_CHANGE_ACTION = 'app_fee_cap.change';
export const DEVELOPER_APP_RATE_CHANGE_ACTION = 'developer_app_rate.change';
export const APP_FEE_SANDBOX_CONFIRM_ACTION = 'app_fee_sandbox.confirm';

/** The longest note on a sandbox test record (the table's check). */
const SANDBOX_NOTE_MAX = 500;

export interface AppFeeSandboxRow {
  id: string;
  note: string;
  confirmedBy: string;
  approvedBy: string | null;
  createdAt: Date;
}

/**
 * Approved default 9: the latest record that the app fees sandbox test passed, or null. The switch
 * can't turn on without one; staff record it (two people), never the build.
 */
export async function appFeeSandboxPassed(
  db: Database | Tx,
): Promise<AppFeeSandboxRow | null> {
  const [row] = await db
    .select({
      id: appFeeSandboxTests.id,
      note: appFeeSandboxTests.note,
      confirmedBy: appFeeSandboxTests.confirmedBy,
      approvedBy: appFeeSandboxTests.approvedBy,
      createdAt: appFeeSandboxTests.createdAt,
    })
    .from(appFeeSandboxTests)
    .orderBy(desc(appFeeSandboxTests.createdAt), desc(appFeeSandboxTests.id))
    .limit(1);
  return row ?? null;
}

/** The sandbox record's payload: a note of what was checked, 1–500 characters. */
export function checkedAppFeeSandboxPayload(payload: { note: unknown }): {
  note: string;
} {
  const note = typeof payload.note === 'string' ? payload.note.trim() : '';
  if (note.length < 1 || note.length > SANDBOX_NOTE_MAX)
    throw new OperationError('INVALID_INPUT');
  return { note };
}

/** Stores the record, audited, inside its serious action. */
export async function recordAppFeeSandboxPassed(
  tx: Tx,
  input: {
    note: string;
    actorId: string;
    approvedBy: string | null;
    reason: string;
    now: Date;
  },
): Promise<void> {
  const { note } = checkedAppFeeSandboxPayload(input);
  const id = newId();
  await tx.insert(appFeeSandboxTests).values({
    id,
    note,
    confirmedBy: input.actorId,
    approvedBy: input.approvedBy,
    reason: input.reason,
    createdAt: input.now,
  });
  await recordAudit(tx, {
    staffUserId: input.actorId,
    action: 'app_fee_sandbox.passed',
    permission: 'fees.manage',
    subjectType: 'app_fee_sandbox_tests',
    subjectId: id,
    reason: withAuditChange(input.reason, {
      to: { note },
      approvedBy: input.approvedBy,
    }),
    now: input.now,
  });
}

export interface AppFeeCapRow {
  id: string;
  capBps: number;
  processingPayer: AppFeePayer;
  effectiveFrom: Date;
  setBy: string | null;
  approvedBy: string | null;
  reason: string;
  createdAt: Date;
}

const rowOf = (row: typeof appFeeCapSettings.$inferSelect): AppFeeCapRow => ({
  ...row,
  processingPayer: row.processingPayer === 'tipme' ? 'tipme' : 'app',
});

/** The cap in force at `at`: the latest row with `effective_from` ≤ `at`; null when none is stored. */
export async function appFeeCapInForce(
  db: Database | Tx,
  at: Date,
): Promise<{
  capBps: number;
  processingPayer: AppFeePayer;
  row: AppFeeCapRow;
} | null> {
  const [row] = await db
    .select()
    .from(appFeeCapSettings)
    .where(lte(appFeeCapSettings.effectiveFrom, at))
    .orderBy(
      desc(appFeeCapSettings.effectiveFrom),
      desc(appFeeCapSettings.createdAt),
    )
    .limit(1);
  if (!row) return null;
  const stored = rowOf(row);
  return {
    capBps: stored.capBps,
    processingPayer: stored.processingPayer,
    row: stored,
  };
}

/** App fees can be charged now: the money switch on and a cap stored (plan decision 8). */
export async function appFeesOpen(
  db: Database,
  at: Date = new Date(),
): Promise<boolean> {
  if (!(await featureOn(db, 'developer_app_fees'))) return false;
  return (await appFeeCapInForce(db, at)) !== null;
}

/** Every stored cap, newest first, for staff (F8). */
export async function appFeeCapHistory(
  db: Database | Tx,
  limit: number,
): Promise<AppFeeCapRow[]> {
  const rows = await db
    .select()
    .from(appFeeCapSettings)
    .orderBy(
      desc(appFeeCapSettings.effectiveFrom),
      desc(appFeeCapSettings.createdAt),
    )
    .limit(limit);
  return rows.map(rowOf);
}

/** A waiting request for one of the two actions, so the screen says so. */
export async function waitingAppFeeRequest(
  db: Database | Tx,
  action:
    typeof APP_FEE_CAP_CHANGE_ACTION | typeof DEVELOPER_APP_RATE_CHANGE_ACTION,
  appId?: string,
): Promise<string | null> {
  const [row] = await db
    .select({ id: approvalRequests.id })
    .from(approvalRequests)
    .where(
      and(
        eq(approvalRequests.action, action),
        eq(approvalRequests.status, 'pending'),
        appId === undefined
          ? undefined
          : sql`${approvalRequests.payload}->>'appId' = ${appId}`,
      ),
    )
    .orderBy(desc(approvalRequests.createdAt))
    .limit(1);
  return row?.id ?? null;
}

/** The cap request's payload, checked as the table would: whole bps 1–10,000 and a known payer. */
export function checkedAppFeeCapPayload(payload: {
  capBps: unknown;
  processingPayer: unknown;
}): { capBps: number; processingPayer: AppFeePayer } {
  const { capBps, processingPayer } = payload;
  if (
    typeof capBps !== 'number' ||
    !Number.isInteger(capBps) ||
    capBps < 1 ||
    capBps > 10_000 ||
    (processingPayer !== 'app' && processingPayer !== 'tipme')
  )
    throw new OperationError('INVALID_INPUT');
  return { capBps, processingPayer };
}

/** "12.34%": basis points as staff read them. */
export function capWords(bps: number): string {
  const whole = Math.trunc(bps / 100);
  const rest = bps % 100;
  return rest === 0
    ? `${whole}%`
    : `${whole}.${String(rest).padStart(2, '0').replace(/0$/, '')}%`;
}

const payerWords = (payer: AppFeePayer) =>
  payer === 'app' ? 'the app (from its fee)' : 'TipMe';

/** The approval's summary: from what to what. */
export async function describeAppFeeCapChange(
  tx: Tx,
  payload: { capBps: unknown; processingPayer: unknown },
): Promise<string> {
  const to = checkedAppFeeCapPayload(payload);
  const from = await appFeeCapInForce(tx, new Date());
  const was = from
    ? `${capWords(from.capBps)}, processing paid by ${payerWords(from.processingPayer)}`
    : 'not set';
  return `Set the app fee cap from ${was} to ${capWords(to.capBps)}, processing paid by ${payerWords(to.processingPayer)}, for new checkouts only`;
}

/**
 * Stores a new cap, in force from the database clock (as `setCardCosts`). Runs inside the serious
 * action; refuses the cap already in force.
 */
export async function setAppFeeCap(
  tx: Tx,
  input: {
    capBps: number;
    processingPayer: AppFeePayer;
    actorId: string;
    approvedBy: string | null;
    reason: string;
  },
): Promise<{ effectiveFrom: Date }> {
  const to = checkedAppFeeCapPayload(input);
  const found = await tx.execute<{ now: Date | string }>(
    sql`SELECT now() AS now`,
  );
  const previous = await appFeeCapInForce(tx, new Date(found.rows[0]!.now));
  if (
    previous &&
    previous.capBps === to.capBps &&
    previous.processingPayer === to.processingPayer
  )
    throw new OperationError('INVALID_INPUT');
  const id = newId();
  const [stored] = await tx
    .insert(appFeeCapSettings)
    .values({
      id,
      capBps: to.capBps,
      processingPayer: to.processingPayer,
      effectiveFrom: sql`date_trunc('milliseconds', clock_timestamp())`,
      setBy: input.actorId,
      approvedBy: input.approvedBy,
      reason: input.reason,
    })
    .returning({ effectiveFrom: appFeeCapSettings.effectiveFrom });
  const effectiveFrom = stored!.effectiveFrom;
  await recordAudit(tx, {
    staffUserId: input.actorId,
    action: 'app_fee_cap.changed',
    permission: 'fees.manage',
    subjectType: 'app_fee_cap_settings',
    subjectId: id,
    reason: withAuditChange(input.reason, {
      from: previous
        ? {
            capBps: String(previous.capBps),
            processingPayer: previous.processingPayer,
          }
        : null,
      to: { capBps: String(to.capBps), processingPayer: to.processingPayer },
      approvedBy: input.approvedBy,
    }),
    now: effectiveFrom,
  });
  return { effectiveFrom };
}

/** The app rate request's payload: the app, 200–1,000 bps or null (back to plan), the agreement. */
export function checkedAppRatePayload(payload: {
  appId: unknown;
  bps: unknown;
  agreement: unknown;
}): { appId: string; bps: number | null; agreement: string | null } {
  const { appId, bps, agreement } = payload;
  if (typeof appId !== 'string' || appId.length === 0)
    throw new OperationError('INVALID_INPUT');
  if (bps === null) return { appId, bps: null, agreement: null };
  if (
    typeof bps !== 'number' ||
    !Number.isInteger(bps) ||
    bps < 200 ||
    bps > 1000 ||
    typeof agreement !== 'string' ||
    agreement.trim().length === 0 ||
    agreement.length > 200
  )
    throw new OperationError('INVALID_INPUT');
  return { appId, bps, agreement: agreement.trim() };
}

/** An app's custom rate and agreement as they stand (null rate: each recipient's plan rate). */
export async function appRateOf(
  db: Database | Tx,
  appId: string,
): Promise<{
  name: string;
  customFeeBps: number | null;
  agreement: string | null;
  /** The user ids of whoever owns the app. */
  owners: string[];
} | null> {
  const [row] = await db
    .select({
      name: oauthApps.name,
      customFeeBps: oauthApps.customFeeBps,
      agreement: oauthApps.customFeeAgreement,
      ownerUserId: oauthApps.ownerUserId,
    })
    .from(oauthApps)
    .where(eq(oauthApps.id, appId));
  if (!row) return null;
  const { ownerUserId, ...rate } = row;
  return { ...rate, owners: [ownerUserId] };
}

export async function describeAppRateChange(
  tx: Tx,
  payload: { appId: unknown; bps: unknown; agreement: unknown },
): Promise<string> {
  const to = checkedAppRatePayload(payload);
  const app = await appRateOf(tx, to.appId);
  if (!app) throw new OperationError('OAUTH_APP_NOT_FOUND');
  const was =
    app.customFeeBps === null ? 'the plan rate' : capWords(app.customFeeBps);
  const now =
    to.bps === null
      ? 'each recipient’s plan rate'
      : `${capWords(to.bps)} (agreement: ${to.agreement})`;
  return `Set TipMe’s rate on ${app.name}’s tips from ${was} to ${now}, for new checkouts only`;
}

/** Sets (or clears) an app's custom rate, inside the serious action; audited with from and to. */
export async function setAppRate(
  tx: Tx,
  input: {
    appId: string;
    bps: number | null;
    agreement: string | null;
    actorId: string;
    approvedBy: string | null;
    reason: string;
    now: Date;
  },
): Promise<{ customFeeBps: number | null }> {
  const to = checkedAppRatePayload(input);
  const [app] = await tx
    .select({
      customFeeBps: oauthApps.customFeeBps,
      agreement: oauthApps.customFeeAgreement,
    })
    .from(oauthApps)
    .where(eq(oauthApps.id, to.appId))
    .for('update');
  if (!app) throw new OperationError('OAUTH_APP_NOT_FOUND');
  if (app.customFeeBps === to.bps && app.agreement === to.agreement)
    throw new OperationError('INVALID_INPUT');
  await tx
    .update(oauthApps)
    .set({ customFeeBps: to.bps, customFeeAgreement: to.agreement })
    .where(eq(oauthApps.id, to.appId));
  await recordAudit(tx, {
    staffUserId: input.actorId,
    action: 'developer_app_rate.changed',
    permission: 'fees.manage',
    subjectType: 'oauth_app',
    subjectId: to.appId,
    reason: withAuditChange(input.reason, {
      from: {
        bps: app.customFeeBps === null ? null : String(app.customFeeBps),
        agreement: app.agreement,
      },
      to: {
        bps: to.bps === null ? null : String(to.bps),
        agreement: to.agreement,
      },
      approvedBy: input.approvedBy,
    }),
    now: input.now,
  });
  return { customFeeBps: to.bps };
}

/** A fee setting from its three stored columns. */
export function feeSettingOf(row: {
  kind: string;
  bps: number | null;
  amountMinor: bigint | null;
}): AppFeeSetting {
  if (row.kind === 'percent' && row.bps !== null)
    return { kind: 'percent', bps: row.bps };
  if (row.kind === 'fixed' && row.amountMinor !== null)
    return { kind: 'fixed', amount: row.amountMinor.toString() };
  return { kind: 'none' };
}

/** A fee setting as its three columns. */
export function feeColumnsOf(fee: AppFeeSetting): {
  kind: 'none' | 'percent' | 'fixed';
  bps: number | null;
  amountMinor: bigint | null;
} {
  if (fee.kind === 'percent')
    return { kind: 'percent', bps: fee.bps, amountMinor: null };
  if (fee.kind === 'fixed')
    return { kind: 'fixed', bps: null, amountMinor: BigInt(fee.amount) };
  return { kind: 'none', bps: null, amountMinor: null };
}
