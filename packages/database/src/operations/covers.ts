import { randomUUID } from 'node:crypto';
import {
  COVER_RENDITION_WIDTHS,
  COVER_TALL_WIDTHS,
  coverChoiceNeedsPro,
  type CoverDesignChoice,
  type DraftCoverChoice,
  type MyProfile,
} from '@tipme/contracts';
import { and, eq, ne, sql } from 'drizzle-orm';
import type { Database } from '../client.js';
import type { PhotoStore } from '../photo-store.js';
import {
  profileCoverRenditions,
  profileCovers,
  profiles,
  studioDraftCovers,
} from '../schema.js';
import { guarded, OperationError } from './errors.js';
import {
  clearLiveCover,
  lockLivePage,
  myPageId,
  newRenditionSalt,
  removeObjects,
  renditionKeyOf,
  writeLiveCover,
  type CoverRenditionShape,
  type StoredImage,
  type StoredRendition,
} from './page-images.js';

export type { CoverRenditionShape } from './page-images.js';
import { getMyProfile } from './profiles.js';

// Page covers. Stored and served exactly as page photos are (see avatars.ts): the bytes are
// always the server's own re-encoding, and an object is written before its row and removed after
// its row is gone.

export { coverPathOf } from './page-images.js';

/**
 * A smaller copy of a cover, or its tall crop, already re-encoded on the server (apps/api
 * cover-renditions.ts). No `shape` means a wide copy.
 */
export interface CoverRenditionBytes {
  shape?: CoverRenditionShape;
  width: number;
  webp: Buffer;
}

const SHAPES: readonly CoverRenditionShape[] = ['wide', 'tall'];
const WIDTHS: Record<CoverRenditionShape, readonly number[]> = {
  wide: COVER_RENDITION_WIDTHS,
  tall: COVER_TALL_WIDTHS,
};
const isRendition = (shape: string, width: number) =>
  (SHAPES as readonly string[]).includes(shape) &&
  WIDTHS[shape as CoverRenditionShape].includes(width);
const shapeOf = (r: CoverRenditionBytes): CoverRenditionShape =>
  r.shape ?? 'wide';
const checkRenditions = (renditions: CoverRenditionBytes[]) => {
  if (renditions.some((r) => !isRendition(shapeOf(r), r.width)))
    throw new Error('not a cover rendition width');
};

/**
 * Writes a cover's band and renditions to the store, when there is one, before any row names them:
 * the band at a new `covers/<page>/<random>.webp`, each rendition beside it. Returns them as rows
 * hold them, and the keys written, to remove if the database change then fails. Removes what it
 * wrote if a write fails. Without a store the bytes go to Postgres. Used by `setCover` and by the
 * Studio draft cover (spec 2026-12-07-studio-cover-upload §4.1).
 */
export async function storeCoverFiles(
  store: PhotoStore | undefined,
  profileId: string,
  band: Buffer,
  renditions: CoverRenditionBytes[],
): Promise<{
  cover: StoredImage;
  renditions: StoredRendition[];
  written: string[];
}> {
  checkRenditions(renditions);
  const objectKey = store ? `covers/${profileId}/${randomUUID()}.webp` : null;
  const salt = newRenditionSalt();
  const sized = renditions.map((r) => ({
    ...r,
    shape: shapeOf(r),
    objectKey: objectKey
      ? renditionKeyOf(objectKey, r.width, salt, shapeOf(r))
      : null,
  }));
  const written: string[] = [];
  try {
    if (store && objectKey) {
      await store.put(objectKey, band);
      written.push(objectKey);
      for (const r of sized) {
        await store.put(r.objectKey!, r.webp);
        written.push(r.objectKey!);
      }
    }
  } catch (error) {
    await removeObjects(store, written);
    throw error;
  }
  return {
    cover: objectKey
      ? { bytes: null, objectKey }
      : { bytes: band, objectKey: null },
    renditions: sized.map((r) => ({
      shape: r.shape,
      width: r.width,
      ...(r.objectKey
        ? { bytes: null, objectKey: r.objectKey }
        : { bytes: r.webp, objectKey: null }),
    })),
    written,
  };
}

