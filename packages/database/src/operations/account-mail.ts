import {
  DISPUTE_HOLD_EVENT,
  FEATURE_SWITCH_CATALOGUE,
  isFeatureSwitch,
  PAYOUT_DESTINATION_REJECTED_EVENT,
  SERIOUS_ACTION_WORDS,
  type SeriousAction,
} from '@tipme/contracts';
import { eq, and, inArray, isNotNull, isNull } from 'drizzle-orm';
import {
  approvalRequests,
  businesses,
  businessManagers,
  oauthApps,
  paymentAttempts,
  payouts,
  profiles,
  staff,
  tips,
  users,
} from '../schema.js';
import type { Database, Tx } from '../client.js';
import { maskEmail } from './email-address.js';
import { guarded } from './errors.js';
import { enqueueMail, type MailSealing } from './mail-queue.js';
import { qualifiedApprovers } from './serious-actions.js';
import { personOf } from './owner.js';
import { alertPhones } from './phone-alerts.js';
import { tellOrganisationWithdrawalOutcome } from './giving-withdraw-notices.js';

type Owner = { userId: string } | { profileId: string };

/**
 * Queues an email to an account's verified address, in the caller's transaction, so it exists only
 * if the operation does. An account with no verified address simply gets no email: null. Otherwise
 * the queued message's id (the existing one when the dedupe key was used before), and whether this
 * call queued it.
 */
export async function mailOwner(
  tx: Tx | Database,
  sealing: MailSealing,
  input: Owner & {
    type: string;
    data: Record<string, unknown>;
    dedupeKey: string;
    now?: Date;
    /** After this the message is no longer worth sending (a link that has lapsed). */
    expiresAt?: Date;
  },
): Promise<{ id: string; created: boolean } | null> {
  const [owner] =
    'userId' in input
      ? await tx
          .select({ userId: users.id, email: users.email })
          .from(users)
          .where(
            and(
              eq(users.id, input.userId),
              isNotNull(users.emailVerifiedAt),
              isNull(users.deletedAt),
            ),
          )
      : await tx
          .select({ userId: users.id, email: users.email })
          .from(profiles)
          .innerJoin(users, eq(users.id, profiles.userId))
          .where(
            and(
              eq(profiles.id, input.profileId),
              isNotNull(users.emailVerifiedAt),
              isNull(users.deletedAt),
            ),
          );
  if (!owner?.email) return null;
  const { id, created } = await enqueueMail(tx as Tx, sealing, {
    type: input.type,
    to: owner.email,
    userId: owner.userId,
    data: input.data,
    dedupeKey: input.dedupeKey,
    ...(input.now ? { now: input.now } : {}),
    ...(input.expiresAt ? { expiresAt: input.expiresAt } : {}),
  });
  return { id, created };
}

/** The greeting a mail about the page uses, as the bank-name mails write it. */
const firstNameOf = (displayName: string) =>
  displayName.split(/\s+/)[0] || displayName || 'there';

const UUID = /^[0-9a-f-]{36}$/;
const idOf = (value: unknown) =>
  typeof value === 'string' && UUID.test(value) ? value : null;

const verifiedOwners = (db: Database) =>
  db
    .select({ userId: users.id, email: users.email })
    .from(staff)
    .innerJoin(users, eq(users.id, staff.userId))
    .where(
      and(
        eq(staff.roleId, 'owner'),
        isNull(staff.revokedAt),
        isNotNull(users.emailVerifiedAt),
        isNull(users.deletedAt),
      ),
    );

/**
 * Emails caused by outbox events. The outbox row commits with the operation, so these can't exist
 * without it, and each dedupe key makes a repeated delivery a no-op.
 */
/** Every owner hears, the person who acted included: it may not have been them at the keyboard. */
const actionWords = (action: string) =>
  SERIOUS_ACTION_WORDS[action as SeriousAction] ?? action;

/** Every owner hears: the webhook may not be set, and one person lifted a freeze. */
async function mailOwnersFreezeReleased(
  db: Database,
  sealing: MailSealing,
  payload: Record<string, unknown>,
  dedupeKey?: string,
): Promise<void> {
  const actorId = idOf(payload['requestedBy']);
  if (!actorId || !dedupeKey) return;
  const [actor] = await db
    .select({ email: users.email })
    .from(users)
    .where(eq(users.id, actorId));
  for (const owner of await verifiedOwners(db))
    if (owner.email)
      await enqueueMail(db, sealing, {
        type: 'staff_freeze_released',
        to: owner.email,
        userId: owner.userId,
        data: {
          personHint: actor?.email ? maskEmail(actor.email) : 'A staff member',
          stillHeld: payload['outcome'] === 'still_held',
        },
        dedupeKey: `staff_freeze_released.${dedupeKey}.${owner.userId}`,
      });
}

