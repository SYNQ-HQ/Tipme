import {
  coverChoiceNeedsPro,
  defaultStudioDocument,
  studioCoverFileName,
  type CoverDesignChoice,
  type MyStudio,
} from '@tipme/contracts';
import { and, eq, sql } from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import type { PhotoStore } from '../photo-store.js';
import {
  pageStudios,
  profileCovers,
  profiles,
  studioDraftCoverRenditions,
  studioDraftCovers,
} from '../schema.js';
import {
  coverChoiceOf,
  storeCoverFiles,
  type CoverRenditionBytes,
} from './covers.js';
import { guarded, OperationError } from './errors.js';
import {
  dropDraftCover,
  lockLivePage,
  myPageId,
  nextCoverVersion,
  removeObjects,
} from './page-images.js';
import { getMyStudio } from './studio.js';

// The cover chosen in Page Studio (spec 2026-12-07-studio-cover-upload §4.1): a draft until
// Publish. Stored as the live cover is, by the same code: objects written before their rows and
// removed after the change commits. Every write takes the page's lock, which publish, Settings'
// cover upload and account deletion take too, so they happen one at a time. Nothing here is ever
// served publicly, revalidated or announced: the live page has not changed.

/**
 * A page that has never used Studio gets its Studio row here, with the default draft at rev 0, so
 * a cover alone can be published (`publishStudio` needs the row and its rev). Rev 0 is what the
 * editor already holds for a page without a row, so no open tab goes stale.
 */
async function ensureStudioRow(tx: Tx, profileId: string) {
  await tx
    .insert(pageStudios)
    .values({ profileId, draft: defaultStudioDocument(), rev: 0 })
    .onConflictDoNothing();
}

/**
 * Makes an already re-encoded cover (the band and its renditions, as `setCover` takes them) the
 * page's draft cover: `replace`, at a new version, framed or not. The previous draft's files go
 * after the commit. The live cover is untouched. Also returns the page's id, for the caller's
 * logs only: it is not part of `MyStudio` and never goes to the client.
 */
export function setStudioDraftCover(
  db: Database,
  userId: string,
  input: {
    band: Buffer;
    renditions: CoverRenditionBytes[];
    phoneFramed: boolean;
  },
  store?: PhotoStore,
): Promise<{ studio: MyStudio; profileId: string }> {
  return guarded(async () => {
    const profileId = await myPageId(db, userId);
    // Uploaded first: if this fails, nothing in the database changed.
    const files = await storeCoverFiles(
      store,
      profileId,
      input.band,
      input.renditions,
    );
    let previous: string[] = [];
    try {
      await db.transaction(async (tx) => {
        await lockLivePage(tx, profileId);
        await ensureStudioRow(tx, profileId);
        previous = await dropDraftCover(tx, profileId);
        // Under the page's lock, from the page's counter: two uploads at once get two versions,
        // and the later one is the draft.
        const version = await nextCoverVersion(tx, profileId);
        await tx.insert(studioDraftCovers).values({
          profileId,
          action: 'replace',
          version,
          bytes: files.cover.bytes,
          objectKey: files.cover.objectKey,
          phoneFramed: input.phoneFramed,
          // The moment of the write under the lock, not the transaction's start: a Settings
          // upload that waited on this one is dated after it (`MyStudio.liveCoverChangedAt`).
          createdAt: sql`clock_timestamp()`,
        });
        if (files.renditions.length)
          await tx.insert(studioDraftCoverRenditions).values(
            files.renditions.map((r) => ({
              profileId,
              version,
              shape: r.shape,
              width: r.width,
              bytes: r.bytes,
              objectKey: r.objectKey,
            })),
          );
      });
    } catch (error) {
      await removeObjects(store, files.written);
      throw error;
    }
    await removeObjects(store, previous);
    return { studio: await getMyStudio(db, userId), profileId };
  });
}

/**
 * Records that Publish removes the cover photo (`remove`), dropping any draft photo. When the live
 * page has no photo there is nothing to remove, so the draft cover is simply forgotten.
 */
export function markStudioCoverRemoval(
  db: Database,
  userId: string,
  store?: PhotoStore,
): Promise<MyStudio> {
  return guarded(async () => {
    const profileId = await myPageId(db, userId);
    const keys = await db.transaction(async (tx) => {
      await lockLivePage(tx, profileId);
      const dropped = await dropDraftCover(tx, profileId);
      const [live] = await tx
        .select({ profileId: profileCovers.profileId })
        .from(profileCovers)
        .where(eq(profileCovers.profileId, profileId));
      if (live) {
        await ensureStudioRow(tx, profileId);
        await tx.insert(studioDraftCovers).values({
          profileId,
          action: 'remove',
          createdAt: sql`clock_timestamp()`,
        });
      }
      return dropped;
    });
    await removeObjects(store, keys);
    return getMyStudio(db, userId);
  });
}