/**
 * Replaces the page's cover with already re-encoded WebP bytes; a new version, a new URL. Its
 * renditions are kept where the cover is, under the same version; the last cover's go with it.
 * `phoneFramed` records that its tall crops were framed by the person (addendum 28 Nov 2026, A4);
 * a new cover without it is automatic again.
 */
export function setCover(
  db: Database,
  userId: string,
  webp: Buffer,
  store?: PhotoStore,
  renditions: CoverRenditionBytes[] = [],
  options: { phoneFramed?: boolean } = {},
): Promise<MyProfile> {
  return guarded(async () => {
    checkRenditions(renditions);
    const profileId = await myPageId(db, userId);
    // Uploaded first: if this fails, nothing in the database changed.
    const files = await storeCoverFiles(store, profileId, webp, renditions);
    let previous: string[] = [];
    try {
      await db.transaction(async (tx) => {
        await lockLivePage(tx, profileId);
        previous = await writeLiveCover(tx, profileId, {
          cover: files.cover,
          renditions: files.renditions,
          phoneFramed: options.phoneFramed === true,
        });
      });
    } catch (error) {
      await removeObjects(store, files.written);
      throw error;
    }
    await removeObjects(store, previous);
    return getMyProfile(db, userId);
  });
}

/**
 * Removes the page's uploaded cover: its URL stops working, and any chosen design shows again.
 * `changed` is false when there was no cover, so the caller has nothing to refresh.
 */
export function removeCover(
  db: Database,
  userId: string,
  store?: PhotoStore,
): Promise<{ profile: MyProfile; changed: boolean }> {
  return guarded(async () => {
    const profileId = await myPageId(db, userId);
    const removed = await db.transaction(async (tx) => {
      await lockLivePage(tx, profileId);
      return clearLiveCover(tx, profileId);
    });
    await removeObjects(store, removed.keys);
    return {
      profile: await getMyProfile(db, userId),
      changed: removed.changed,
    };
  });
}

/** A choice as the page's columns hold it: an animation has no still design, and only it moves. */
export const coverChoiceOf = (choice: CoverDesignChoice): DraftCoverChoice => {
  const animation = choice.animation ?? null;
  return {
    design: animation ? null : choice.design,
    colour: choice.colour ?? null,
    animation,
    motion: animation ? (choice.motion ?? null) : null,
  };
};

/**
 * Records the chosen design or animation, with its colour and motion, already checked against
 * the catalogue by `coverDesignChoiceSchema`. An uploaded cover is left alone: it keeps winning
 * until it's removed, and then this choice shows. `design: null` with no animation clears the
 * choice; choosing an animation clears the design and the other way round, in one UPDATE.
 * Choosing what's already chosen writes nothing, and `changed` tells the caller there is nothing
 * to refresh.
 *
 * A Pro-only choice (`coverChoiceNeedsPro`) is refused for a page that is not Pro, checked
 * before the write and again in the UPDATE's WHERE, because staff may move the page to Free
 * between the two.
 *
 * It shows at once, so one of TipMe's covers still waiting in Page Studio for Publish is forgotten:
 * the last one chosen wins. A photo waiting there is left alone, as before.
 */
export function setCoverDesign(
  db: Database,
  userId: string,
  choice: CoverDesignChoice,
): Promise<{ profile: MyProfile; changed: boolean }> {
  return guarded(async () => {
    const profileId = await myPageId(db, userId);
    const { design, colour, animation, motion } = coverChoiceOf(choice);
    const needsPro = coverChoiceNeedsPro(choice);
    const isPro = async () => {
      const [row] = await db
        .select({ plan: profiles.plan })
        .from(profiles)
        .where(eq(profiles.id, profileId));
      return row?.plan === 'pro';
    };
    if (needsPro && !(await isPro()))
      throw new OperationError('COVER_DESIGN_PRO_REQUIRED');
    const updated = await db
      .update(profiles)
      .set({
        coverDesign: design,
        coverColour: colour,
        coverAnimation: animation,
        coverMotion: motion,
      })
      .where(
        and(
          eq(profiles.id, profileId),
          needsPro ? eq(profiles.plan, 'pro') : undefined,
          sql`(${profiles.coverDesign} IS DISTINCT FROM ${design} OR ${profiles.coverColour} IS DISTINCT FROM ${colour} OR ${profiles.coverAnimation} IS DISTINCT FROM ${animation} OR ${profiles.coverMotion} IS DISTINCT FROM ${motion})`,
        ),
      )
      .returning({ id: profiles.id });
    // Zero rows means unchanged, or the page lost Pro after the check: only the plan tells.
    if (updated.length === 0 && needsPro && !(await isPro()))
      throw new OperationError('COVER_DESIGN_PRO_REQUIRED');
    await db
      .delete(studioDraftCovers)
      .where(
        and(
          eq(studioDraftCovers.profileId, profileId),
          eq(studioDraftCovers.action, 'design'),
        ),
      );
    return {
      profile: await getMyProfile(db, userId),
      changed: updated.length > 0,
    };
  });
}

