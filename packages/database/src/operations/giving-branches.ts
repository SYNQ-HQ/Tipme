import type {
  GivingBranchInput,
  GivingBranchRow,
  GivingBranchUpdate,
  GivingOrganisationDetail,
} from '@tipme/contracts';
import { branchesInForce, givingPathSlugProblem } from '@tipme/domain';
import { sql } from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import { givingAdminOf, givingSeatOf } from './giving-access.js';
import { recordGivingAudit } from './giving-audit.js';
import { organisationDetail } from './giving-organisations.js';
import { guarded, OperationError, sqlStateOf } from './errors.js';
import { newId } from './ids.js';

// TipMe Giving, Task 7 (spec §6.4, §7.1): an organisation's branches, a Pro feature. The owner and
// HQ admins manage them (`manage_branches_admins`). Branches are off by default; only Pro turns
// them on. A branch and a category share one slug namespace (`giving_slugs`). Slugs lock once the
// organisation is verified (G-R9) and a closed branch keeps its slug row for good, so printed codes
// never break and a later resolver can show a "closed" page (G-R33).
//
// Branch writes stay allowed while TipMe has paused the organisation, as the profile does (G-R32:
// the suspended copy speaks only of admins and categories). Locks are taken organisation first,
// then the branch row, and the seat is re-checked under the organisation's lock.

/** The one read-time Pro gate (G-R8): the pure function lives in the domain package. */
export { branchesInForce };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TEXT_MAX = 60;

type LockedOrganisation = {
  plan: 'free' | 'pro';
  branchesOn: boolean;
  /** Not pending: TipMe has verified it (or paused it afterwards), so printed codes may exist. */
  verified: boolean;
};

type BranchRecord = {
  id: string;
  slug: string;
  name: string;
  city: string;
  closed_at: Date | string | null;
};

const MANAGE = { action: 'manage_branches_admins' } as const;

async function lockOrganisation(
  tx: Tx,
  organisationId: string,
): Promise<LockedOrganisation> {
  const result = await tx.execute<{
    plan: string;
    branches_on: boolean;
    status: string;
  }>(sql`
    SELECT plan, branches_on, status FROM giving_organisations
     WHERE id = ${organisationId} FOR UPDATE`);
  const row = result.rows[0];
  if (!row) throw new OperationError('NOT_A_GIVING_ADMIN');
  return {
    plan: row.plan as 'free' | 'pro',
    branchesOn: row.branches_on,
    verified: row.status !== 'pending',
  };
}

/** The seat may manage branches, checked once to answer early and again under the lock. */
async function lockAsManager(
  tx: Tx,
  userId: string,
  organisationId: string,
): Promise<LockedOrganisation> {
  await givingAdminOf(tx, userId, organisationId, MANAGE);
  const organisation = await lockOrganisation(tx, organisationId);
  await givingAdminOf(tx, userId, organisationId, MANAGE);
  return organisation;
}

function toRow(row: BranchRecord): GivingBranchRow {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    city: row.city,
    closed: row.closed_at !== null,
  };
}

/** The contract checks these too; the database's checks would answer a 500. */
function assertWords(value: string | undefined) {
  if (value === undefined) return;
  const length = Array.from(value).length;
  if (length < 1 || length > TEXT_MAX)
    throw new OperationError('INVALID_INPUT');
}
function assertSlug(slug: string) {
  if (givingPathSlugProblem(slug) !== null)
    throw new OperationError('INVALID_INPUT');
}

const BRANCH_COLUMNS = sql`id, slug, name, city, closed_at`;

