import { randomUUID } from 'node:crypto';
import { and, eq, sql, type SQL } from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import type { PhotoStore } from '../photo-store.js';
import { givingImages, givingOrganisations } from '../schema.js';
import { givingAdminOf, givingSeatOf } from './giving-access.js';
import { recordGivingAudit } from './giving-audit.js';
import { guarded, OperationError } from './errors.js';
import { removeObjects } from './page-images.js';

// TipMe Giving (Task 3): an organisation's logo and cover, as `business-logos.ts` keeps a
// business's logo. The API re-encodes every upload (a 512×512 logo, a cover the size of a page
// cover) to a WebP without metadata before it reaches this module; it is kept in Postgres or in R2.
// The object is written before its row and removed after it (avatars.ts says why).

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type GivingImageKind = 'logo' | 'cover';

export const givingImagePathOf = (
  organisationId: string,
  kind: GivingImageKind,
  version: number,
) => `/v1/giving-images/${organisationId}/${kind}/${version}.webp`;

/** Locks the organisation for the rest of the transaction, so two uploads take turns. */
async function lockOrganisation(tx: Tx, organisationId: string) {
  const [row] = await tx
    .select({ id: givingOrganisations.id })
    .from(givingOrganisations)
    .where(eq(givingOrganisations.id, organisationId))
    .for('update');
  if (!row) throw new OperationError('NOT_A_GIVING_ADMIN');
}

/**
 * Owners and HQ admins (it is the profile). A new version each time, so a new address; the old one
 * stops working at once. Audited as `profile.change`.
 */
export function setGivingImage(
  db: Database,
  userId: string,
  organisationId: string,
  kind: GivingImageKind,
  webp: Buffer,
  store?: PhotoStore,
  now: Date = new Date(),
): Promise<{ path: string }> {
  return guarded(async () => {
    // Asked before anything is uploaded: a stranger's bytes never reach the bucket.
    await givingAdminOf(db, userId, organisationId, { action: 'edit_profile' });
    const objectKey = store
      ? `giving/${organisationId}/${kind}/${randomUUID()}.webp`
      : null;
    if (store && objectKey) await store.put(objectKey, webp);
    let previous: string | null = null;
    let path = '';
    try {
      await db.transaction(async (tx) => {
        await lockOrganisation(tx, organisationId);
        // Again under the lock: an admin removed meanwhile can't still set it.
        await givingAdminOf(tx, userId, organisationId, {
          action: 'edit_profile',
        });
        const [old] = await tx
          .select({ objectKey: givingImages.objectKey })
          .from(givingImages)
          .where(
            and(
              eq(givingImages.organisationId, organisationId),
              eq(givingImages.kind, kind),
            ),
          )
          .for('update');
        previous = old?.objectKey ?? null;
        const versionColumn =
          kind === 'logo'
            ? givingOrganisations.logoVersion
            : givingOrganisations.coverVersion;
        const [next] = await tx
          .update(givingOrganisations)
          .set(
            kind === 'logo'
              ? { logoVersion: sql`${versionColumn} + 1` }
              : { coverVersion: sql`${versionColumn} + 1` },
          )
          .where(eq(givingOrganisations.id, organisationId))
          .returning({ version: versionColumn });
        const version = next!.version;
        const stored = objectKey
          ? { bytes: null, objectKey }
          : { bytes: webp, objectKey: null };
        await tx
          .insert(givingImages)
          .values({ organisationId, kind, version, ...stored })
          .onConflictDoUpdate({
            target: [givingImages.organisationId, givingImages.kind],
            set: { version, ...stored, createdAt: sql`now()` },
          });
        path = givingImagePathOf(organisationId, kind, version);
        await tx
          .update(givingOrganisations)
          .set(kind === 'logo' ? { logoPath: path } : { coverPath: path })
          .where(eq(givingOrganisations.id, organisationId));
        await recordGivingAudit(tx, {
          organisationId,
          actorUserId: userId,
          action: 'profile.change',
          now,
        });
      });
    } catch (error) {
      if (objectKey) await removeObjects(store, [objectKey]);
      throw error;
    }
    if (previous) await removeObjects(store, [previous]);
    return { path };
  });
}

async function imageBytes(
  db: Database,
  where: SQL | undefined,
  store?: PhotoStore,
): Promise<Buffer | null> {
  const [row] = await db
    .select({ bytes: givingImages.bytes, objectKey: givingImages.objectKey })
    .from(givingImages)
    .innerJoin(
      givingOrganisations,
      eq(givingOrganisations.id, givingImages.organisationId),
    )
    .where(where);
  if (!row) return null;
  if (row.bytes) return row.bytes;
  return row.objectKey && store ? store.get(row.objectKey) : null;
}

/**
 * The public image: only the current version, and only while the organisation is verified
 * (ruling G-R14), so an unverified registration never shows someone else's branding publicly.
 */
export function givingImageFor(
  db: Database,
  organisationId: string,
  kind: GivingImageKind,
  version: number,
  store?: PhotoStore,
): Promise<Buffer | null> {
  if (!UUID.test(organisationId) || !Number.isSafeInteger(version))
    return Promise.resolve(null);
  return guarded(() =>
    imageBytes(
      db,
      and(
        eq(givingImages.organisationId, organisationId),
        eq(givingImages.kind, kind),
        eq(givingImages.version, version),
        eq(givingOrganisations.status, 'verified'),
      ),
      store,
    ),
  );
}

/** Any admin of the organisation, whatever its status: the dashboard previews it (G-R14). */
export function managedGivingImage(
  db: Database,
  userId: string,
  organisationId: string,
  kind: GivingImageKind,
  store?: PhotoStore,
): Promise<Buffer | null> {
  return guarded(async () => {
    await givingSeatOf(db, userId, organisationId);
    return imageBytes(
      db,
      and(
        eq(givingImages.organisationId, organisationId),
        eq(givingImages.kind, kind),
      ),
      store,
    );
  });
}