/**
 * A cover to serve: only the current version, and only while the page is live and not paused
 * (a hidden page's cover is as unavailable as the page itself).
 */
export function coverFor(
  db: Database,
  input: { profileId: string; version: number },
  store?: PhotoStore,
): Promise<Buffer | null> {
  return guarded(async () => {
    const [row] = await db
      .select({
        bytes: profileCovers.bytes,
        objectKey: profileCovers.objectKey,
      })
      .from(profileCovers)
      .innerJoin(profiles, eq(profiles.id, profileCovers.profileId))
      .where(
        and(
          eq(profileCovers.profileId, input.profileId),
          eq(profileCovers.version, input.version),
          eq(profiles.pageState, 'live'),
          eq(profiles.status, 'active'),
        ),
      );
    if (!row) return null;
    if (row.bytes) return row.bytes;
    return row.objectKey && store ? store.get(row.objectKey) : null;
  });
}

/** The owner's own cover, for their preview: whatever the page's state. Never public. */
export function myCover(
  db: Database,
  userId: string,
  store?: PhotoStore,
): Promise<Buffer | null> {
  return guarded(async () => {
    const profileId = await myPageId(db, userId);
    const [row] = await db
      .select({
        bytes: profileCovers.bytes,
        objectKey: profileCovers.objectKey,
      })
      .from(profileCovers)
      .where(eq(profileCovers.profileId, profileId));
    if (!row) return null;
    if (row.bytes) return row.bytes;
    return row.objectKey && store ? store.get(row.objectKey) : null;
  });
}

/**
 * A cover's rendition or tall crop to serve, under exactly the cover's rules (`coverFor`): the
 * current version only, only while the page is live and not paused. Null for a width that was
 * never stored. No `shape` means a wide copy.
 */
export function coverRenditionFor(
  db: Database,
  input: {
    profileId: string;
    version: number;
    shape?: CoverRenditionShape;
    width: number;
  },
  store?: PhotoStore,
): Promise<Buffer | null> {
  return guarded(async () => {
    const shape = input.shape ?? 'wide';
    if (!isRendition(shape, input.width)) return null;
    const [row] = await db
      .select({
        bytes: profileCoverRenditions.bytes,
        objectKey: profileCoverRenditions.objectKey,
      })
      .from(profileCoverRenditions)
      .innerJoin(
        profileCovers,
        and(
          eq(profileCovers.profileId, profileCoverRenditions.profileId),
          eq(profileCovers.version, profileCoverRenditions.version),
        ),
      )
      .innerJoin(profiles, eq(profiles.id, profileCoverRenditions.profileId))
      .where(
        and(
          eq(profileCoverRenditions.profileId, input.profileId),
          eq(profileCoverRenditions.version, input.version),
          eq(profileCoverRenditions.shape, shape),
          eq(profileCoverRenditions.width, input.width),
          eq(profiles.pageState, 'live'),
          eq(profiles.status, 'active'),
        ),
      );
    if (!row) return null;
    if (row.bytes) return row.bytes;
    return row.objectKey && store ? store.get(row.objectKey) : null;
  });
}

/** A stored cover file's bytes: in the row, or in the store. */
async function storedBytes(
  row: { bytes: Buffer | null; objectKey: string | null } | undefined,
  store?: PhotoStore,
): Promise<Buffer | null> {
  if (!row) return null;
  if (row.bytes) return row.bytes;
  return row.objectKey && store ? store.get(row.objectKey) : null;
}

