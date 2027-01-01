import { randomUUID } from 'node:crypto';
import type {
  BusinessColour,
  BusinessLook,
  BusinessLookInput,
  PublicLook,
  WeekHours,
} from '@tipme/contracts';
import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import type { PhotoStore } from '../photo-store.js';
import {
  businessCovers,
  businesses,
  businessLocations,
  businessLooks,
  businessPlaceLooks,
  businessPlacePhotos,
} from '../schema.js';
import { recordAudit } from './audit.js';
import { managerOf } from './business-access.js';
import { guarded, OperationError } from './errors.js';
import { removeObjects } from './page-images.js';

// Business Pro's customers' page (board batch 49, owner 1 Jan 2027; ADR-0029): a business's cover,
// colour and welcome, each place's photo and hours. Owners only. A change needs Business Pro; when it
// ends, customers get the plain page and everything here is kept.

/** Re-encoded by the API (image-upload.ts): the picture, and its small copy for the list of places. */
export interface BusinessPicture {
  webp: Buffer;
  small: Buffer;
}

/** What a change answers: the business's address, whose pages are to be read again, and the look. */
export interface LookSaved {
  slug: string;
  look: BusinessLook;
}

const coverPath = (businessId: string, version: number) =>
  `/v1/business-covers/${businessId}/${version}.webp`;
const photoPath = (locationId: string, version: number) =>
  `/v1/place-photos/${locationId}/${version}.webp`;

const ownerOf = (
  db: Database | Tx,
  userId: string,
  businessId: string,
  locationId?: string,
) =>
  managerOf(db, userId, businessId, {
    owner: true,
    ...(locationId === undefined ? {} : { locationId }),
  });

async function readLook(
  db: Database,
  businessId: string,
): Promise<BusinessLook> {
  const [[row], places] = await Promise.all([
    db
      .select({
        colour: businessLooks.colour,
        welcome: businessLooks.welcome,
        cover: businessCovers.version,
      })
      .from(businesses)
      .leftJoin(businessLooks, eq(businessLooks.businessId, businesses.id))
      .leftJoin(businessCovers, eq(businessCovers.businessId, businesses.id))
      .where(eq(businesses.id, businessId)),
    db
      .select({
        locationId: businessLocations.id,
        name: businessLocations.name,
        hours: businessPlaceLooks.hours,
        photo: businessPlacePhotos.version,
      })
      .from(businessLocations)
      .leftJoin(
        businessPlaceLooks,
        eq(businessPlaceLooks.locationId, businessLocations.id),
      )
      .leftJoin(
        businessPlacePhotos,
        eq(businessPlacePhotos.locationId, businessLocations.id),
      )
      .where(
        and(
          eq(businessLocations.businessId, businessId),
          isNull(businessLocations.closedAt),
        ),
      )
      .orderBy(asc(businessLocations.createdAt), asc(businessLocations.slug)),
  ]);
  return {
    colour: (row?.colour ?? null) as BusinessColour | null,
    welcome: row?.welcome ?? null,
    coverPath: row?.cover ? coverPath(businessId, row.cover) : null,
    places: places.map(({ photo, ...place }) => ({
      ...place,
      photoPath: photo ? photoPath(place.locationId, photo) : null,
    })),
  };
}

/** Everything an owner chose, whatever the plan. */
export function businessLook(
  db: Database,
  userId: string,
  businessId: string,
): Promise<BusinessLook> {
  return guarded(async () => {
    await ownerOf(db, userId, businessId);
    return readLook(db, businessId);
  });
}