/** A switch closed by one person (live payments): its label, when, and the Why, for the email. */
function closedAloneWords(payload: Record<string, unknown>): {
  closedAlone?: string;
  why?: string;
  at?: string;
} {
  const key = payload['closedAlone'];
  if (typeof key !== 'string' || !isFeatureSwitch(key)) return {};
  const why = payload['why'];
  const at = payload['at'];
  return {
    closedAlone: FEATURE_SWITCH_CATALOGUE[key].label,
    ...(typeof why === 'string' && why.length > 0
      ? { why: why.slice(0, 500) }
      : {}),
    ...(typeof at === 'string' && !Number.isNaN(Date.parse(at))
      ? { at: new Date(at).toISOString() }
      : {}),
  };
}

async function mailOwnersActedAlone(
  db: Database,
  sealing: MailSealing,
  payload: Record<string, unknown>,
  dedupeKey?: string,
): Promise<void> {
  const actorId = idOf(payload['requestedBy']);
  const action = payload['action'];
  if (!actorId || typeof action !== 'string' || !dedupeKey) return;
  const [actor] = await db
    .select({ email: users.email })
    .from(users)
    .where(eq(users.id, actorId));
  for (const owner of await verifiedOwners(db))
    if (owner.email)
      await enqueueMail(db, sealing, {
        type: 'staff_acted_alone',
        to: owner.email,
        userId: owner.userId,
        data: {
          personHint: actor?.email ? maskEmail(actor.email) : 'A staff member',
          action: actionWords(action),
          ...closedAloneWords(payload),
        },
        // A retried event sends nothing twice; each action is its own event.
        dedupeKey: `staff_acted_alone.${dedupeKey}.${owner.userId}`,
      });
}

/** Everyone who could decide it, while it can still be decided; never the person who asked. */
async function mailApprovalPending(
  db: Database,
  sealing: MailSealing,
  payload: Record<string, unknown>,
  dedupeKey?: string,
): Promise<void> {
  const requestId = idOf(payload['requestId']);
  if (!requestId || !dedupeKey) return;
  const [request] = await db
    .select({
      action: approvalRequests.action,
      payload: approvalRequests.payload,
      permission: approvalRequests.permission,
      requestedBy: approvalRequests.requestedBy,
      status: approvalRequests.status,
    })
    .from(approvalRequests)
    .where(eq(approvalRequests.id, requestId));
  if (request?.status !== 'pending') return;
  const [asker] = await db
    .select({ email: users.email })
    .from(users)
    .where(eq(users.id, request.requestedBy));
  const able = await qualifiedApprovers(db, {
    permission: request.permission,
    requesterId: request.requestedBy,
    action: request.action,
    payload: request.payload,
  });
  if (able.length === 0) return;
  const recipients = await db
    .select({ userId: users.id, email: users.email })
    .from(users)
    .where(
      and(
        inArray(users.id, able),
        isNotNull(users.emailVerifiedAt),
        isNull(users.deletedAt),
      ),
    );
  for (const recipient of recipients)
    if (recipient.email)
      await enqueueMail(db, sealing, {
        type: 'staff_approval_pending',
        to: recipient.email,
        userId: recipient.userId,
        data: {
          personHint: asker?.email ? maskEmail(asker.email) : 'A staff member',
          action: actionWords(request.action),
        },
        dedupeKey: `staff_approval_pending.${dedupeKey}.${recipient.userId}`,
      });
}

/** Every owner hears, as with acting alone. */
async function mailLastApproverRemoved(
  db: Database,
  sealing: MailSealing,
  payload: Record<string, unknown>,
  dedupeKey?: string,
): Promise<void> {
  const permissions = payload['permissions'];
  if (typeof permissions !== 'string' || !dedupeKey) return;
  const actorId = idOf(payload['requestedBy']);
  const [actor] = actorId
    ? await db
        .select({ email: users.email })
        .from(users)
        .where(eq(users.id, actorId))
    : [];
  for (const owner of await verifiedOwners(db))
    if (owner.email)
      await enqueueMail(db, sealing, {
        type: 'staff_last_approver_removed',
        to: owner.email,
        userId: owner.userId,
        data: {
          personHint: actor?.email
            ? maskEmail(actor.email)
            : actorId
              ? 'A staff member'
              : 'the server command',
          permissions,
        },
        dedupeKey: `staff_last_approver_removed.${dedupeKey}.${owner.userId}`,
      });
}

