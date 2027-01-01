import {
  COVER_RENDITION_WIDTHS,
  COVER_TALL_WIDTHS,
  type CoverMotion,
  type StudioDraftCover,
} from '@tipme/contracts';
import { and, asc, eq, isNotNull, ne, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import type { Database, Tx } from '../client.js';
import type { PhotoStore } from '../photo-store.js';
import {
  businessCovers,
  businessLogos,
  businessPlacePhotos,
  profileAvatars,
  profileCoverRenditions,
  profileCovers,
  profiles,
  studioDraftCoverRenditions,
  studioDraftCovers,
} from '../schema.js';
import { OperationError } from './errors.js';

// What page photos and covers share. Not part of the package's public surface.

/**
 * Removes objects after the database change committed. A failure leaves an orphan that nothing
 * else can find (the row is gone and `PhotoStore` can't list), so the warning carries the object
 * key: that line is the only record, and docs/runbooks/photos.md says how to erase from it.
 * Chosen over a retry queue, which needs a table and a worker loop and so a migration; revisit if
 * failures turn up in practice. The key is `<kind>/<page id>/<random>.webp`: opaque ids, with no
 * handle, name or email in it. This package isn't handed a logger.
 */
export async function removeObjects(
  store: PhotoStore | undefined,
  keys: string[],
) {
  if (!store) return;
  for (const key of keys)
    await store.remove(key).catch(() => {
      console.warn(
        JSON.stringify({
          level: 'warn',
          event: 'photo_object.remove_failed',
          kind: key.split('/')[0],
          objectKey: key,
        }),
      );
    });
}

export async function myPageId(db: Database, userId: string) {
  const [page] = await db
    .select({ id: profiles.id })
    .from(profiles)
    .where(and(eq(profiles.userId, userId), ne(profiles.pageState, 'deleted')));
  if (!page) throw new OperationError('NO_PAGE');
  return page.id;
}

/**
 * Locks the page for the rest of the transaction, so an image can't land on a page deleted since
 * the upload began, and uploads to one page take turns (a row lock can't: there may be no row yet).
 */
export async function lockLivePage(tx: Tx, profileId: string) {
  const [page] = await tx
    .select({ id: profiles.id })
    .from(profiles)
    .where(and(eq(profiles.id, profileId), ne(profiles.pageState, 'deleted')))
    .for('update');
  if (!page) throw new OperationError('NO_PAGE');
}

/** A table of stored images: one row per owner (a page, a business or a place), bytes or an object key. */
type ImageTable =
  | typeof profileAvatars
  | typeof profileCovers
  | typeof businessLogos
  | typeof businessCovers
  | typeof businessPlacePhotos;
const ownerOf = (table: ImageTable) =>
  'businessId' in table
    ? table.businessId
    : 'locationId' in table
      ? table.locationId
      : table.profileId;

/**
 * Copies one table's images from Postgres to the object store and clears them from the table,
 * one at a time: covers are too big to hold them all in memory. Each row changes only if its image
 * is the one copied, so an image replaced meanwhile wins.
 */
export async function moveRowsToStore(
  db: Database,
  store: PhotoStore,
  table: ImageTable,
  prefix: 'avatars' | 'covers' | 'logos' | 'business-covers' | 'place-photos',
): Promise<number> {
  const owner = ownerOf(table);
  const owners = await db
    .select({ id: owner })
    .from(table)
    .where(isNotNull(table.bytes));
  let moved = 0;
  for (const { id } of owners) {
    const [row] = await db
      .select({ version: table.version, bytes: table.bytes })
      .from(table)
      .where(and(eq(owner, id), isNotNull(table.bytes)));
    if (!row) continue;
    const objectKey = `${prefix}/${id}/${randomUUID()}.webp`;
    await store.put(objectKey, row.bytes!);
    const updated = await db
      .update(table)
      .set({ bytes: null, objectKey })
      .where(
        and(
          eq(owner, id),
          eq(table.version, row.version),
          isNotNull(table.bytes),
        ),
      )
      .returning({ id: owner });
    if (updated.length) moved += 1;
    else await removeObjects(store, [objectKey]);
  }
  return moved;
}

/** A cover rendition's shape: a same-shape smaller copy, or the 4:5 tall crop. */
export type CoverRenditionShape = 'wide' | 'tall';

/**
 * Where a cover's rendition is kept in the object store: beside the cover, under the same page
 * (`covers/<page>/<random>-640-<salt>.webp`, or `<random>-tall-480-<salt>.webp` for a tall crop).
 * The salt makes every write a new key, so removing the objects of a write that lost a race can
 * never remove another write's.
 */
export const renditionKeyOf = (
  coverKey: string,
  width: number,
  salt: string,
  shape: CoverRenditionShape = 'wide',
) =>
  `${coverKey.replace(/\.webp$/, '')}-${shape === 'tall' ? 'tall-' : ''}${width}-${salt}.webp`;
export const newRenditionSalt = () => randomUUID().slice(0, 8);

/**
 * Deletes a page's cover renditions in this transaction and returns their object keys, to remove
 * after the commit. Every path that removes or replaces a cover calls this before the cover row
 * goes: the foreign key cascades too, but a cascade can't say which objects to remove.
 */
export async function deleteCoverRenditions(
  tx: Tx,
  profileId: string,
): Promise<string[]> {
  const rows = await tx
    .delete(profileCoverRenditions)
    .where(eq(profileCoverRenditions.profileId, profileId))
    .returning({ objectKey: profileCoverRenditions.objectKey });
  return rows.flatMap((r) => (r.objectKey ? [r.objectKey] : []));
}

/**
 * The renditions stored for the page's current cover, narrowest first, by shape, as `resolveCover`
 * takes them; none for an older cover.
 */
export async function coverWidthsOf(
  db: Database | Tx,
  profileId: string,
): Promise<{ coverWidths: number[]; coverTall: number[] }> {
  const rows = await db
    .select({
      shape: profileCoverRenditions.shape,
      width: profileCoverRenditions.width,
    })
    .from(profileCoverRenditions)
    .innerJoin(
      profileCovers,
      and(
        eq(profileCovers.profileId, profileCoverRenditions.profileId),
        eq(profileCovers.version, profileCoverRenditions.version),
      ),
    )
    .where(eq(profileCoverRenditions.profileId, profileId))
    .orderBy(asc(profileCoverRenditions.width));
  return {
    coverWidths: rows.filter((r) => r.shape === 'wide').map((r) => r.width),
    coverTall: rows.filter((r) => r.shape === 'tall').map((r) => r.width),
  };
}

/**
 * After covers moved to the store: moves each rendition still in Postgres to a key beside its
 * cover, one at a time. A rendition whose cover is still in Postgres (it lost a race) waits for the
 * next run. Each row changes only if it is still the one copied.
 */
export async function moveRenditionsToStore(
  db: Database,
  store: PhotoStore,
): Promise<number> {
  const waiting = await db
    .select({
      profileId: profileCoverRenditions.profileId,
      shape: profileCoverRenditions.shape,
      width: profileCoverRenditions.width,
    })
    .from(profileCoverRenditions)
    .where(isNotNull(profileCoverRenditions.bytes));
  let moved = 0;
  for (const { profileId, shape, width } of waiting) {
    const [row] = await db
      .select({
        version: profileCoverRenditions.version,
        bytes: profileCoverRenditions.bytes,
        coverKey: profileCovers.objectKey,
      })
      .from(profileCoverRenditions)
      .innerJoin(
        profileCovers,
        and(
          eq(profileCovers.profileId, profileCoverRenditions.profileId),
          eq(profileCovers.version, profileCoverRenditions.version),
        ),
      )
      .where(
        and(
          eq(profileCoverRenditions.profileId, profileId),
          eq(profileCoverRenditions.shape, shape),
          eq(profileCoverRenditions.width, width),
          isNotNull(profileCoverRenditions.bytes),
          isNotNull(profileCovers.objectKey),
        ),
      );
    if (!row?.coverKey) continue;
    const objectKey = renditionKeyOf(
      row.coverKey,
      width,
      newRenditionSalt(),
      shape as CoverRenditionShape,
    );
    await store.put(objectKey, row.bytes!);
    const updated = await db
      .update(profileCoverRenditions)
      .set({ bytes: null, objectKey })
      .where(
        and(
          eq(profileCoverRenditions.profileId, profileId),
          eq(profileCoverRenditions.shape, shape),
          eq(profileCoverRenditions.width, width),
          eq(profileCoverRenditions.version, row.version),
          isNotNull(profileCoverRenditions.bytes),
        ),
      )
      .returning({ width: profileCoverRenditions.width });
    if (updated.length) moved += 1;
    else await removeObjects(store, [objectKey]);
  }
  return moved;
}

export const coverPathOf = (profileId: string, version: number) =>
  `/v1/covers/${profileId}/${version}.webp`;

/** An image kept in Postgres or in the store: exactly one of the two, as every image table holds it. */
export interface StoredImage {
  bytes: Buffer | null;
  objectKey: string | null;
}

/** A cover rendition as a table row holds it. */
export interface StoredRendition extends StoredImage {
  shape: CoverRenditionShape;
  width: number;
}

/**
 * Makes an already stored image the page's live cover, in this transaction: a new version from the
 * page's counter, the cover row and its renditions replaced, `cover_path` pointing at the new
 * version. Returns the replaced cover's object keys, to remove after the commit. The caller holds
 * the page's lock (`lockLivePage`) and wrote any object first. `setCover` and Studio's publish
 * (spec 2026-12-07-studio-cover-upload §4.3) both go through here.
 */
export async function writeLiveCover(
  tx: Tx,
  profileId: string,
  input: {
    cover: StoredImage;
    renditions: StoredRendition[];
    phoneFramed: boolean;
  },
): Promise<string[]> {
  const [old] = await tx
    .select({ objectKey: profileCovers.objectKey })
    .from(profileCovers)
    .where(eq(profileCovers.profileId, profileId))
    .for('update');
  const previous = [
    ...(old?.objectKey ? [old.objectKey] : []),
    ...(await deleteCoverRenditions(tx, profileId)),
  ];
  // The page's counter, never the cover row's: removing a cover deletes the row, and the next
  // cover must still get a URL no cache has seen.
  const version = await nextCoverVersion(tx, profileId);
  const stored = {
    bytes: input.cover.bytes,
    objectKey: input.cover.objectKey,
    phoneFramed: input.phoneFramed,
  };
  await tx
    .insert(profileCovers)
    .values({ profileId, version, ...stored })
    .onConflictDoUpdate({
      target: profileCovers.profileId,
      set: { version, ...stored, createdAt: sql`now()` },
    });
  if (input.renditions.length)
    await tx.insert(profileCoverRenditions).values(
      input.renditions.map((r) => ({
        profileId,
        version,
        shape: r.shape,
        width: r.width,
        bytes: r.bytes,
        objectKey: r.objectKey,
      })),
    );
  await tx
    .update(profiles)
    .set({
      coverPath: coverPathOf(profileId, version),
      coverChangedAt: sql`clock_timestamp()`,
    })
    .where(eq(profiles.id, profileId));
  return previous;
}

/**
 * Removes the page's live cover in this transaction. `keys` are its objects, to remove after the
 * commit; `changed` is false when there was no cover. The caller holds the page's lock.
 */
export async function clearLiveCover(
  tx: Tx,
  profileId: string,
): Promise<{ keys: string[]; changed: boolean }> {
  const keys = await deleteCoverRenditions(tx, profileId);
  const rows = await tx
    .delete(profileCovers)
    .where(eq(profileCovers.profileId, profileId))
    .returning({ objectKey: profileCovers.objectKey });
  if (rows.length)
    await tx
      .update(profiles)
      .set({ coverPath: null, coverChangedAt: sql`clock_timestamp()` })
      .where(eq(profiles.id, profileId));
  return {
    keys: [...rows.flatMap((r) => (r.objectKey ? [r.objectKey] : [])), ...keys],
    changed: rows.length > 0,
  };
}

/** The page's next cover version: `cover_version` only ever goes up. The caller holds the lock. */
export async function nextCoverVersion(
  tx: Tx,
  profileId: string,
): Promise<number> {
  const [next] = await tx
    .update(profiles)
    .set({ coverVersion: sql`${profiles.coverVersion} + 1` })
    .where(eq(profiles.id, profileId))
    .returning({ version: profiles.coverVersion });
  return next!.version;
}

// The Studio draft cover (spec 2026-12-07-studio-cover-upload §4.1, §4.3). Its operations are in
// studio-cover.ts; what Studio's publish, discard and erase share with them is here.

/** The page's draft cover, as `MyStudio.draftCover` gives it. */
export async function draftCoverOf(
  db: Database | Tx,
  profileId: string,
): Promise<StudioDraftCover> {
  const [row] = await db
    .select({
      action: studioDraftCovers.action,
      version: studioDraftCovers.version,
      phoneFramed: studioDraftCovers.phoneFramed,
      design: studioDraftCovers.design,
      colour: studioDraftCovers.colour,
      animation: studioDraftCovers.animation,
      motion: studioDraftCovers.motion,
      createdAt: studioDraftCovers.createdAt,
    })
    .from(studioDraftCovers)
    .where(eq(studioDraftCovers.profileId, profileId));
  if (!row) return null;
  const createdAt = row.createdAt.toISOString();
  if (row.action === 'remove') return { action: 'remove', createdAt };
  if (row.action === 'design')
    return {
      action: 'design',
      choice: {
        design: row.design,
        colour: row.colour,
        animation: row.animation,
        motion: row.motion as CoverMotion | null,
      },
      createdAt,
    };
  const stored = await db
    .select({
      shape: studioDraftCoverRenditions.shape,
      width: studioDraftCoverRenditions.width,
    })
    .from(studioDraftCoverRenditions)
    .where(
      and(
        eq(studioDraftCoverRenditions.profileId, profileId),
        eq(studioDraftCoverRenditions.version, row.version!),
      ),
    );
  const has = (shape: string, width: number) =>
    stored.some((r) => r.shape === shape && r.width === width);
  return {
    action: 'replace',
    version: row.version!,
    phoneFramed: row.phoneFramed,
    createdAt,
    widths: COVER_RENDITION_WIDTHS.filter((w) => has('wide', w)),
    tallWidths: COVER_TALL_WIDTHS.filter((w) => has('tall', w)),
  };
}

/**
 * Deletes the page's draft cover in this transaction and returns its object keys, to remove after
 * the commit. Renditions first: the cascade would take them too, but can't say which objects go.
 */
export async function dropDraftCover(
  tx: Tx,
  profileId: string,
): Promise<string[]> {
  const renditions = await tx
    .delete(studioDraftCoverRenditions)
    .where(eq(studioDraftCoverRenditions.profileId, profileId))
    .returning({ objectKey: studioDraftCoverRenditions.objectKey });
  const covers = await tx
    .delete(studioDraftCovers)
    .where(eq(studioDraftCovers.profileId, profileId))
    .returning({ objectKey: studioDraftCovers.objectKey });
  return [...covers, ...renditions].flatMap((r) =>
    r.objectKey ? [r.objectKey] : [],
  );
}

/**
 * Publish's cover swap, in publish's transaction under the page's lock: a `replace` draft's files
 * become the live cover as they are (no copy and no re-encode: the rows take over the draft's bytes
 * or object keys, so no store call can fail half-way), a `remove` draft removes the live cover, a
 * `design` draft removes it and puts TipMe's own cover on the page, and the draft rows go. Returns the replaced live cover's object keys, to remove only after the commit:
 * if anything here throws, publish rolls back with the live cover and the draft as they were.
 */
export async function publishDraftCover(
  tx: Tx,
  profileId: string,
): Promise<string[]> {
  const [draft] = await tx
    .select()
    .from(studioDraftCovers)
    .where(eq(studioDraftCovers.profileId, profileId))
    .for('update');
  if (!draft) return [];
  let replaced: string[];
  if (draft.action === 'replace') {
    const renditions = await tx
      .select()
      .from(studioDraftCoverRenditions)
      .where(
        and(
          eq(studioDraftCoverRenditions.profileId, profileId),
          eq(studioDraftCoverRenditions.version, draft.version!),
        ),
      );
    replaced = await writeLiveCover(tx, profileId, {
      cover: { bytes: draft.bytes, objectKey: draft.objectKey },
      renditions: renditions.map((r) => ({
        shape: r.shape as CoverRenditionShape,
        width: r.width,
        bytes: r.bytes,
        objectKey: r.objectKey,
      })),
      phoneFramed: draft.phoneFramed,
    });
  } else {
    replaced = (await clearLiveCover(tx, profileId)).keys;
    // Chosen while the plan allowed it. If Pro has ended since, the page shows what it shows for
    // any choice kept through a lapse (`resolveCover` reads the plan), and gets it back with Pro.
    if (draft.action === 'design')
      await tx
        .update(profiles)
        .set({
          coverDesign: draft.design,
          coverColour: draft.colour,
          coverAnimation: draft.animation,
          coverMotion: draft.motion,
        })
        .where(eq(profiles.id, profileId));
  }
  // The live cover holds the draft's objects now: the rows go, the objects stay.
  await tx
    .delete(studioDraftCovers)
    .where(eq(studioDraftCovers.profileId, profileId));
  return replaced;
}