/** One change, asked of an owner under the business's lock, and written in the audit log. */
async function change(
  db: Database,
  input: {
    userId: string;
    businessId: string;
    locationId?: string;
    /** Taking a picture away needs no Business Pro. */
    free?: true;
    action: string;
    now: Date;
  },
  /** False when there was nothing to change. */
  write: (tx: Tx) => Promise<boolean>,
): Promise<LookSaved> {
  const { userId, businessId } = input;
  const slug = await db.transaction(async (tx) => {
    await ownerOf(tx, userId, businessId, input.locationId);
    const [business] = await tx
      .select({ slug: businesses.slug, plan: businesses.plan })
      .from(businesses)
      .where(eq(businesses.id, businessId))
      .for('update');
    // Again under the lock: an owner removed meanwhile can't still change it.
    await ownerOf(tx, userId, businessId, input.locationId);
    if (!input.free && business!.plan !== 'pro')
      throw new OperationError('BUSINESS_PRO_REQUIRED');
    if (await write(tx))
      await recordAudit(tx, {
        staffUserId: userId,
        action: input.action,
        subjectType: 'business',
        subjectId: businessId,
        now: input.now,
      });
    return business!.slug;
  });
  return { slug, look: await readLook(db, businessId) };
}

export function setBusinessLook(
  db: Database,
  userId: string,
  businessId: string,
  { colour, welcome }: BusinessLookInput,
  now: Date = new Date(),
): Promise<LookSaved> {
  const values = { colour, welcome, updatedAt: now };
  return guarded(() =>
    change(
      db,
      { userId, businessId, action: 'business.look_set', now },
      async (tx) => {
        await tx
          .insert(businessLooks)
          .values({ businessId, ...values })
          .onConflictDoUpdate({
            target: businessLooks.businessId,
            set: values,
          });
        return true;
      },
    ),
  );
}

export function setPlaceHours(
  db: Database,
  userId: string,
  businessId: string,
  locationId: string,
  hours: WeekHours | null,
  now: Date = new Date(),
): Promise<LookSaved> {
  const values = { hours, updatedAt: now };
  return guarded(() =>
    change(
      db,
      { userId, businessId, locationId, action: 'business.hours_set', now },
      async (tx) => {
        await tx
          .insert(businessPlaceLooks)
          .values({ locationId, ...values })
          .onConflictDoUpdate({
            target: businessPlaceLooks.locationId,
            set: values,
          });
        return true;
      },
    ),
  );
}

type Stored = { bytes: Buffer | null; objectKey: string | null; small: Buffer };

/** The two kinds of picture, kept the same way. Each `replace` answers the object key it replaced. */
const COVER = {
  prefix: 'business-covers',
  async replace(tx: Tx, businessId: string, stored: Stored) {
    const [next] = await tx
      .insert(businessLooks)
      .values({ businessId, coverVersion: 1 })
      .onConflictDoUpdate({
        target: businessLooks.businessId,
        set: { coverVersion: sql`${businessLooks.coverVersion} + 1` },
      })
      .returning({ version: businessLooks.coverVersion });
    const old = await COVER.remove(tx, businessId);
    await tx
      .insert(businessCovers)
      .values({ businessId, version: next!.version, ...stored });
    return old;
  },
  remove: (tx: Tx, businessId: string) =>
    tx
      .delete(businessCovers)
      .where(eq(businessCovers.businessId, businessId))
      .returning({ objectKey: businessCovers.objectKey }),
};
const PHOTO = {
  prefix: 'place-photos',
  async replace(tx: Tx, locationId: string, stored: Stored) {
    const [next] = await tx
      .insert(businessPlaceLooks)
      .values({ locationId, photoVersion: 1 })
      .onConflictDoUpdate({
        target: businessPlaceLooks.locationId,
        set: { photoVersion: sql`${businessPlaceLooks.photoVersion} + 1` },
      })
      .returning({ version: businessPlaceLooks.photoVersion });
    const old = await PHOTO.remove(tx, locationId);
    await tx
      .insert(businessPlacePhotos)
      .values({ locationId, version: next!.version, ...stored });
    return old;
  },
  remove: (tx: Tx, locationId: string) =>
    tx
      .delete(businessPlacePhotos)
      .where(eq(businessPlacePhotos.locationId, locationId))
      .returning({ objectKey: businessPlacePhotos.objectKey }),
};
type Kind = typeof COVER | typeof PHOTO;
type Actor = { userId: string; businessId: string; locationId?: string };

const keysOf = (rows: { objectKey: string | null }[]) =>
  rows.flatMap(({ objectKey }) => (objectKey ? [objectKey] : []));