/** One branch of this organisation, locked; unknown or foreign ids are GIVING_BRANCH_NOT_FOUND. */
async function lockBranch(
  tx: Tx,
  organisationId: string,
  branchId: string,
): Promise<BranchRecord> {
  if (!UUID.test(branchId)) throw new OperationError('GIVING_BRANCH_NOT_FOUND');
  const result = await tx.execute<BranchRecord>(sql`
    SELECT ${BRANCH_COLUMNS} FROM giving_branches
     WHERE id = ${branchId} AND organisation_id = ${organisationId} FOR UPDATE`);
  const branch = result.rows[0];
  if (!branch) throw new OperationError('GIVING_BRANCH_NOT_FOUND');
  return branch;
}

/**
 * Turns branches on or off. On needs Pro (GIVING_PRO_REQUIRED); off is always allowed and keeps
 * every branch, branch admin and slug (§7.1). Asking for the state it is in changes and records
 * nothing. Writes `branches.on` or `branches.off`.
 */
export function setBranchesOn(
  db: Database,
  userId: string,
  organisationId: string,
  on: boolean,
  now: Date = new Date(),
): Promise<GivingOrganisationDetail> {
  return guarded(async () => {
    await db.transaction(async (tx) => {
      const organisation = await lockAsManager(tx, userId, organisationId);
      if (organisation.branchesOn === on) return;
      if (on && organisation.plan !== 'pro')
        throw new OperationError('GIVING_PRO_REQUIRED');
      await tx.execute(sql`
        UPDATE giving_organisations SET branches_on = ${on}
         WHERE id = ${organisationId}`);
      await recordGivingAudit(tx, {
        organisationId,
        actorUserId: userId,
        action: on ? 'branches.on' : 'branches.off',
        now,
      });
    });
    return organisationDetail(db, userId, organisationId);
  });
}

/**
 * Adds a branch. It needs Pro (GIVING_PRO_REQUIRED; the branch may be prepared while branches are
 * off, nothing reads it until they are in force). The slug joins the organisation's one namespace
 * with categories (GIVING_SLUG_TAKEN). Writes `branch.add`.
 */
export function addGivingBranch(
  db: Database,
  userId: string,
  organisationId: string,
  input: GivingBranchInput,
  now: Date = new Date(),
): Promise<GivingBranchRow> {
  return guarded(() =>
    db.transaction(async (tx) => {
      const organisation = await lockAsManager(tx, userId, organisationId);
      if (organisation.plan !== 'pro')
        throw new OperationError('GIVING_PRO_REQUIRED');
      assertWords(input.name);
      assertWords(input.city);
      assertSlug(input.slug);
      const id = newId();
      // The slug row points at the branch, so the branch goes first. Its own unique key answers a
      // branch that has the slug; the namespace row answers a category that has it.
      try {
        await tx.execute(sql`
          INSERT INTO giving_branches (id, organisation_id, slug, name, city, created_at)
          VALUES (${id}, ${organisationId}, ${input.slug}, ${input.name}, ${input.city}, ${now})`);
      } catch (error) {
        if (sqlStateOf(error) === '23505')
          throw new OperationError('GIVING_SLUG_TAKEN');
        throw error;
      }
      const claimed = await tx.execute(sql`
        INSERT INTO giving_slugs (organisation_id, slug, branch_id)
        VALUES (${organisationId}, ${input.slug}, ${id})
        ON CONFLICT DO NOTHING`);
      if ((claimed.rowCount ?? 0) === 0)
        throw new OperationError('GIVING_SLUG_TAKEN');
      await recordGivingAudit(tx, {
        organisationId,
        actorUserId: userId,
        action: 'branch.add',
        subjectId: id,
        now,
      });
      return {
        id,
        slug: input.slug,
        name: input.name,
        city: input.city,
        closed: false,
      };
    }),
  );
}

/**
 * Changes a branch's name, city or slug. The slug moves only before verification (GIVING_SLUG_LOCKED,
 * G-R9; the old one is freed then); sending the current slug again is no change. A closed branch
 * isn't edited (GIVING_BRANCH_UNAVAILABLE). Writes `branch.change`.
 */
