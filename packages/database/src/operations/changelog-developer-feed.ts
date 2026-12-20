import { createHash } from 'node:crypto';
import {
  DEVELOPER_FEED_LIMIT,
  type DeveloperFeed,
  type DeveloperFeedEntry,
} from '@tipme/contracts';
import { and, desc, isNotNull, isNull } from 'drizzle-orm';
import type { Database } from '../client.js';
import { changelogEntries } from '../schema.js';
import { guarded } from './errors.js';
import { featureOn } from './feature-switches.js';

/*
 * The developer What's new feed (public API step 13): what docs.usetipme.xyz/whats-new is built
 * from. Only the published copy of a developer note, only once production runs the change
 * (live_at), never a withdrawn entry. Numbers, the live time and the note: no staff text, no names.
 */

/** Approved, live, not-withdrawn developer notes, newest live first (then highest number). */
export function developerFeed(
  db: Database,
  { limit = DEVELOPER_FEED_LIMIT }: { limit?: number } = {},
): Promise<DeveloperFeedEntry[]> {
  const e = changelogEntries;
  return guarded(async () => {
    const rows = await db
      .select({
        number: e.prNumber,
        liveAt: e.liveAt,
        text: e.publishedDeveloperText,
      })
      .from(e)
      .where(
        and(
          isNotNull(e.publishedDeveloperText),
          isNotNull(e.liveAt),
          isNull(e.withdrawnAt),
        ),
      )
      .orderBy(desc(e.liveAt), desc(e.prNumber))
      .limit(Math.min(Math.max(1, Math.trunc(limit)), DEVELOPER_FEED_LIMIT));
    return rows.map((row) => ({
      number: row.number,
      liveAt: row.liveAt!.toISOString(),
      text: row.text!,
    }));
  });
}

/**
 * The SHA-256 hex of the developer_api switch and the entries, as JSON: the docs compare it to tell
 * when to rebuild. The switch is in it because the page's "not open yet" line follows it (review
 * round 1, m2): opening the API makes the next hourly check rebuild.
 */
export function developerFeedVersion(
  entries: DeveloperFeedEntry[],
  apiOpen: boolean,
): string {
  return createHash('sha256')
    .update(JSON.stringify({ apiOpen, entries }))
    .digest('hex');
}

/** The feed as the route answers it. */
export async function developerFeedAnswer(
  db: Database,
): Promise<DeveloperFeed> {
  const [entries, apiOpen] = await Promise.all([
    developerFeed(db),
    featureOn(db, 'developer_api'),
  ]);
  return { entries, version: developerFeedVersion(entries, apiOpen) };
}
