import type { NotificationView } from '@tipme/contracts';
import { nairaText, withdrawalMinimumMinor } from '@tipme/domain';
import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import type { Database } from '../client.js';
import {
  notifications,
  paymentIntents,
  profiles,
  tipQuotes,
  tips,
  users,
} from '../schema.js';
import { guarded } from './errors.js';
import { newId } from './ids.js';
import { enqueueMail, type MailSealing } from './mail-queue.js';
import { alertPhones } from './phone-alerts.js';

/**
 * Tells the recipient about a confirmed tip: an in-app notification, and an email in the pretend
 * mailbox when they have a verified address. Once per tip, however often the event arrives.
 * Only ever called for verified tips (the `tip.succeeded` outbox event).
 */
export function notifyTipSucceeded(
  db: Database,
  input: {
    sealing: MailSealing;
    tipId: string;
    profileId: string;
    now?: Date;
    /** True while payments are pretend (the mock provider), so the email says so. */
    pretendPayment?: boolean;
  },
): Promise<'created' | 'duplicate' | 'skipped'> {
  return guarded(() =>
    db.transaction(async (tx) => {
      const [row] = await tx
        .select({
          status: tips.status,
          label: tips.payerDisplayLabel,
          net: tipQuotes.recipientNetMinor,
          userId: profiles.userId,
          displayName: profiles.displayName,
          email: users.email,
          emailVerifiedAt: users.emailVerifiedAt,
          wantsEmail: profiles.notifyTipEmails,
          // You collect with no bank saved: the email asks for it. A bank in review or usable
          // counts as saved, as collectBankView reads it (not a refused or replaced one); so does
          // being verified. Any provider's, as no provider is known here.
          needsBank: sql<boolean>`${profiles.collectionMode} = 'collect'
            and ${profiles.collectVerifiedAt} is null
            and not exists (select 1 from payout_destinations d where d.profile_id = ${profiles.id}
              and d.replaced_at is null and d.status in ('usable', 'pending_review'))`,
          // Whether the tip has a note the recipient can read (not hidden or reported), as the
          // dashboard counts it. Only a yes or no: the note's words never leave tip_messages.
          hasNote: sql<boolean>`exists (select 1 from tip_messages m where m.tip_id = ${tips.id}
            and not exists (select 1 from message_flags f where f.tip_id = ${tips.id}))`,
        })
        .from(tips)
        .innerJoin(paymentIntents, eq(paymentIntents.id, tips.intentId))
        .innerJoin(tipQuotes, eq(tipQuotes.id, paymentIntents.quoteId))
        .innerJoin(profiles, eq(profiles.id, tips.profileId))
        .leftJoin(users, eq(users.id, profiles.userId))
        .where(
          and(eq(tips.id, input.tipId), eq(tips.profileId, input.profileId)),
        );
      if (!row || row.status !== 'SUCCEEDED' || !row.userId)
        return 'skipped' as const;
      const inserted = await tx
        .insert(notifications)
        .values({
          id: newId(),
          userId: row.userId,
          kind: 'tip',
          tipId: input.tipId,
          title: 'You got a tip',
          // ₦1,900, kobo only when there are some: the way money is written on every page (UI-03).
          body: `${nairaText(row.net)} from ${row.label ?? 'Anonymous'}`,
          ...(input.now ? { createdAt: input.now } : {}),
        })
        .onConflictDoNothing()
        .returning({ id: notifications.id });
      if (inserted.length === 0) return 'duplicate' as const;
      await alertPhones(tx, {
        userId: row.userId,
        kind: 'tips',
        key: `tip.${input.tipId}`,
        event: { kind: 'tip', netMinor: row.net, from: row.label },
        href: `/dashboard/tips/${input.tipId}`,
      });
      // The in-app notice always goes; the email only if the recipient wants tip emails (PR-013).
      if (row.email && row.emailVerifiedAt && row.wantsEmail) {
        await enqueueMail(tx, input.sealing, {
          type: 'tip_received',
          to: row.email,
          userId: row.userId,
          data: {
            firstName: row.displayName.split(/\s+/)[0] || row.displayName,
            netMinor: row.net.toString(),
            supporterLabel: row.label,
            pretendPayment: input.pretendPayment ?? false,
            hasNote: row.hasNote,
            minWithdrawalMinor: withdrawalMinimumMinor().toString(),
            // Sent only when true, so every other tip email is queued exactly as before.
            ...(row.needsBank ? { addBank: true } : {}),
          },
          dedupeKey: `tip_received.${input.tipId}`,
          ...(input.now ? { now: input.now } : {}),
        });
      }
      return 'created' as const;
    }),
  );
}

export function listNotifications(
  db: Database,
  userId: string,
  { unreadOnly = false }: { unreadOnly?: boolean },
): Promise<NotificationView[]> {
  return guarded(async () => {
    const rows = await db
      .select()
      .from(notifications)
      .where(
        and(
          eq(notifications.userId, userId),
          ...(unreadOnly ? [isNull(notifications.readAt)] : []),
        ),
      )
      .orderBy(desc(notifications.createdAt))
      .limit(50);
    return rows.map((row) => ({
      id: row.id,
      kind: row.kind,
      tipId: row.tipId,
      momentId: row.momentId,
      reportId: row.reportId,
      invitationId: row.invitationId,
      givingOrganisationId: row.givingOrganisationId,
      businessId: row.businessId,
      title: row.title,
      body: row.body,
      read: row.readAt !== null,
      createdAt: row.createdAt.toISOString(),
    }));
  });
}

/** Marks the user's own notifications read; ids belonging to anyone else are ignored. */
export function markRead(
  db: Database,
  userId: string,
  ids: string[],
): Promise<void> {
  const valid = ids.filter((id) => /^[0-9a-f-]{36}$/.test(id)).slice(0, 100);
  if (valid.length === 0) return Promise.resolve();
  return guarded(async () => {
    await db
      .update(notifications)
      .set({ readAt: new Date() })
      .where(
        and(
          eq(notifications.userId, userId),
          inArray(notifications.id, valid),
          isNull(notifications.readAt),
        ),
      );
  });
}
