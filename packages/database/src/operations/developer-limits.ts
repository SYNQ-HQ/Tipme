import {
  DEVELOPER_LIMIT_BOUNDS,
  DEVELOPER_LIMIT_DEFAULTS,
  DEVELOPER_LIMIT_LABELS,
  DEVELOPER_LIMIT_NAMES,
  DEVELOPER_LIMIT_ORDER,
  DEVELOPER_LIMITS_CHANGE,
  DEVELOPER_PLAN_LABELS,
  DEVELOPER_PLANS,
  type DeveloperLimitName,
  type DeveloperPlan,
  type OpsDeveloperLimitChange,
  type OpsDeveloperLimitRow,
  type OpsDeveloperLimits,
  type OpsDeveloperLimitWaiting,
} from '@tipme/contracts';
import { and, desc, eq, inArray } from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import {
  approvalRequests,
  auditEvents,
  developerLimits as developerLimitsTable,
  users,
} from '../schema.js';
import { developerLimits } from './api-keys.js';
import { recordAudit } from './audit.js';
import { maskEmail } from './email-address.js';
import { OperationError } from './errors.js';
import { withAuditChange } from './staff.js';

/*
 * Public API step 10 (decision 5, board O3): each plan's API limits as an admin setting. A stored
 * row wins over the coded default (DEVELOPER_LIMIT_DEFAULTS); `value: null` deletes the row, so the
 * default applies again. A change is the serious action `developer_limits.change` (a second person
 * with `developers.manage` approves; a lone holder acts alone with the framework's alert), audited
 * with from, to and approver. The public app reads limits through its 60-second cache, so a change
 * reaches new calls within a minute.
 */

export const DEVELOPER_LIMITS_AUDIT = 'developer_limits.changed';

export interface DeveloperLimitPayload {
  plan: DeveloperPlan;
  name: DeveloperLimitName;
  value: number | null;
  confirmLargeChange?: boolean;
}

/** The serious action's payload, checked again at act time (a stored request is only JSON). */
export function checkedLimitPayload(payload: {
  plan: unknown;
  name: unknown;
  value: unknown;
}): { plan: DeveloperPlan; name: DeveloperLimitName; value: number | null } {
  const { plan, name, value } = payload;
  if (
    !(DEVELOPER_PLANS as readonly unknown[]).includes(plan) ||
    !(DEVELOPER_LIMIT_NAMES as readonly unknown[]).includes(name) ||
    !(
      value === null ||
      (Number.isInteger(value) &&
        (value as number) >= DEVELOPER_LIMIT_BOUNDS.min &&
        (value as number) <= DEVELOPER_LIMIT_BOUNDS.max)
    )
  )
    throw new OperationError('INVALID_INPUT');
  return {
    plan: plan as DeveloperPlan,
    name: name as DeveloperLimitName,
    value: value as number | null,
  };
}

/** The value in force for one limit of one plan, and whether a stored row set it. */
export async function limitInForce(
  db: Database | Tx,
  plan: DeveloperPlan,
  name: DeveloperLimitName,
): Promise<{ value: number; stored: boolean }> {
  const [row] = await db
    .select({ value: developerLimitsTable.value })
    .from(developerLimitsTable)
    .where(
      and(
        eq(developerLimitsTable.plan, plan),
        eq(developerLimitsTable.name, name),
      ),
    );
  return row
    ? { value: row.value, stored: true }
    : { value: DEVELOPER_LIMIT_DEFAULTS[plan][name], stored: false };
}

/** A cut to less than half the value in force needs `confirmLargeChange` (decision 5). */
export function requireLimitConfirm(
  from: number,
  to: number,
  confirmed: unknown,
): void {
  if (to * 2 < from && confirmed !== true)
    throw new OperationError('DEVELOPER_LIMITS_CONFIRM_REQUIRED');
}

