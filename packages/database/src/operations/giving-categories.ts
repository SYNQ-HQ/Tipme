import type {
  GivingCategoryInput,
  GivingCategoryRow,
  GivingCategoryUpdate,
} from '@tipme/contracts';
import {
  branchesInForce,
  GIVING_FREE_CATEGORY_LIMIT,
  GIVING_ICONS,
  givingPathSlugProblem,
  type GivingAction,
} from '@tipme/domain';
import { sql } from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import { givingAdminOf, givingSeatOf } from './giving-access.js';
import { recordGivingAudit } from './giving-audit.js';
import { guarded, OperationError, sqlStateOf } from './errors.js';
import { newId } from './ids.js';

// TipMe Giving, Task 6 (spec §6.3, §6.4, §7.1): an organisation's giving categories. The owner and
// HQ admins manage organisation-wide ones; a branch admin manages the branch-only ones at their own
// branch. Free keeps up to 6 active categories (not hidden, not archived, not archived by a lapse);
// Pro has no limit. A category and a branch share one slug namespace (`giving_slugs`), and an
// archived category keeps its slug. Slugs lock once the organisation is verified (G-R9) and a deleted
// category's slug is freed only before that (G-R31): printed codes never break.
//
// Locks are taken organisation first, then the category rows, as Task 4 does. The limit check and
// the insert (or un-hide) share one transaction holding FOR UPDATE on the organisation row, and the
// seat is re-checked under that lock, so a seat removed while the write waited can't still act.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NAME_MAX = 40;

type LockedOrganisation = {
  plan: 'free' | 'pro';
  branchesOn: boolean;
  /** Not pending: TipMe has verified it (or paused it afterwards), so printed codes may exist. */
  verified: boolean;
  suspended: boolean;
};

type CategoryRecord = {
  id: string;
  branch_id: string | null;
  slug: string;
  hidden: boolean;
  archived_at: Date | string | null;
  lapse_archived_at: Date | string | null;
  position: number;
};

type Row = {
  id: string;
  branch_id: string | null;
  slug: string;
  name: string;
  icon: string;
  position: number;
  hidden: boolean;
  archived_at: Date | string | null;
  lapse_archived_at: Date | string | null;
};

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
    suspended: row.status === 'suspended',
  };
}

const needOf = (
  branchId: string | null,
): {
  action: GivingAction;
  branchId?: string;
} =>
  branchId === null
    ? { action: 'manage_org_categories' }
    : { action: 'manage_branch_categories', branchId };

function toRow(row: Row): GivingCategoryRow {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    icon: row.icon as GivingCategoryRow['icon'],
    position: row.position,
    hidden: row.hidden,
    archived: row.archived_at !== null || row.lapse_archived_at !== null,
    ...(row.branch_id ? { branchId: row.branch_id } : {}),
  };
}

async function readRow(tx: Tx, categoryId: string): Promise<GivingCategoryRow> {
  const result = await tx.execute<Row>(sql`
    SELECT id, branch_id, slug, name, icon, position, hidden, archived_at, lapse_archived_at
      FROM giving_categories WHERE id = ${categoryId}`);
  return toRow(result.rows[0] as Row);
}

/**
 * Categories showing to givers or about to: not hidden, not archived by an admin, not archived by a
 * Pro lapse. This is what the Free limit counts (spec §6.3). Call it under the organisation's lock.
 */
export async function activeCategoryCount(
  tx: Tx,
  organisationId: string,
): Promise<number> {
  const result = await tx.execute<{ n: number }>(sql`
    SELECT count(*)::int AS n FROM giving_categories
     WHERE organisation_id = ${organisationId}
       AND NOT hidden AND archived_at IS NULL AND lapse_archived_at IS NULL`);
  return result.rows[0]?.n ?? 0;
}

async function assertRoomForOne(
  tx: Tx,
  organisationId: string,
  organisation: LockedOrganisation,
): Promise<void> {
  if (
    organisation.plan === 'free' &&
    (await activeCategoryCount(tx, organisationId)) >=
      GIVING_FREE_CATEGORY_LIMIT
  )
    throw new OperationError('GIVING_CATEGORY_LIMIT');
}

