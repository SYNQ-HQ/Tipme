import { and, desc, eq, isNotNull, isNull } from 'drizzle-orm';
import type { Tx } from '../client.js';
import { businesses, businessManagers, profiles } from '../schema.js';
import { mailOwner } from './account-mail.js';
import type { MailSealing } from './mail-queue.js';

// Owner-change emails (owner, 14 Nov 2026): every owner of a business hears when its owners change,
// when an owner is invited (25 Dec 2026), or when one asks to remove another and is refused, the
// person the change is about and the person who asked included. Queued in the caller's transaction,
// so they exist only if it commits.

export type OwnerChange =
  'removal_blocked' | 'removed_by_tipme' | 'stepped_down' | 'joined';

/**
 * An owner's name in the order the Managers list uses (`listManagers`): their page's name or handle,
 * else the name they gave this business when they signed it up with no page, also after their seat has
 * ended. With none of those, `otherwise`, then plain words.
 */
async function shownName(
  tx: Tx,
  businessId: string,
  userId: string,
  otherwise?: string,
): Promise<string> {
  const [page] = await tx
    .select({ displayName: profiles.displayName, handle: profiles.handle })
    .from(profiles)
    .where(eq(profiles.userId, userId));
  if (page?.displayName) return page.displayName;
  if (page?.handle) return `@${page.handle}`;
  const [seat] = await tx
    .select({ shownName: businessManagers.shownName })
    .from(businessManagers)
    .where(
      and(
        eq(businessManagers.businessId, businessId),
        eq(businessManagers.userId, userId),
        isNotNull(businessManagers.shownName),
      ),
    )
    .orderBy(desc(businessManagers.createdAt))
    .limit(1);
  return seat?.shownName || otherwise || 'A TipMe user';
}

export async function mailOwnerChange(
  tx: Tx,
  sealing: MailSealing,
  input: {
    businessId: string;
    /** Who asked, for a refused removal or an invitation. */
    actorUserId?: string;
    /** Makes each email's dedupe key: one per event and person. */
    eventId: string;
    now: Date;
  } & (
    | {
        change: OwnerChange;
        /** The owner the change is about. */
        ownerUserId: string;
        /** Their name when they have none: for someone joining, the invited address, partly hidden. */
        otherwise?: string;
      }
    | {
        change: 'invited';
        /** Who was invited, as the owners may see them, or null for a link; their own email tells them. */
        invitee: string | null;
        actorUserId: string;
      }
  ),
): Promise<void> {
  const [business] = await tx
    .select({ name: businesses.name })
    .from(businesses)
    .where(eq(businesses.id, input.businessId));
  if (!business) return;
  const owners = await tx
    .select({ userId: businessManagers.userId })
    .from(businessManagers)
    .where(
      and(
        eq(businessManagers.businessId, input.businessId),
        eq(businessManagers.role, 'owner'),
        isNull(businessManagers.removedAt),
      ),
    );
  const recipients = new Set([
    ...owners.map((owner) => owner.userId),
    ...(input.change === 'invited' ? [] : [input.ownerUserId]),
    ...(input.actorUserId ? [input.actorUserId] : []),
  ]);
  const ownerName =
    input.change === 'invited'
      ? input.invitee
      : await shownName(
          tx,
          input.businessId,
          input.ownerUserId,
          input.otherwise,
        );
  const actorName =
    (input.change === 'removal_blocked' || input.change === 'invited') &&
    input.actorUserId
      ? await shownName(tx, input.businessId, input.actorUserId)
      : undefined;
  for (const userId of [...recipients].sort())
    await mailOwner(tx, sealing, {
      userId,
      type: 'business_owner_change',
      data: {
        change: input.change,
        businessName: business.name,
        ...(ownerName ? { ownerName } : {}),
        ...(actorName ? { actorName } : {}),
        you:
          actorName && userId === input.actorUserId
            ? 'actor'
            : input.change !== 'invited' && userId === input.ownerUserId
              ? 'owner'
              : 'other',
      },
      dedupeKey: `business_owner_change.${input.change}.${input.eventId}.${userId}`,
      now: input.now,
    });
}