/** "Change Free calls a minute (live) from 60 to 120", as the approval and the audit read. */
export async function describeLimitChange(
  db: Database | Tx,
  payload: DeveloperLimitPayload,
): Promise<string> {
  const { plan, name, value } = checkedLimitPayload(payload);
  const from = await limitInForce(db, plan, name);
  const to = value ?? DEVELOPER_LIMIT_DEFAULTS[plan][name];
  requireLimitConfirm(from.value, to, payload.confirmLargeChange);
  const label = DEVELOPER_LIMIT_LABELS[name];
  const what = `${DEVELOPER_PLAN_LABELS[plan]} ${label.charAt(0).toLowerCase()}${label.slice(1)}`;
  return value === null
    ? `Change ${what} from ${from.value.toLocaleString('en')} back to the default, ${to.toLocaleString('en')}`
    : `Change ${what} from ${from.value.toLocaleString('en')} to ${to.toLocaleString('en')}`;
}

/**
 * Stores (or, for null, deletes) one limit. Runs inside the serious action: `approvedBy` is the
 * second person, or null when a lone holder acted alone. Refuses a value already in force and an
 * unconfirmed cut below half.
 */
export async function setDeveloperLimit(
  tx: Tx,
  input: {
    plan: DeveloperPlan;
    name: DeveloperLimitName;
    value: number | null;
    staffUserId: string;
    approvedBy: string | null;
    reason: string;
    now: Date;
    confirmedLargeChange?: boolean;
  },
): Promise<{ plan: DeveloperPlan; name: DeveloperLimitName; value: number }> {
  const { plan, name, value } = checkedLimitPayload(input);
  const from = await limitInForce(tx, plan, name);
  const to = value ?? DEVELOPER_LIMIT_DEFAULTS[plan][name];
  if (value === null ? !from.stored : from.stored && from.value === value)
    throw new OperationError('INVALID_INPUT');
  requireLimitConfirm(from.value, to, input.confirmedLargeChange);
  const where = and(
    eq(developerLimitsTable.plan, plan),
    eq(developerLimitsTable.name, name),
  );
  if (value === null) await tx.delete(developerLimitsTable).where(where);
  else
    await tx
      .insert(developerLimitsTable)
      .values({
        plan,
        name,
        value,
        reason: input.reason,
        changedAt: input.now,
        changedBy: input.staffUserId,
      })
      .onConflictDoUpdate({
        target: [developerLimitsTable.plan, developerLimitsTable.name],
        set: {
          value,
          reason: input.reason,
          changedAt: input.now,
          changedBy: input.staffUserId,
        },
      });
  await recordAudit(tx, {
    staffUserId: input.staffUserId,
    action: DEVELOPER_LIMITS_AUDIT,
    permission: 'developers.manage',
    subjectType: 'developer_limits',
    subjectId: `${plan}:${name}`,
    reason: withAuditChange(input.reason, {
      from: from.value,
      to,
      approvedBy: input.approvedBy,
    }),
    now: input.now,
  });
  return { plan, name, value: to };
}

const CHANGE = ' [change: ';

/** The reason and the change recorded by withAuditChange; null when the text isn't one. */
function splitChange(
  text: string | null,
): { reason: string; change: Record<string, unknown> } | null {
  if (!text) return null;
  const at = text.lastIndexOf(CHANGE);
  if (at < 0 || !text.endsWith(']')) return null;
  try {
    return {
      reason: text.slice(0, at),
      change: JSON.parse(text.slice(at + CHANGE.length, -1)),
    };
  } catch {
    return null;
  }
}