export function mailForDomainEvent(
  db: Database,
  sealing: MailSealing,
  name: string,
  data: unknown,
  dedupeKey?: string,
): Promise<void> {
  const payload = (data ?? {}) as Record<string, unknown>;
  return guarded(async () => {
    if (name === 'ops.acted_alone') {
      await mailOwnersActedAlone(db, sealing, payload, dedupeKey);
      return;
    }
    if (name === 'ops.freeze_released') {
      await mailOwnersFreezeReleased(db, sealing, payload, dedupeKey);
      return;
    }
    if (name === 'ops.approval_pending') {
      await mailApprovalPending(db, sealing, payload, dedupeKey);
      return;
    }
    if (name === 'ops.approval_ran' || name === 'ops.approval_closed') {
      if (payload['quiet'] === 'yes') return;
      const userId = idOf(payload['requestedBy']);
      const action = payload['action'];
      const outcome =
        name === 'ops.approval_ran' ? 'approved' : payload['outcome'];
      if (!userId || typeof action !== 'string' || !dedupeKey) return;
      await mailOwner(db, sealing, {
        userId,
        type: 'staff_approval_outcome',
        data: { action: actionWords(action), outcome },
        dedupeKey: `staff_approval_outcome.${dedupeKey}`,
      });
      return;
    }
    if (name === 'ops.last_approver_removed') {
      await mailLastApproverRemoved(db, sealing, payload, dedupeKey);
      return;
    }
    if (name === 'payout.paid' || name === 'payout.failed') {
      const payoutId = idOf(payload['payoutId']);
      if (!payoutId) return;
      const [payout] = await db
        .select({
          profileId: payouts.profileId,
          businessId: payouts.businessId,
          amount: payouts.amountMinor,
          groupId: payouts.withdrawalGroupId,
          organisationId: payouts.organisationId,
          oauthAppId: payouts.oauthAppId,
        })
        .from(payouts)
        .where(eq(payouts.id, payoutId));
      if (!payout) return;
      // Public API step 9 (review I-5): an app's App earnings withdrawal tells the app's owner (also
      // after the app is deleted: the money was theirs). Never split into parts.
      if (payout.oauthAppId !== null) {
        const [app] = await db
          .select({ ownerUserId: oauthApps.ownerUserId, name: oauthApps.name })
          .from(oauthApps)
          .where(eq(oauthApps.id, payout.oauthAppId));
        if (!app) return;
        const type =
          name === 'payout.paid' ? 'withdrawal_paid' : 'withdrawal_failed';
        await mailOwner(db, sealing, {
          userId: app.ownerUserId,
          type,
          data: { amountMinor: payout.amount.toString() },
          dedupeKey: `${type}.${payoutId}`,
        });
        await alertPhones(db, {
          userId: app.ownerUserId,
          kind: 'withdrawals',
          key: `${type}.${payoutId}`,
          event: { kind: type, amountMinor: payout.amount, whose: app.name },
          href: '/dashboard/developers/apps',
        });
        return;
      }
      // An organisation's withdrawal tells its owner and the admin who asked, not a person.
      if (payout.organisationId !== null)
        return tellOrganisationWithdrawalOutcome(db, sealing, {
          payoutId,
          event: name,
        });
      // What to tell, and the key that keeps it to once: this payout's outcome, or for a request paid
      // as parts (per-provider balances, Task 9) the request's, once every part has settled. Each
      // part's event asks; the last to settle finds them all settled, and an earlier one that also
      // does is the same email by its key. A request with paid and failed parts gets one of each.
      const outcomes: {
        type: 'withdrawal_paid' | 'withdrawal_failed';
        amountMinor: bigint;
        key: string;
      }[] = [];
      if (payout.groupId === null)
        outcomes.push({
          type:
            name === 'payout.paid' ? 'withdrawal_paid' : 'withdrawal_failed',
          amountMinor: payout.amount,
          key: payoutId,
        });
      else {
        const parts = await db
          .select({ status: payouts.status, amount: payouts.amountMinor })
          .from(payouts)
          .where(eq(payouts.withdrawalGroupId, payout.groupId));
        // Still on its way: REQUESTED or PROCESSING. A reversed part has settled (and is not paid).
        if (
          parts.some(
            (part) =>
              part.status === 'REQUESTED' || part.status === 'PROCESSING',
          )
        )
          return;
        const sum = (status: 'PAID' | 'FAILED') =>
          parts
            .filter((part) => part.status === status)
            .reduce((total, part) => total + part.amount, 0n);
        const paidMinor = sum('PAID');
        const failedMinor = sum('FAILED');
        if (paidMinor > 0n)
          outcomes.push({
            type: 'withdrawal_paid',
            amountMinor: paidMinor,
            key: `group.${payout.groupId}`,
          });
        if (failedMinor > 0n)
          outcomes.push({
            type: 'withdrawal_failed',
            amountMinor: failedMinor,
            key: `group.${payout.groupId}`,
          });
      }
      if (payout.businessId !== null) {
        // A business's own withdrawal (R2-B): each of its owners is told, as only they can withdraw.
        const owners = await db
          .select({ userId: businessManagers.userId, name: businesses.name })
          .from(businessManagers)
          .innerJoin(businesses, eq(businesses.id, businessManagers.businessId))
          .where(
            and(
              eq(businessManagers.businessId, payout.businessId),
              eq(businessManagers.role, 'owner'),
              isNull(businessManagers.removedAt),
            ),
          );
        for (const outcome of outcomes)
          for (const owner of owners) {
            await mailOwner(db, sealing, {
              userId: owner.userId,
              type: outcome.type,
              data: {
                amountMinor: outcome.amountMinor.toString(),
                businessName: owner.name,
              },
              dedupeKey: `${outcome.type}.${outcome.key}.${owner.userId}`,
            });
            await alertPhones(db, {
              userId: owner.userId,
              kind: 'withdrawals',
              key: `${outcome.type}.${outcome.key}`,
              event: {
                kind: outcome.type,
                amountMinor: outcome.amountMinor,
                whose: owner.name,
              },
              href: `/dashboard/business?business=${payout.businessId}`,
            });
          }
        return;
      }
      const profileId = personOf(payout.profileId);
      const [person] = await db
        .select({ userId: profiles.userId })
        .from(profiles)
        .where(eq(profiles.id, profileId));
      for (const outcome of outcomes) {
        await mailOwner(db, sealing, {
          profileId,
          type: outcome.type,
          data: { amountMinor: outcome.amountMinor.toString() },
          dedupeKey: `${outcome.type}.${outcome.key}`,
        });
        if (person?.userId)
          await alertPhones(db, {
            userId: person.userId,
            kind: 'withdrawals',
            key: `${outcome.type}.${outcome.key}`,
            event: {
              kind: outcome.type,
              amountMinor: outcome.amountMinor,
              whose: null,
            },
            href: '/dashboard/withdraw',
          });
      }
      return;
    }
    // You collect (Task 9): the in-app notice went with the hold; this is its email.
    if (name === DISPUTE_HOLD_EVENT) {
      const disputeId = idOf(payload['disputeId']);
      const profileId = idOf(payload['profileId']);
      const heldMinor = payload['heldMinor'];
      if (
        !disputeId ||
        !profileId ||
        typeof heldMinor !== 'string' ||
        !/^[1-9][0-9]{0,14}$/.test(heldMinor)
      )
        return;
      await mailOwner(db, sealing, {
        profileId,
        type: 'dispute_hold',
        data: { heldMinor },
        dedupeKey: `dispute_hold.${disputeId}`,
      });
      return;
    }
    // Partner event gaps (spec 2026-12-11): the notice went with the bank's move to rejected; this
    // is its email, once per bank.
    if (name === PAYOUT_DESTINATION_REJECTED_EVENT) {
      const profileId = idOf(payload['profileId']);
      const destinationId = idOf(payload['destinationId']);
      if (!profileId || !destinationId) return;
      const [profile] = await db
        .select({ displayName: profiles.displayName })
        .from(profiles)
        .where(eq(profiles.id, profileId));
      if (!profile) return;
      await mailOwner(db, sealing, {
        profileId,
        type: 'payout_bank_rejected',
        data: { firstName: firstNameOf(profile.displayName) },
        dedupeKey: `payout_bank_rejected.${destinationId}`,
      });
      return;
    }
    if (name === 'payment.reversed') {
      const attemptId = idOf(payload['attemptId']);
      if (!attemptId) return;
      const [tip] = await db
        .select({ id: tips.id, profileId: tips.profileId })
        .from(paymentAttempts)
        .innerJoin(tips, eq(tips.intentId, paymentAttempts.intentId))
        .where(eq(paymentAttempts.id, attemptId));
      if (!tip) return;
      // One per provider event: a refund and a later dispute are different news.
      const suffix = (dedupeKey ?? attemptId).replace(/[^\w.-]/g, '_');
      await mailOwner(db, sealing, {
        profileId: personOf(tip.profileId),
        type: 'tip_reversed',
        data: {},
        dedupeKey: `tip_reversed.${tip.id}.${suffix}`,
      });
    }
  });
}

/**
 * You collect (plan Task 11, spec §6.3): every TipMe owner is emailed the reserve alert staff are
 * paged with (critical, a negative balance, or the rule broken). `spell` keys it, so a repeat for the
 * same spell queues nothing twice. Returns how many were queued.
 */
export function mailOwnersCollectReserve(
  db: Database,
  sealing: MailSealing,
  input: { alert: string; spell: string },
): Promise<number> {
  return guarded(async () => {
    let queued = 0;
    for (const owner of await verifiedOwners(db))
      if (owner.email) {
        await enqueueMail(db, sealing, {
          type: 'collect_reserve_alert',
          to: owner.email,
          userId: owner.userId,
          data: { alert: input.alert.slice(0, 600) },
          dedupeKey: `collect_reserve_alert.${input.spell}.${owner.userId}`,
        });
        queued += 1;
      }
    return queued;
  });
}