/**
 * The owner's own cover band, for the editor's preview (spec 2026-12-07-studio-cover-upload §4.4):
 * the row `coverFor` serves, at the current version only, but whatever the page's state (not
 * live, paused). Null for another version or no cover.
 */
export function myCoverBand(
  db: Database,
  userId: string,
  input: { version: number },
  store?: PhotoStore,
): Promise<Buffer | null> {
  return guarded(async () => {
    const profileId = await myPageId(db, userId);
    const [row] = await db
      .select({
        bytes: profileCovers.bytes,
        objectKey: profileCovers.objectKey,
      })
      .from(profileCovers)
      .where(
        and(
          eq(profileCovers.profileId, profileId),
          eq(profileCovers.version, input.version),
        ),
      );
    return storedBytes(row, store);
  });
}

/**
 * The owner's own cover rendition or tall crop: `coverRenditionFor`'s query scoped to the owner's
 * page, with no page-state condition. The current version only; null for a width never stored.
 */
export function myCoverRendition(
  db: Database,
  userId: string,
  input: { version: number; shape: CoverRenditionShape; width: number },
  store?: PhotoStore,
): Promise<Buffer | null> {
  return guarded(async () => {
    if (!isRendition(input.shape, input.width)) return null;
    const profileId = await myPageId(db, userId);
    const [row] = await db
      .select({
        bytes: profileCoverRenditions.bytes,
        objectKey: profileCoverRenditions.objectKey,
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
          eq(profileCoverRenditions.version, input.version),
          eq(profileCoverRenditions.shape, input.shape),
          eq(profileCoverRenditions.width, input.width),
        ),
      );
    return storedBytes(row, store);
  });
}

// The backfill (apps/api/src/scripts/backfill-cover-renditions.ts): covers uploaded before
// renditions existed get them, once, whatever the page's state (a paused page may come back).

/**
 * Covers missing a shape of rendition (the wide copies, the tall crop, or both) for their current
 * version, oldest first, with the shapes they lack: the backfill's work list.
 */
export function coversWithoutRenditions(db: Database): Promise<
  {
    profileId: string;
    version: number;
    inStore: boolean;
    missing: CoverRenditionShape[];
  }[]
> {
  return guarded(async () => {
    // Rows for another version don't count (an older API replaced the cover during a blue/green
    // overlap, not knowing about renditions): that cover still needs its own.
    // Names written out: drizzle leaves columns unqualified in a select list, and there the inner
    // and outer `profile_id` would be the same column.
    const has = (shape: CoverRenditionShape) =>
      sql<boolean>`EXISTS (SELECT 1 FROM profile_cover_renditions r
        WHERE r.profile_id = profile_covers.profile_id
          AND r.version = profile_covers.version
          AND r.shape = ${shape})`;
    const rows = await db
      .select({
        profileId: profileCovers.profileId,
        version: profileCovers.version,
        objectKey: profileCovers.objectKey,
        wide: has('wide'),
        tall: has('tall'),
      })
      .from(profileCovers)
      .where(sql`NOT (${has('wide')} AND ${has('tall')})`)
      .orderBy(profileCovers.createdAt);
    return rows.map((r) => ({
      profileId: r.profileId,
      version: r.version,
      inStore: r.objectKey !== null,
      missing: SHAPES.filter((shape) => !r[shape]),
    }));
  });
}

/** A cover's stored bytes at this version, whatever the page's state; never served from here. */
export function storedCover(
  db: Database,
  input: { profileId: string; version: number },
  store?: PhotoStore,
): Promise<Buffer | null> {
  return guarded(async () => {
    const [row] = await db
      .select({
        bytes: profileCovers.bytes,
        objectKey: profileCovers.objectKey,
      })
      .from(profileCovers)
      .where(
        and(
          eq(profileCovers.profileId, input.profileId),
          eq(profileCovers.version, input.version),
        ),
      );
    if (!row) return null;
    if (row.bytes) return row.bytes;
    return row.objectKey && store ? store.get(row.objectKey) : null;
  });
}