/** As `setBusinessLogo`: the object is written before its row, and the one it replaces goes after. */
function setPicture(
  db: Database,
  kind: Kind,
  actor: Actor,
  action: string,
  { webp, small }: BusinessPicture,
  store: PhotoStore | undefined,
  now: Date,
): Promise<LookSaved> {
  return guarded(async () => {
    const of = actor.locationId ?? actor.businessId;
    // Asked before anything is uploaded: a stranger's bytes never reach the bucket.
    await ownerOf(db, actor.userId, actor.businessId, actor.locationId);
    const objectKey = store
      ? `${kind.prefix}/${of}/${randomUUID()}.webp`
      : null;
    if (store && objectKey) await store.put(objectKey, webp);
    let previous: string[] = [];
    let saved: LookSaved;
    try {
      saved = await change(db, { ...actor, action, now }, async (tx) => {
        previous = keysOf(
          await kind.replace(tx, of, {
            bytes: objectKey ? null : webp,
            objectKey,
            small,
          }),
        );
        return true;
      });
    } catch (error) {
      if (objectKey) await removeObjects(store, [objectKey]);
      throw error;
    }
    await removeObjects(store, previous);
    return saved;
  });
}

function removePicture(
  db: Database,
  kind: Kind,
  actor: Actor,
  action: string,
  store: PhotoStore | undefined,
  now: Date,
): Promise<LookSaved> {
  return guarded(async () => {
    let keys: string[] = [];
    const saved = await change(
      db,
      { ...actor, free: true, action, now },
      async (tx) => {
        const rows = await kind.remove(
          tx,
          actor.locationId ?? actor.businessId,
        );
        keys = keysOf(rows);
        return rows.length > 0;
      },
    );
    await removeObjects(store, keys);
    return saved;
  });
}

export const setBusinessCover = (
  db: Database,
  userId: string,
  businessId: string,
  picture: BusinessPicture,
  store?: PhotoStore,
  now: Date = new Date(),
) =>
  setPicture(
    db,
    COVER,
    { userId, businessId },
    'business.cover_set',
    picture,
    store,
    now,
  );

export const removeBusinessCover = (
  db: Database,
  userId: string,
  businessId: string,
  store?: PhotoStore,
  now: Date = new Date(),
) =>
  removePicture(
    db,
    COVER,
    { userId, businessId },
    'business.cover_removed',
    store,
    now,
  );

export const setPlacePhoto = (
  db: Database,
  userId: string,
  businessId: string,
  locationId: string,
  picture: BusinessPicture,
  store?: PhotoStore,
  now: Date = new Date(),
) =>
  setPicture(
    db,
    PHOTO,
    { userId, businessId, locationId },
    'business.place_photo_set',
    picture,
    store,
    now,
  );

export const removePlacePhoto = (
  db: Database,
  userId: string,
  businessId: string,
  locationId: string,
  store?: PhotoStore,
  now: Date = new Date(),
) =>
  removePicture(
    db,
    PHOTO,
    { userId, businessId, locationId },
    'business.place_photo_removed',
    store,
    now,
  );

async function bytesOf(
  row: Stored | undefined,
  small: boolean | undefined,
  store: PhotoStore | undefined,
): Promise<Buffer | null> {
  if (!row) return null;
  if (small) return row.small;
  if (row.bytes) return row.bytes;
  return row.objectKey && store ? store.get(row.objectKey) : null;
}

/** Customers see a picture only while the business is checked, not paused, and on Business Pro. */
const SHOWN = and(
  eq(businesses.status, 'verified'),
  eq(businesses.plan, 'pro'),
);

/** The public cover: the current one only. */
export function businessCoverFor(
  db: Database,
  input: { businessId: string; version: number; small?: boolean | undefined },
  store?: PhotoStore,
): Promise<Buffer | null> {
  return guarded(async () => {
    const [row] = await db
      .select({
        bytes: businessCovers.bytes,
        objectKey: businessCovers.objectKey,
        small: businessCovers.small,
      })
      .from(businessCovers)
      .innerJoin(businesses, eq(businesses.id, businessCovers.businessId))
      .where(
        and(
          eq(businessCovers.businessId, input.businessId),
          eq(businessCovers.version, input.version),
          SHOWN,
        ),
      );
    return bytesOf(row, input.small, store);
  });
}