/**
 * One of TipMe's own covers becomes the draft (owner, 24 Dec 2026), dropping any draft photo:
 * Publish puts it on the page and removes the live photo. Already checked against the catalogue by
 * `coverDesignChoiceSchema`. A Pro-only choice is refused for a page that is not Pro; the plan is
 * read under the page's lock, which a plan change takes too. Choosing what the page already shows
 * leaves nothing to publish, so the draft cover is simply forgotten.
 */
export function setStudioDraftCoverDesign(
  db: Database,
  userId: string,
  choice: CoverDesignChoice,
  store?: PhotoStore,
): Promise<MyStudio> {
  return guarded(async () => {
    const profileId = await myPageId(db, userId);
    const next = coverChoiceOf(choice);
    const keys = await db.transaction(async (tx) => {
      await lockLivePage(tx, profileId);
      const [live] = await tx
        .select({
          plan: profiles.plan,
          coverPath: profiles.coverPath,
          design: profiles.coverDesign,
          colour: profiles.coverColour,
          animation: profiles.coverAnimation,
          motion: profiles.coverMotion,
        })
        .from(profiles)
        .where(eq(profiles.id, profileId));
      if (coverChoiceNeedsPro(choice) && live?.plan !== 'pro')
        throw new OperationError('COVER_DESIGN_PRO_REQUIRED');
      const dropped = await dropDraftCover(tx, profileId);
      const shown =
        live !== undefined &&
        live.coverPath === null &&
        live.design === next.design &&
        live.colour === next.colour &&
        live.animation === next.animation &&
        live.motion === next.motion;
      if (!shown) {
        await ensureStudioRow(tx, profileId);
        await tx.insert(studioDraftCovers).values({
          profileId,
          action: 'design',
          ...next,
          createdAt: sql`clock_timestamp()`,
        });
      }
      return dropped;
    });
    await removeObjects(store, keys);
    return getMyStudio(db, userId);
  });
}

/** Forgets the draft cover ("Keep my live cover"): Publish leaves the live cover as it is. */
export function forgetStudioDraftCover(
  db: Database,
  userId: string,
  store?: PhotoStore,
): Promise<MyStudio> {
  return guarded(async () => {
    const profileId = await myPageId(db, userId);
    const keys = await db.transaction(async (tx) => {
      await lockLivePage(tx, profileId);
      return dropDraftCover(tx, profileId);
    });
    await removeObjects(store, keys);
    return getMyStudio(db, userId);
  });
}

/**
 * One file of the owner's own draft cover (`STUDIO_COVER_FILES`), for the editor's preview: only
 * the current version, only their own page, whatever the page's state. Null otherwise. Never
 * public: the API serves it to the signed-in owner only, uncached.
 */
export function myStudioDraftCoverFile(
  db: Database,
  userId: string,
  input: { version: number; file: string },
  store?: PhotoStore,
): Promise<{ bytes: Buffer; type: 'image/webp' } | null> {
  return guarded(async () => {
    const name = studioCoverFileName(input.file);
    // A version Postgres's integer can't hold is no version at all, not an error.
    if (
      !name ||
      !Number.isInteger(input.version) ||
      input.version < 1 ||
      input.version > 2_147_483_647
    )
      return null;
    const profileId = await myPageId(db, userId);
    const current = and(
      eq(studioDraftCovers.profileId, profileId),
      eq(studioDraftCovers.action, 'replace'),
      eq(studioDraftCovers.version, input.version),
    );
    const [row] =
      name.shape === 'band'
        ? await db
            .select({
              bytes: studioDraftCovers.bytes,
              objectKey: studioDraftCovers.objectKey,
            })
            .from(studioDraftCovers)
            .where(current)
        : await db
            .select({
              bytes: studioDraftCoverRenditions.bytes,
              objectKey: studioDraftCoverRenditions.objectKey,
            })
            .from(studioDraftCoverRenditions)
            .innerJoin(
              studioDraftCovers,
              and(
                eq(
                  studioDraftCovers.profileId,
                  studioDraftCoverRenditions.profileId,
                ),
                eq(
                  studioDraftCovers.version,
                  studioDraftCoverRenditions.version,
                ),
              ),
            )
            .where(
              and(
                current,
                eq(studioDraftCoverRenditions.shape, name.shape),
                eq(studioDraftCoverRenditions.width, name.width),
              ),
            );
    if (!row) return null;
    const bytes =
      row.bytes ??
      (row.objectKey && store ? await store.get(row.objectKey) : null);
    return bytes ? { bytes, type: 'image/webp' } : null;
  });
}