export function updateGivingBranch(
  db: Database,
  userId: string,
  organisationId: string,
  branchId: string,
  patch: GivingBranchUpdate,
  now: Date = new Date(),
): Promise<GivingBranchRow> {
  return guarded(() =>
    db.transaction(async (tx) => {
      const organisation = await lockAsManager(tx, userId, organisationId);
      const branch = await lockBranch(tx, organisationId, branchId);
      if (branch.closed_at !== null)
        throw new OperationError('GIVING_BRANCH_UNAVAILABLE');
      assertWords(patch.name);
      assertWords(patch.city);
      if (patch.slug !== undefined) assertSlug(patch.slug);
      const slugChanges =
        patch.slug !== undefined && patch.slug !== branch.slug;
      if (slugChanges) {
        if (organisation.verified)
          throw new OperationError('GIVING_SLUG_LOCKED');
        const taken = await tx.execute(sql`
          SELECT 1 FROM giving_slugs
           WHERE organisation_id = ${organisationId} AND slug = ${patch.slug}`);
        if (taken.rows.length > 0)
          throw new OperationError('GIVING_SLUG_TAKEN');
        try {
          await tx.execute(sql`
            UPDATE giving_slugs SET slug = ${patch.slug}
             WHERE organisation_id = ${organisationId} AND branch_id = ${branchId}`);
        } catch (error) {
          // Another writer took the slug between the check and the move.
          if (sqlStateOf(error) === '23505')
            throw new OperationError('GIVING_SLUG_TAKEN');
          throw error;
        }
      }
      const updated = await tx.execute<BranchRecord>(sql`
        UPDATE giving_branches
           SET name = coalesce(${patch.name ?? null}, name),
               city = coalesce(${patch.city ?? null}, city),
               slug = coalesce(${patch.slug ?? null}, slug)
         WHERE id = ${branchId}
        RETURNING ${BRANCH_COLUMNS}`);
      await recordGivingAudit(tx, {
        organisationId,
        actorUserId: userId,
        action: 'branch.change',
        subjectId: branchId,
        now,
      });
      return toRow(updated.rows[0] as BranchRecord);
    }),
  );
}

/**
 * Closes a branch: its link and code still resolve (to a "closed" page, G-R33), so its slug row is
 * kept whether or not the organisation is verified, and the slug stays taken. Its gifts, admins and
 * categories are untouched. Closing twice is quiet. Writes `branch.close`.
 */
export function closeGivingBranch(
  db: Database,
  userId: string,
  organisationId: string,
  branchId: string,
  now: Date = new Date(),
): Promise<void> {
  return guarded(() =>
    db.transaction(async (tx) => {
      await lockAsManager(tx, userId, organisationId);
      const branch = await lockBranch(tx, organisationId, branchId);
      if (branch.closed_at !== null) return;
      await tx.execute(sql`
        UPDATE giving_branches SET closed_at = ${now} WHERE id = ${branchId}`);
      await recordGivingAudit(tx, {
        organisationId,
        actorUserId: userId,
        action: 'branch.close',
        subjectId: branchId,
        now,
      });
    }),
  );
}

/**
 * Any open, unsuspended seat reads; a branch admin sees only their own branch, every other role the
 * organisation's branches, closed ones flagged, oldest first. Listed whether or not branches are in
 * force: HQ still sees the records after a lapse (§7.1 keeps them).
 */
export function listGivingBranches(
  db: Database,
  userId: string,
  organisationId: string,
): Promise<GivingBranchRow[]> {
  return guarded(async () => {
    const seat = await givingSeatOf(db, userId, organisationId);
    const result = await db.execute<BranchRecord>(sql`
      SELECT ${BRANCH_COLUMNS} FROM giving_branches
       WHERE organisation_id = ${organisationId}
         ${
           seat.role === 'branch_admin'
             ? sql`AND id = ${seat.branchId}::uuid`
             : sql``
         }
       ORDER BY created_at, id`);
    return result.rows.map(toRow);
  });
}