/**
 * Adds renditions to a cover, where the cover is kept (the store when it is there), for each shape
 * (wide copies, tall crop) it has none of at its version, and drops any rows left from another
 * version (their objects are removed after the commit). A shape the cover already has is never
 * touched, and the given renditions of that shape are dropped. Writes nothing, and returns false,
 * when the cover was replaced or removed meanwhile or already has every shape given: so running
 * twice, or beside an upload, is safe.
 *
 * Locks the page first, as `setCover` and every removal path do (removeCover, the staff removal,
 * account deletion): they delete the renditions and then the cover under that lock, and a write
 * landing in between would have its rows cascade away and its objects stay in the bucket unseen.
 * A deleted page is refused by the same lock.
 */
export function addCoverRenditions(
  db: Database,
  input: {
    profileId: string;
    version: number;
    renditions: CoverRenditionBytes[];
  },
  store?: PhotoStore,
  /** Called with each object key before it is written, so a run killed mid-cover can be traced. */
  beforePut: (objectKey: string) => void = () => {},
): Promise<boolean> {
  return guarded(async () => {
    checkRenditions(input.renditions);
    if (!input.renditions.length) return false;
    const [cover] = await db
      .select({ objectKey: profileCovers.objectKey })
      .from(profileCovers)
      .where(
        and(
          eq(profileCovers.profileId, input.profileId),
          eq(profileCovers.version, input.version),
        ),
      );
    if (!cover) return false;
    if (cover.objectKey && !store)
      throw new Error('this cover is in the object store: pass the store');
    const salt = newRenditionSalt();
    const sized = input.renditions.map((r) => ({
      ...r,
      shape: shapeOf(r),
      objectKey: cover.objectKey
        ? renditionKeyOf(cover.objectKey, r.width, salt, shapeOf(r))
        : null,
    }));
    /** The objects written for renditions that were then inserted: every other one is removed. */
    const kept = new Set<string>();
    const written: string[] = [];
    try {
      for (const r of sized)
        if (r.objectKey && store) {
          beforePut(r.objectKey);
          await store.put(r.objectKey, r.webp);
          written.push(r.objectKey);
        }
      const stale: string[] = [];
      const added = await db.transaction(async (tx) => {
        try {
          await lockLivePage(tx, input.profileId);
        } catch (error) {
          if (error instanceof OperationError) return false;
          throw error;
        }
        const [still] = await tx
          .select({ objectKey: profileCovers.objectKey })
          .from(profileCovers)
          .where(
            and(
              eq(profileCovers.profileId, input.profileId),
              eq(profileCovers.version, input.version),
            ),
          )
          .for('update');
        // Replaced, or moved to the store, since it was read: the next run starts again.
        if (!still || still.objectKey !== cover.objectKey) return false;
        const others = await tx
          .delete(profileCoverRenditions)
          .where(
            and(
              eq(profileCoverRenditions.profileId, input.profileId),
              ne(profileCoverRenditions.version, input.version),
            ),
          )
          .returning({ objectKey: profileCoverRenditions.objectKey });
        stale.push(
          ...others.flatMap((r) => (r.objectKey ? [r.objectKey] : [])),
        );
        // Only rows of this version are left, so a shape present here is the cover's own.
        const present = new Set(
          (
            await tx
              .select({ shape: profileCoverRenditions.shape })
              .from(profileCoverRenditions)
              .where(eq(profileCoverRenditions.profileId, input.profileId))
          ).map((r) => r.shape),
        );
        const adding = sized.filter((r) => !present.has(r.shape));
        if (!adding.length) return false;
        await tx.insert(profileCoverRenditions).values(
          adding.map((r) => ({
            profileId: input.profileId,
            version: input.version,
            shape: r.shape,
            width: r.width,
            ...(r.objectKey
              ? { bytes: null, objectKey: r.objectKey }
              : { bytes: r.webp, objectKey: null }),
          })),
        );
        for (const r of adding) if (r.objectKey) kept.add(r.objectKey);
        return true;
      });
      await removeObjects(store, stale);
      await removeObjects(
        store,
        written.filter((key) => !kept.has(key)),
      );
      return added;
    } catch (error) {
      await removeObjects(store, written);
      throw error;
    }
  });
}