/** The contract checks these too; the database's checks would answer a 500. */
function assertWords(name: string | undefined, icon: string | undefined) {
  if (name !== undefined) {
    const length = Array.from(name).length;
    if (length < 1 || length > NAME_MAX)
      throw new OperationError('INVALID_INPUT');
  }
  if (icon !== undefined && !(GIVING_ICONS as readonly string[]).includes(icon))
    throw new OperationError('INVALID_INPUT');
}
function assertSlug(slug: string) {
  if (givingPathSlugProblem(slug) !== null)
    throw new OperationError('INVALID_INPUT');
}

/**
 * Any open, unsuspended seat reads; a branch admin sees the organisation's categories and their own
 * branch's, never another branch's. With `branchId`, that branch's categories join the
 * organisation-wide ones (a branch admin may ask only for their own). Hidden and archived ones are
 * listed, flagged, in their order.
 */
export function listGivingCategories(
  db: Database,
  userId: string,
  organisationId: string,
  q: { branchId?: string },
): Promise<GivingCategoryRow[]> {
  return guarded(async () => {
    const seat = await givingSeatOf(db, userId, organisationId);
    let branchId: string | null = null;
    if (q.branchId !== undefined) {
      await givingAdminOf(db, userId, organisationId, {
        action: 'view_branch',
        branchId: q.branchId,
      });
      branchId = q.branchId;
    } else if (seat.role === 'branch_admin') {
      branchId = seat.branchId;
    }
    const scoped = q.branchId !== undefined || seat.role === 'branch_admin';
    const result = await db.execute<Row>(sql`
      SELECT id, branch_id, slug, name, icon, position, hidden, archived_at, lapse_archived_at
        FROM giving_categories
       WHERE organisation_id = ${organisationId}
         ${
           scoped
             ? sql`AND (branch_id IS NULL OR branch_id = ${branchId}::uuid)`
             : sql``
         }
       ORDER BY position, id`);
    return result.rows.map(toRow);
  });
}

/**
 * Adds a category at the end. A `branchId` makes it branch-only: it needs `manage_branch_categories`
 * for that branch, and branches in force (Pro with branches on; G-R8) and the branch open. Free's
 * limit counts active categories (GIVING_CATEGORY_LIMIT). The slug joins the organisation's one
 * namespace with branches (GIVING_SLUG_TAKEN). Writes `category.add`.
 */
export function addGivingCategory(
  db: Database,
  userId: string,
  organisationId: string,
  input: GivingCategoryInput,
  now: Date = new Date(),
): Promise<GivingCategoryRow> {
  return guarded(() =>
    db.transaction(async (tx) => {
      const need = needOf(input.branchId ?? null);
      await givingAdminOf(tx, userId, organisationId, need);
      const organisation = await lockOrganisation(tx, organisationId);
      await givingAdminOf(tx, userId, organisationId, need);
      if (organisation.suspended)
        throw new OperationError('GIVING_ORGANISATION_SUSPENDED');
      assertWords(input.name, input.icon);
      assertSlug(input.slug);
      if (input.branchId !== undefined) {
        if (!branchesInForce(organisation))
          throw new OperationError('GIVING_PRO_REQUIRED');
        await assertBranchOpen(tx, organisationId, input.branchId);
      }
      await assertRoomForOne(tx, organisationId, organisation);

      const id = newId();
      const claimed = await tx.execute(sql`
        INSERT INTO giving_slugs (organisation_id, slug, category_id)
        VALUES (${organisationId}, ${input.slug}, ${id})
        ON CONFLICT DO NOTHING`);
      if ((claimed.rowCount ?? 0) === 0)
        throw new OperationError('GIVING_SLUG_TAKEN');
      await tx.execute(sql`
        INSERT INTO giving_categories
          (id, organisation_id, branch_id, slug, name, icon, position, created_at)
        VALUES (${id}, ${organisationId}, ${input.branchId ?? null}::uuid, ${input.slug},
                ${input.name}, ${input.icon},
                (SELECT coalesce(max(position), -1) + 1 FROM giving_categories
                  WHERE organisation_id = ${organisationId}),
                ${now})`);
      await recordGivingAudit(tx, {
        organisationId,
        actorUserId: userId,
        action: 'category.add',
        subjectId: id,
        now,
      });
      return readRow(tx, id);
    }),
  );
}

/** The branch is open (else GIVING_BRANCH_UNAVAILABLE, answered 400 on `branchId`). */
async function assertBranchOpen(
  tx: Tx,
  organisationId: string,
  branchId: string,
): Promise<void> {
  const result = await tx.execute<{ closed: boolean }>(sql`
    SELECT closed_at IS NOT NULL AS closed FROM giving_branches
     WHERE id = ${branchId} AND organisation_id = ${organisationId}`);
  if (!result.rows[0] || result.rows[0].closed)
    throw new OperationError('GIVING_BRANCH_UNAVAILABLE');
}