/** Past changes, newest first (at most 50), from the audit log. */
export async function developerLimitHistory(
  db: Database | Tx,
  limit = 50,
): Promise<OpsDeveloperLimitChange[]> {
  const rows = await db
    .select({
      at: auditEvents.createdAt,
      subjectId: auditEvents.subjectId,
      reason: auditEvents.reason,
      email: users.email,
      staffUserId: auditEvents.staffUserId,
    })
    .from(auditEvents)
    .leftJoin(users, eq(users.id, auditEvents.staffUserId))
    .where(eq(auditEvents.action, DEVELOPER_LIMITS_AUDIT))
    .orderBy(desc(auditEvents.seq))
    .limit(limit);
  const approvers = new Set<string>();
  const parsed = rows.map((row) => {
    const split = splitChange(row.reason);
    const approvedBy = split?.change.approvedBy;
    if (typeof approvedBy === 'string') approvers.add(approvedBy);
    return { row, split };
  });
  const emails = new Map<string, string>();
  if (approvers.size)
    for (const one of await db
      .select({ id: users.id, email: users.email })
      .from(users)
      .where(inArray(users.id, [...approvers])))
      if (one.email) emails.set(one.id, maskEmail(one.email));
  const out: OpsDeveloperLimitChange[] = [];
  for (const { row, split } of parsed) {
    const [plan, name] = (row.subjectId ?? '').split(':');
    if (
      !split ||
      !(DEVELOPER_PLANS as readonly string[]).includes(plan ?? '') ||
      !(DEVELOPER_LIMIT_NAMES as readonly string[]).includes(name ?? '')
    )
      continue;
    const approvedBy = split.change.approvedBy;
    out.push({
      at: row.at.toISOString(),
      plan: plan as DeveloperPlan,
      name: name as DeveloperLimitName,
      from: Number(split.change.from),
      to: Number(split.change.to),
      changedBy: row.email ? maskEmail(row.email) : null,
      approvedBy:
        typeof approvedBy === 'string'
          ? (emails.get(approvedBy) ?? null)
          : null,
      reason: split.reason,
    });
  }
  return out;
}

/** Limit changes still waiting for a second person, newest first. */
export async function waitingDeveloperLimitChanges(
  db: Database | Tx,
  /** Who is reading: their own requests come back `mine` (Cancel request, not approve). */
  actorId: string | null = null,
): Promise<OpsDeveloperLimitWaiting[]> {
  const rows = await db
    .select({
      id: approvalRequests.id,
      requestedBy: approvalRequests.requestedBy,
      payload: approvalRequests.payload,
      pinned: approvalRequests.pinned,
      reason: approvalRequests.reason,
      createdAt: approvalRequests.createdAt,
      email: users.email,
    })
    .from(approvalRequests)
    .leftJoin(users, eq(users.id, approvalRequests.requestedBy))
    .where(
      and(
        eq(approvalRequests.action, DEVELOPER_LIMITS_CHANGE),
        eq(approvalRequests.status, 'pending'),
      ),
    )
    .orderBy(desc(approvalRequests.createdAt));
  const out: OpsDeveloperLimitWaiting[] = [];
  for (const row of rows) {
    let payload;
    try {
      payload = checkedLimitPayload(row.payload as DeveloperLimitPayload);
    } catch {
      continue;
    }
    const pinned = row.pinned as { value?: unknown } | null;
    out.push({
      requestId: row.id,
      plan: payload.plan,
      name: payload.name,
      from:
        typeof pinned?.value === 'number'
          ? pinned.value
          : (await limitInForce(db, payload.plan, payload.name)).value,
      to: payload.value ?? DEVELOPER_LIMIT_DEFAULTS[payload.plan][payload.name],
      reason: row.reason,
      requestedBy: row.email ? maskEmail(row.email) : '',
      requestedAt: row.createdAt.toISOString(),
      mine: actorId !== null && row.requestedBy === actorId,
    });
  }
  return out;
}

/** Board O3: every plan's limits in the board's order, past changes and waiting requests. */
export async function opsDeveloperLimits(
  db: Database | Tx,
  actorId: string | null = null,
): Promise<OpsDeveloperLimits> {
  const plans = {} as Record<DeveloperPlan, OpsDeveloperLimitRow[]>;
  const stored = new Set(
    (
      await db
        .select({
          plan: developerLimitsTable.plan,
          name: developerLimitsTable.name,
        })
        .from(developerLimitsTable)
    ).map((row) => `${row.plan}:${row.name}`),
  );
  for (const plan of DEVELOPER_PLANS) {
    const inForce = await developerLimits(db, plan);
    plans[plan] = DEVELOPER_LIMIT_ORDER.map((name) => ({
      name,
      value: inForce[name],
      default: DEVELOPER_LIMIT_DEFAULTS[plan][name],
      // A stored row, even one equal to the default (board O3's dot and "default n").
      changed: stored.has(`${plan}:${name}`),
    }));
  }
  return {
    plans,
    history: await developerLimitHistory(db),
    waiting: await waitingDeveloperLimitChanges(db, actorId),
    bounds: { ...DEVELOPER_LIMIT_BOUNDS },
  };
}