/** The public photo of an open place: the current one only. */
export function placePhotoFor(
  db: Database,
  input: { locationId: string; version: number; small?: boolean | undefined },
  store?: PhotoStore,
): Promise<Buffer | null> {
  return guarded(async () => {
    const [row] = await db
      .select({
        bytes: businessPlacePhotos.bytes,
        objectKey: businessPlacePhotos.objectKey,
        small: businessPlacePhotos.small,
      })
      .from(businessPlacePhotos)
      .innerJoin(
        businessLocations,
        eq(businessLocations.id, businessPlacePhotos.locationId),
      )
      .innerJoin(businesses, eq(businesses.id, businessLocations.businessId))
      .where(
        and(
          eq(businessPlacePhotos.locationId, input.locationId),
          eq(businessPlacePhotos.version, input.version),
          isNull(businessLocations.closedAt),
          SHOWN,
        ),
      );
    return bytesOf(row, input.small, store);
  });
}

/** An owner's own cover, whether or not customers can see it now. */
export function managedBusinessCover(
  db: Database,
  userId: string,
  businessId: string,
  store?: PhotoStore,
): Promise<Buffer | null> {
  return guarded(async () => {
    await ownerOf(db, userId, businessId);
    const [row] = await db
      .select()
      .from(businessCovers)
      .where(eq(businessCovers.businessId, businessId));
    return bytesOf(row, false, store);
  });
}

/** An owner's own photo of a place, whether or not customers can see it now. */
export function managedPlacePhoto(
  db: Database,
  userId: string,
  businessId: string,
  locationId: string,
  store?: PhotoStore,
): Promise<Buffer | null> {
  return guarded(async () => {
    await ownerOf(db, userId, businessId, locationId);
    const [row] = await db
      .select()
      .from(businessPlacePhotos)
      .where(eq(businessPlacePhotos.locationId, locationId));
    return bytesOf(row, false, store);
  });
}

/** What customers see of a business's look, and of these places. Nothing without Business Pro. */
export async function publicLooks(
  db: Database,
  businessId: string,
  locationIds: string[],
): Promise<{
  look: PublicLook | null;
  places: Map<string, { photoPath?: string; hours?: WeekHours }>;
}> {
  const [[row], places] = await Promise.all([
    db
      .select({
        colour: businessLooks.colour,
        welcome: businessLooks.welcome,
        cover: businessCovers.version,
      })
      .from(businessLooks)
      .innerJoin(businesses, eq(businesses.id, businessLooks.businessId))
      .leftJoin(
        businessCovers,
        eq(businessCovers.businessId, businessLooks.businessId),
      )
      .where(and(eq(businessLooks.businessId, businessId), SHOWN)),
    db
      .select({
        id: businessPlaceLooks.locationId,
        hours: businessPlaceLooks.hours,
        photo: businessPlacePhotos.version,
      })
      .from(businessPlaceLooks)
      .innerJoin(
        businessLocations,
        eq(businessLocations.id, businessPlaceLooks.locationId),
      )
      .innerJoin(businesses, eq(businesses.id, businessLocations.businessId))
      .leftJoin(
        businessPlacePhotos,
        eq(businessPlacePhotos.locationId, businessPlaceLooks.locationId),
      )
      .where(
        and(
          inArray(businessPlaceLooks.locationId, locationIds),
          eq(businesses.id, businessId),
          SHOWN,
        ),
      ),
  ]);
  return {
    // A cover added and taken away again, with no colour saved, is no look.
    look:
      row && (row.colour || row.cover)
        ? {
            colour: (row.colour ?? 'purple') as BusinessColour,
            ...(row.welcome ? { welcome: row.welcome } : {}),
            ...(row.cover
              ? { coverPath: coverPath(businessId, row.cover) }
              : {}),
          }
        : null,
    places: new Map(
      places.map(({ id, hours, photo }) => [
        id,
        {
          ...(photo ? { photoPath: photoPath(id, photo) } : {}),
          ...(hours ? { hours } : {}),
        },
      ]),
    ),
  };
}