/**
 * The seat, the organisation lock and one category, locked, for a change to that category. An
 * unknown id, or one in another organisation, is GIVING_CATEGORY_NOT_FOUND; the seat must be
 * allowed to manage that very category (organisation-wide or its branch).
 */
async function lockCategory(
  tx: Tx,
  userId: string,
  organisationId: string,
  categoryId: string,
): Promise<{ organisation: LockedOrganisation; category: CategoryRecord }> {
  await givingSeatOf(tx, userId, organisationId);
  const organisation = await lockOrganisation(tx, organisationId);
  await givingSeatOf(tx, userId, organisationId);
  if (!UUID.test(categoryId))
    throw new OperationError('GIVING_CATEGORY_NOT_FOUND');
  const result = await tx.execute<CategoryRecord>(sql`
    SELECT id, branch_id, slug, hidden, archived_at, lapse_archived_at, position
      FROM giving_categories
     WHERE id = ${categoryId} AND organisation_id = ${organisationId}
       FOR UPDATE`);
  const category = result.rows[0];
  if (!category) throw new OperationError('GIVING_CATEGORY_NOT_FOUND');
  await givingAdminOf(tx, userId, organisationId, needOf(category.branch_id));
  if (organisation.suspended)
    throw new OperationError('GIVING_ORGANISATION_SUSPENDED');
  return { organisation, category };
}

/**
 * Changes a name, icon, slug or hiding. The slug moves only before verification (GIVING_SLUG_LOCKED,
 * G-R9; the old one is freed then); sending the current slug again is no change. Un-hiding takes a
 * place under Free's limit, and a branch-only category needs branches in force again. Writes
 * `category.change`.
 */
export function updateGivingCategory(
  db: Database,
  userId: string,
  organisationId: string,
  categoryId: string,
  patch: GivingCategoryUpdate,
  now: Date = new Date(),
): Promise<GivingCategoryRow> {
  return guarded(() =>
    db.transaction(async (tx) => {
      const { organisation, category } = await lockCategory(
        tx,
        userId,
        organisationId,
        categoryId,
      );
      assertWords(patch.name, patch.icon);
      if (patch.slug !== undefined) assertSlug(patch.slug);
      const slugChanges =
        patch.slug !== undefined && patch.slug !== category.slug;
      if (slugChanges) {
        if (organisation.verified)
          throw new OperationError('GIVING_SLUG_LOCKED');
        const taken = await tx.execute(sql`
          SELECT 1 FROM giving_slugs
           WHERE organisation_id = ${organisationId} AND slug = ${patch.slug}`);
        if (taken.rows.length > 0)
          throw new OperationError('GIVING_SLUG_TAKEN');
      }
      const unhides =
        patch.hidden === false &&
        category.hidden &&
        category.archived_at === null &&
        category.lapse_archived_at === null;
      if (unhides) {
        if (category.branch_id !== null) {
          if (!branchesInForce(organisation))
            throw new OperationError('GIVING_PRO_REQUIRED');
          await assertBranchOpen(tx, organisationId, category.branch_id);
        }
        await assertRoomForOne(tx, organisationId, organisation);
      }
      if (slugChanges) {
        try {
          await tx.execute(sql`
            UPDATE giving_slugs SET slug = ${patch.slug}
             WHERE organisation_id = ${organisationId} AND category_id = ${categoryId}`);
        } catch (error) {
          // Another writer took the slug between the check and the move.
          if (sqlStateOf(error) === '23505')
            throw new OperationError('GIVING_SLUG_TAKEN');
          throw error;
        }
      }
      await tx.execute(sql`
        UPDATE giving_categories
           SET name = coalesce(${patch.name ?? null}, name),
               icon = coalesce(${patch.icon ?? null}, icon),
               slug = coalesce(${patch.slug ?? null}, slug),
               hidden = coalesce(${patch.hidden ?? null}::boolean, hidden)
         WHERE id = ${categoryId}`);
      await recordGivingAudit(tx, {
        organisationId,
        actorUserId: userId,
        action: 'category.change',
        subjectId: categoryId,
        now,
      });
      return readRow(tx, categoryId);
    }),
  );
}

