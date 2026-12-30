import { GIVING_SETTLEMENT_COPY } from '@tipme/contracts';
import { and, eq, inArray, isNull } from 'drizzle-orm';
import type { Database } from '../client.js';
import {
  givingAdmins,
  givingAuditEvents,
  givingOrganisations,
  notifications,
  payoutDestinations,
  payouts,
} from '../schema.js';
import { idFromKey } from './collect-guards.js';
import { mailOwner } from './account-mail.js';
import { guarded } from './errors.js';
import type { MailSealing } from './mail-queue.js';
import { alertPhones } from './phone-alerts.js';

/** "₦100,000", or "₦100,000.50" when the kobo are not zero. */
const naira = (minor: bigint) => {
  const kobo = minor % 100n;
  return `₦${new Intl.NumberFormat('en').format(minor / 100n)}${kobo === 0n ? '' : `.${String(kobo).padStart(2, '0')}`}`;
};

/**
 * In-app and email, once per outcome: to the owner, and to the admin who asked when that isn't the
 * owner. A request in parts is told once every part has settled, as account-mail does: one notice
 * for what was paid and one for what failed. A repeated event adds nothing (the keys are stable).
 */
export function tellOrganisationWithdrawalOutcome(
  db: Database,
  sealing: MailSealing,
  i: { payoutId: string; event: 'payout.paid' | 'payout.failed' },
): Promise<void> {
  return guarded(async () => {
    const [payout] = await db
      .select({
        organisationId: payouts.organisationId,
        groupId: payouts.withdrawalGroupId,
        amount: payouts.amountMinor,
        destinationId: payouts.destinationId,
        status: payouts.status,
      })
      .from(payouts)
      .where(eq(payouts.id, i.payoutId));
    if (!payout?.organisationId) return;
    const organisationId = payout.organisationId;

    // Each part's event asks; the last to settle finds them all settled. A request with paid and
    // failed parts gets one notice of each.
    const outcomes: { kind: 'paid' | 'failed'; amount: bigint; key: string }[] =
      [];
    let partIds = [i.payoutId];
    let destinationId = payout.destinationId;
    if (payout.groupId === null)
      outcomes.push({
        kind: i.event === 'payout.paid' ? 'paid' : 'failed',
        amount: payout.amount,
        key: i.payoutId,
      });
    else {
      const parts = await db
        .select({
          id: payouts.id,
          status: payouts.status,
          amount: payouts.amountMinor,
          destinationId: payouts.destinationId,
        })
        .from(payouts)
        .where(eq(payouts.withdrawalGroupId, payout.groupId));
      // Still on its way: REQUESTED or PROCESSING. A reversed part has settled (and is not paid).
      if (
        parts.some(
          (part) => part.status === 'REQUESTED' || part.status === 'PROCESSING',
        )
      )
        return;
      partIds = parts.map((part) => part.id);
      destinationId = parts[0]?.destinationId ?? destinationId;
      const sum = (status: 'PAID' | 'FAILED') =>
        parts
          .filter((part) => part.status === status)
          .reduce((total, part) => total + part.amount, 0n);
      const paid = sum('PAID');
      const failed = sum('FAILED');
      if (paid > 0n)
        outcomes.push({
          kind: 'paid',
          amount: paid,
          key: `group.${payout.groupId}`,
        });
      if (failed > 0n)
        outcomes.push({
          kind: 'failed',
          amount: failed,
          key: `group.${payout.groupId}`,
        });
    }
    if (outcomes.length === 0) return;

    const [organisation] = await db
      .select({ name: givingOrganisations.name })
      .from(givingOrganisations)
      .where(eq(givingOrganisations.id, organisationId));
    const [destination] = destinationId
      ? await db
          .select({ last4: payoutDestinations.accountLast4 })
          .from(payoutDestinations)
          .where(eq(payoutDestinations.id, destinationId))
      : [];
    const [owner] = await db
      .select({ userId: givingAdmins.userId })
      .from(givingAdmins)
      .where(
        and(
          eq(givingAdmins.organisationId, organisationId),
          eq(givingAdmins.role, 'owner'),
          isNull(givingAdmins.removedAt),
        ),
      );
    // Who asked: the request's audit row names its first part. The owner is always told; the one
    // who asked only while their seat is still open. Mail goes only to a verified address.
    const [request] = await db
      .select({ actor: givingAuditEvents.actorUserId })
      .from(givingAuditEvents)
      .where(
        and(
          eq(givingAuditEvents.organisationId, organisationId),
          eq(givingAuditEvents.action, 'giving.withdrawal_requested'),
          inArray(givingAuditEvents.subjectId, partIds),
        ),
      );
    const [asker] = request?.actor
      ? await db
          .select({ userId: givingAdmins.userId })
          .from(givingAdmins)
          .where(
            and(
              eq(givingAdmins.organisationId, organisationId),
              eq(givingAdmins.userId, request.actor),
              isNull(givingAdmins.removedAt),
            ),
          )
      : [];
    const recipients = [
      ...new Set(
        [owner?.userId, asker?.userId].filter(
          (id): id is string => typeof id === 'string',
        ),
      ),
    ];
    const name = organisation?.name ?? 'Your organisation';
    const words = GIVING_SETTLEMENT_COPY.withdrawalNotices;
    for (const outcome of outcomes)
      for (const userId of recipients) {
        const kind =
          outcome.kind === 'paid'
            ? 'giving_withdrawal_paid'
            : 'giving_withdrawal_failed';
        const amount = naira(outcome.amount);
        await db
          .insert(notifications)
          .values({
            id: idFromKey(`${kind}.${outcome.key}.${userId}`),
            userId,
            kind,
            givingOrganisationId: organisationId,
            title:
              outcome.kind === 'paid'
                ? words.paid.title(amount, destination?.last4)
                : words.failed.title(amount),
            body:
              outcome.kind === 'paid'
                ? words.paid.body(name)
                : words.failed.body(name),
          })
          .onConflictDoNothing();
        await mailOwner(db, sealing, {
          userId,
          type: kind,
          data:
            outcome.kind === 'paid'
              ? {
                  organisationName: name,
                  amountMinor: outcome.amount.toString(),
                  ...(destination?.last4 ? { last4: destination.last4 } : {}),
                  organisationId,
                }
              : {
                  organisationName: name,
                  amountMinor: outcome.amount.toString(),
                  organisationId,
                },
          dedupeKey: `${kind}.${outcome.key}.${userId}`,
        });
        await alertPhones(db, {
          userId,
          kind: 'withdrawals',
          key: `${kind}.${outcome.key}`,
          event: {
            kind: `withdrawal_${outcome.kind}`,
            amountMinor: outcome.amount,
            whose: name,
          },
          href: `/dashboard/giving/settlement?org=${organisationId}`,
        });
      }
  });
}
