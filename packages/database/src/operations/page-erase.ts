import { eq, sql } from 'drizzle-orm';
import type { Tx } from '../client.js';
import {
  campaigns,
  monthlyRecaps,
  profileAvatars,
  profileCovers,
  profiles,
  supporters,
} from '../schema.js';
import { balanceIn, collectMoneyHeld } from './balance.js';
import { OperationError, type OperationErrorCode } from './errors.js';
import { deleteCoverRenditions } from './page-images.js';
import { deleteStudioData } from './studio.js';

/**
 * What stops an account closing and a reset alike. First money that is theirs: HAS_BALANCE while
 * available, confirming, kept, on its way or refund held is above zero, or collectMoneyHeld (a
 * balance below zero, a debt, doesn't refuse). Then anything still moving through the page, in the
 * table's order (account reset spec §5.3), each with its own code; rows that are final never block.
 *
 * The caller holds the page's row lock, which conflicts with a new intent's `FOR KEY SHARE`.
 *
 * `moneyFollows` is a move to You collect, which takes what they can withdraw with it: that alone doesn't
 * refuse, but a debt does. Nor does a checkout page somebody opened and left: every page that is tipped has
 * some, and one paid later is booked to the old account (`bookOldAccountTip`).
 */
export async function refuseWhileMoneyIsTheirs(
  tx: Tx,
  profileId: string,
  options: { moneyFollows?: boolean } = {},
): Promise<void> {
  const moneyFollows = options.moneyFollows ?? false;
  const balance = await balanceIn(tx, profileId);
  if (moneyFollows && balance.availableMinor < 0n)
    throw new OperationError('BALANCE_BELOW_ZERO');
  if (
    (balance.availableMinor > 0n && !moneyFollows) ||
    balance.confirmingMinor > 0n ||
    // You collect: money TipMe still holds for them is theirs too.
    balance.keptMinor > 0n ||
    balance.onItsWayMinor > 0n ||
    balance.refundHeldMinor > 0n ||
    // Final review M1: or held for a dispute on their tips (a win gives it back to them).
    (await collectMoneyHeld(tx, profileId))
  )
    throw new OperationError('HAS_BALANCE');
  const moving = await tx.execute<{ code: OperationErrorCode | null }>(sql`
    SELECT CASE
      WHEN EXISTS (SELECT 1 FROM payment_attempts a JOIN payment_intents i ON i.id = a.intent_id
                    WHERE i.profile_id = ${profileId}
                      AND (a.status IN ('CREATED', 'STARTING', 'PENDING', 'UNKNOWN')
                           OR (a.status = 'INITIATED' AND NOT ${moneyFollows}::boolean)))
        THEN 'PAYMENT_IN_PROGRESS'
      WHEN EXISTS (SELECT 1 FROM payouts p
                    WHERE p.profile_id = ${profileId} AND p.status IN ('REQUESTED', 'PROCESSING'))
        THEN 'PAYOUT_IN_PROGRESS'
      -- gap, done and cancelled are final; review may still hold money on the account.
      WHEN EXISTS (SELECT 1 FROM share_transfers s
                    WHERE s.profile_id = ${profileId}
                      AND s.status IN ('waiting', 'out_sent', 'out_paid', 'in_sent', 'review'))
        THEN 'SHARE_IN_PROGRESS'
      WHEN EXISTS (SELECT 1 FROM pro_purchases u
                    WHERE u.profile_id = ${profileId}
                      AND u.status IN ('PENDING', 'COLLECTING', 'UNKNOWN', 'REVIEW'))
        THEN 'PRO_PAYMENT_IN_PROGRESS'
      WHEN EXISTS (SELECT 1 FROM collect_transfers c
                    WHERE c.profile_id = ${profileId} AND c.status IN ('sent', 'unknown', 'review'))
        THEN 'HAS_BALANCE'
      WHEN EXISTS (SELECT 1 FROM tip_refunds r JOIN tips t ON t.id = r.tip_id
                    WHERE t.profile_id = ${profileId}
                      AND r.status IN ('REQUESTED', 'PROCESSING', 'UNKNOWN'))
        THEN 'HAS_BALANCE'
    END AS code`);
  const code = moving.rows[0]?.code;
  if (code) throw new OperationError(code);
}

/**
 * Clears role, bio, craft, note, avatar_path, every cover_* column, links ([]), socials ({}),
 * thanks_line/style (null), thanks_signed (false); deletes supporters, tip_campaigns of the page's
 * campaigns, tip_link_tags and tip_measures of the page's tips, campaigns, monthly_recaps, profile_avatars, cover renditions, profile_covers and
 * Studio data. Returns the object keys to remove after commit. Never touches handle,
 * display_name, page_state or anything outside page content.
 *
 * The caller holds the page's row lock. Tips and money records stay: they reference ids only.
 */
export async function erasePageContent(
  tx: Tx,
  input: { profileId: string; now: Date },
): Promise<string[]> {
  const { profileId } = input;
  const photoKeys: string[] = [];
  await tx
    .update(profiles)
    .set({
      role: null,
      bio: null,
      craft: null,
      note: null,
      avatarPath: null,
      coverDesign: null,
      coverColour: null,
      coverAnimation: null,
      coverMotion: null,
      coverPath: null,
      socials: {},
      links: [],
      thanksLine: null,
      thanksStyle: null,
      thanksSigned: false,
    })
    .where(eq(profiles.id, profileId));
  // Opted-in supporters of this page go with it (their tip links cascade); the tips stay.
  await tx.delete(supporters).where(eq(supporters.profileId, profileId));
  // Pro insights: campaign names and recaps are the person's own; the tips stay.
  await tx.execute(
    sql`DELETE FROM tip_campaigns WHERE campaign_id IN (SELECT id FROM campaigns WHERE profile_id = ${profileId})`,
  );
  // Link source tags (public API step 7) are the person's own labels too; the tips stay.
  await tx.execute(
    sql`DELETE FROM tip_link_tags WHERE tip_id IN (SELECT id FROM tips WHERE profile_id = ${profileId})`,
  );
  // Measurement beside this page's tips goes with the page; the tips stay.
  await tx.execute(
    sql`DELETE FROM tip_measures WHERE tip_id IN (SELECT id FROM tips WHERE profile_id = ${profileId})`,
  );
  await tx.delete(campaigns).where(eq(campaigns.profileId, profileId));
  await tx.delete(monthlyRecaps).where(eq(monthlyRecaps.profileId, profileId));
  // The photo is personal data too: its bytes go with the page (PR-013).
  await tx
    .delete(profileAvatars)
    .where(eq(profileAvatars.profileId, profileId))
    .returning({ objectKey: profileAvatars.objectKey })
    .then((removed) => {
      for (const r of removed) if (r.objectKey) photoKeys.push(r.objectKey);
    });
  photoKeys.push(...(await deleteCoverRenditions(tx, profileId)));
  await tx
    .delete(profileCovers)
    .where(eq(profileCovers.profileId, profileId))
    .returning({ objectKey: profileCovers.objectKey })
    .then((removed) => {
      for (const r of removed) if (r.objectKey) photoKeys.push(r.objectKey);
    });
  // Page Studio: the designs and their photos are the person's own too.
  photoKeys.push(...(await deleteStudioData(tx, profileId)));
  return photoKeys;
}
