import { LAGOS_TIME_ZONE, type GivingAction } from '@tipme/domain';
import { sql } from 'drizzle-orm';
import type { Database } from '../client.js';
import { givingAdminOf, givingSeatOf } from './giving-access.js';
import { OperationError } from './errors.js';

// TipMe Giving: how far a login reads an organisation's gifts, shared by the dashboard (Task 11)
// and the reports (Task 15). Not exported from the package: these build SQL for those two only.

const DAY_MS = 86_400_000;

export interface Scope {
  userId: string;
  /** Set when every answer is one branch's. */
  branchId: string | null;
  plan: 'free' | 'pro';
  branchesOn: boolean;
}

/**
 * Who may read, and how far. A branch admin is always held to their own branch; anyone asking for
 * one branch must be allowed it (`branch`); otherwise the whole organisation needs `whole` (`view_all`,
 * `export` or `reports`).
 */
export async function scopeOf(
  db: Database,
  userId: string,
  organisationId: string,
  branchId: string | undefined,
  whole: GivingAction,
  branch: GivingAction,
): Promise<Scope> {
  const seat = await givingSeatOf(db, userId, organisationId);
  let scoped: string | null = null;
  if (branchId !== undefined) {
    await givingAdminOf(db, userId, organisationId, {
      action: branch,
      branchId,
    });
    scoped = branchId;
  } else if (seat.role === 'branch_admin' && seat.branchId) {
    await givingAdminOf(db, userId, organisationId, {
      action: branch,
      branchId: seat.branchId,
    });
    scoped = seat.branchId;
  } else {
    await givingAdminOf(db, userId, organisationId, { action: whole });
  }
  const found = await db.execute<{ branches_on: boolean }>(sql`
    SELECT branches_on FROM giving_organisations WHERE id = ${organisationId}`);
  return {
    userId,
    branchId: scoped,
    plan: seat.plan,
    branchesOn: Boolean(found.rows[0]?.branches_on),
  };
}

/** The timestamp a Lagos day starts at. */
export const lagosStart = (day: string) =>
  sql`((${day})::date::timestamp AT TIME ZONE ${LAGOS_TIME_ZONE})`;
/** The timestamp after a Lagos day ends. */
export const lagosEnd = (day: string) =>
  sql`(((${day})::date + 1)::timestamp AT TIME ZONE ${LAGOS_TIME_ZONE})`;

/** `g` rows of the organisation, held to the scope's branch. */
export const ownGifts = (organisationId: string, scope: Scope) =>
  sql`g.organisation_id = ${organisationId}${
    scope.branchId ? sql` AND g.branch_id = ${scope.branchId}::uuid` : sql``
  }`;

export const dayValid = (day: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(day) && !Number.isNaN(Date.parse(day));

/** A period's length in Lagos days, both ends included; INVALID_INPUT when it runs backwards. */
export function periodDays(from: string, to: string): number {
  if (!dayValid(from) || !dayValid(to))
    throw new OperationError('INVALID_INPUT');
  const days = (Date.parse(to) - Date.parse(from)) / DAY_MS + 1;
  if (days < 1) throw new OperationError('INVALID_INPUT');
  return days;
}
