import { eq, inArray } from 'drizzle-orm';
import { tipLinkTag } from '@tipme/contracts';
import type { Database, Tx } from '../client.js';
import { tipLinkTags } from '../schema.js';

/*
 * A tip link's source tag (`?src=`, public API step 7), kept beside the tip as tip_campaigns is.
 * Shown to the page owner only: Tips, the CSV export, the public API's tip and webhook bodies.
 */

/** Records the tag of a new tip, in the tip's own transaction. A malformed tag records nothing. */
export async function recordTipLinkTag(
  tx: Tx,
  input: { tipId: string; tag: string | undefined },
): Promise<void> {
  const tag = tipLinkTag(input.tag);
  if (tag)
    await tx
      .insert(tipLinkTags)
      .values({ tipId: input.tipId, tag })
      .onConflictDoNothing();
}

/** The tags of these tips, by tip id; a tip without one is absent. */
export async function tipLinkTagsOf(
  db: Database | Tx,
  tipIds: string[],
): Promise<Map<string, string>> {
  const ids = [...new Set(tipIds)];
  const out = new Map<string, string>();
  if (ids.length === 0) return out;
  for (const row of await db
    .select({ tipId: tipLinkTags.tipId, tag: tipLinkTags.tag })
    .from(tipLinkTags)
    .where(
      ids.length === 1
        ? eq(tipLinkTags.tipId, ids[0]!)
        : inArray(tipLinkTags.tipId, ids),
    ))
    out.set(row.tipId, row.tag);
  return out;
}
