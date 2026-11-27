import { givingMay, type GivingAction, type GivingRole } from '@tipme/domain';
import { and, eq, isNull } from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import {
  givingAdmins,
  givingBranches,
  givingOrganisations,
} from '../schema.js';
import { OperationError } from './errors.js';

// TipMe Giving (Task 3): who may act on an organisation. Every refusal is NOT_A_GIVING_ADMIN,
// answered as 404 GIVING_ORGANISATION_NOT_FOUND, so another organisation's id reads like an unknown
// one. A seat counts only while open and not suspended by a Pro lapse (ruling G-R12, spec §7.1).

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface GivingSeat {
  adminId: string;
  role: GivingRole;
  branchId: string | null;
  plan: 'free' | 'pro';
}

/**
 * The signed-in user's seat on an organisation, whatever it may do: reading the organisation's
 * profile needs nothing more, since every role sees at least its own branch (spec §3).
 */
export async function givingSeatOf(
  db: Database | Tx,
  userId: string,
  organisationId: string,
): Promise<GivingSeat> {
  if (!UUID.test(organisationId))
    throw new OperationError('NOT_A_GIVING_ADMIN');
  const [row] = await db
    .select({
      adminId: givingAdmins.id,
      role: givingAdmins.role,
      branchId: givingAdmins.branchId,
      plan: givingOrganisations.plan,
    })
    .from(givingAdmins)
    .innerJoin(
      givingOrganisations,
      eq(givingOrganisations.id, givingAdmins.organisationId),
    )
    .where(
      and(
        eq(givingAdmins.organisationId, organisationId),
        eq(givingAdmins.userId, userId),
        isNull(givingAdmins.removedAt),
        isNull(givingAdmins.lapseSuspendedAt),
      ),
    );
  if (!row) throw new OperationError('NOT_A_GIVING_ADMIN');
  return {
    adminId: row.adminId,
    role: row.role as GivingRole,
    branchId: row.branchId,
    plan: row.plan as 'free' | 'pro',
  };
}

/**
 * The seat, if it may take `need.action` (spec §3's table, `givingMay`). With `need.branchId`, the
 * branch must belong to the organisation whoever asks, and a branch admin passes a branch-scoped
 * action only for their own branch; without it, a branch admin passes none.
 */
export async function givingAdminOf(
  db: Database | Tx,
  userId: string,
  organisationId: string,
  need: { action: GivingAction; branchId?: string },
): Promise<GivingSeat> {
  const seat = await givingSeatOf(db, userId, organisationId);
  if (need.branchId !== undefined) {
    if (!UUID.test(need.branchId))
      throw new OperationError('NOT_A_GIVING_ADMIN');
    const [branch] = await db
      .select({ id: givingBranches.id })
      .from(givingBranches)
      .where(
        and(
          eq(givingBranches.id, need.branchId),
          eq(givingBranches.organisationId, organisationId),
        ),
      );
    if (!branch) throw new OperationError('NOT_A_GIVING_ADMIN');
  }
  const ownBranch =
    need.branchId !== undefined && seat.branchId === need.branchId;
  if (!givingMay(seat.role, need.action, { ownBranch }))
    throw new OperationError('NOT_A_GIVING_ADMIN');
  return seat;
}

/** The organisation's owner's account (one open owner row each), or null for a broken row. */
export async function givingOwnerUserId(
  db: Database | Tx,
  organisationId: string,
): Promise<string | null> {
  const [row] = await db
    .select({ userId: givingAdmins.userId })
    .from(givingAdmins)
    .where(
      and(
        eq(givingAdmins.organisationId, organisationId),
        eq(givingAdmins.role, 'owner'),
        isNull(givingAdmins.removedAt),
      ),
    );
  return row?.userId ?? null;
}