/**
 * Puts the named categories in the order given, each taking one of the places the group holds now,
 * so a shorter list swaps only those. All or nothing: an id that isn't this organisation's moves
 * nothing (GIVING_CATEGORY_NOT_FOUND), and the seat must manage every one named. Writes one
 * `category.change`.
 */
export function reorderGivingCategories(
  db: Database,
  userId: string,
  organisationId: string,
  ids: string[],
  now: Date = new Date(),
): Promise<void> {
  return guarded(() =>
    db.transaction(async (tx) => {
      await givingSeatOf(tx, userId, organisationId);
      const organisation = await lockOrganisation(tx, organisationId);
      await givingSeatOf(tx, userId, organisationId);
      if (ids.length === 0 || new Set(ids).size !== ids.length)
        throw new OperationError('INVALID_INPUT');
      if (ids.some((id) => !UUID.test(id)))
        throw new OperationError('GIVING_CATEGORY_NOT_FOUND');
      const found = await tx.execute<{
        id: string;
        branch_id: string | null;
        position: number;
      }>(sql`
        SELECT id, branch_id, position FROM giving_categories
         WHERE organisation_id = ${organisationId}
           AND id IN (${sql.join(
             ids.map((id) => sql`${id}::uuid`),
             sql`, `,
           )})
         ORDER BY position, id
           FOR UPDATE`);
      if (found.rows.length !== ids.length)
        throw new OperationError('GIVING_CATEGORY_NOT_FOUND');
      const scopes = new Set(found.rows.map((row) => row.branch_id));
      for (const branchId of scopes)
        await givingAdminOf(tx, userId, organisationId, needOf(branchId));
      if (organisation.suspended)
        throw new OperationError('GIVING_ORGANISATION_SUSPENDED');
      const places = found.rows.map((row) => row.position);
      for (const [index, id] of ids.entries())
        await tx.execute(sql`
          UPDATE giving_categories SET position = ${places[index]} WHERE id = ${id}`);
      await recordGivingAudit(tx, {
        organisationId,
        actorUserId: userId,
        action: 'category.change',
        now,
      });
    }),
  );
}

/**
 * Archives a category: givers no longer see it, its gifts and slug stay, and archiving twice is
 * quiet. (Un-archiving isn't offered; a lapse's archive is its own flag.) Writes `category.archive`.
 */
export function archiveGivingCategory(
  db: Database,
  userId: string,
  organisationId: string,
  categoryId: string,
  now: Date = new Date(),
): Promise<void> {
  return guarded(() =>
    db.transaction(async (tx) => {
      const { category } = await lockCategory(
        tx,
        userId,
        organisationId,
        categoryId,
      );
      if (category.archived_at !== null) return;
      await tx.execute(sql`
        UPDATE giving_categories SET archived_at = ${now} WHERE id = ${categoryId}`);
      await recordGivingAudit(tx, {
        organisationId,
        actorUserId: userId,
        action: 'category.archive',
        subjectId: categoryId,
        now,
      });
    }),
  );
}

/**
 * Deletes a category that has no gifts (GIVING_CATEGORY_HAS_GIFTS otherwise: archive it instead).
 * Before the organisation is verified its slug is freed; after, the slug stays taken in
 * `giving_slugs`, because printed codes never break (G-R31, §6.4/§7.1). Writes `category.delete`.
 */
export function deleteGivingCategory(
  db: Database,
  userId: string,
  organisationId: string,
  categoryId: string,
  now: Date = new Date(),
): Promise<void> {
  return guarded(() =>
    db.transaction(async (tx) => {
      const { organisation } = await lockCategory(
        tx,
        userId,
        organisationId,
        categoryId,
      );
      const gifts = await tx.execute(sql`
        SELECT 1 FROM giving_gifts
         WHERE category_id = ${categoryId} AND organisation_id = ${organisationId}
         LIMIT 1`);
      if (gifts.rows.length > 0)
        throw new OperationError('GIVING_CATEGORY_HAS_GIFTS');
      if (!organisation.verified)
        await tx.execute(sql`
          DELETE FROM giving_slugs
           WHERE organisation_id = ${organisationId} AND category_id = ${categoryId}`);
      await tx.execute(
        sql`DELETE FROM giving_categories WHERE id = ${categoryId}`,
      );
      await recordGivingAudit(tx, {
        organisationId,
        actorUserId: userId,
        action: 'category.delete',
        subjectId: categoryId,
        now,
      });
    }),
  );
}
