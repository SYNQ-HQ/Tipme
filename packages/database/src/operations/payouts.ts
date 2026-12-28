import { createHash } from 'node:crypto';
import {
  belowWithdrawalMinimum,
  buildPayoutFeePosting,
  buildPayoutPosting,
  buildUserPayoutFeePosting,
  buildUserPayoutFeeRefundPosting,
  userPaidWithdrawal,
  canTransition,
  formatMinor,
  lagosDayStart,
  PAYOUT_TRANSITIONS,
  feeCarrierIndex,
  requestAllocation,
} from '@tipme/domain';
import type { PayoutStatus } from '@tipme/domain';
import {
  bachsEnvironment,
  PAYOUT_START_EVENT,
  WITHDRAWAL_FREEZE_OPENED_EVENT,
  recordedProviderName,
} from '@tipme/contracts';
import {
  and,
  asc,
  eq,
  inArray,
  isNotNull,
  isNull,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import {
  businesses,
  givingOrganisations,
  issues,
  ledgerTransactions,
  paymentAccounts,
  paymentAttempts,
  paymentIntents,
  payoutDestinations,
  payoutItems,
  payouts,
  profiles,
  proPurchases,
  providerEvents,
  providerFeeCredits,
  shareTransfers,
  tipQuotes,
  teamTipSplits,
  tipBusinessShares,
  tipRefunds,
  tips,
  withdrawalHolds,
  type IssueSubject,
} from '../schema.js';
import { creditDisputeHolds } from './dispute-hold.js';
import { balanceWithModeIn, businessBalanceIn } from './balance.js';
import {
  collectWithdrawalRoom,
  refuseOverCollectLimits,
  withinCollectLimits,
} from './collect-guards.js';
import { freeFeeCredit } from './fee-credits.js';
import { feeWaiverFor } from './fee-waivers.js';
import { managerOf } from './business-access.js';
import { guarded, OperationError, safeError } from './errors.js';
import { recordAudit } from './audit.js';
import {
  withdrawalsSwitchedOff,
  withdrawalsSwitchState,
} from './withdrawals-switch.js';
import { openIssue } from './issues.js';
import { reverseTip } from './reversals.js';
import { activeTraceId, newId } from './ids.js';
import { postLedgerTransaction } from './ledger.js';
import { recordPayoutEvent } from './api-events.js';
import { enqueueOutbox } from './outbox.js';
import { jsonSafe } from './provider-events.js';
import { recordTransition } from './transitions.js';
import {
  ownerId,
  ownerKind,
  payoutOwnerColumns,
  payoutRowOwnerOf,
  type MoneyOwner,
  type PayoutOwner,
  type PayoutRowOwner,
} from './owner.js';
import { recordGivingAudit } from './giving-audit.js';
import { businessBankBlock, type BusinessBankBlock } from './business-bank.js';
import {
  mayWithdrawUnderLock,
  organisationBalanceIn,
  organisationBankBlock,
  organisationMayPayOut,
  organisationWithdrawalRoom,
  refuseAskerUnderTakeover,
} from './giving-withdraw-limits.js';
import { organisationPayoutRoutes } from './giving-withdraw-routes.js';
import {
  ownerProviderReach,
  ownerProviderSet,
  providerRoleIn,
  sameBank,
  type PayoutProviderSet,
  type ProviderRole,
} from './payout-providers.js';
import {
  assertWithdrawalPin,
  checkWithdrawalPin,
  type PinHolder,
  type WithdrawalPinEntry,
} from './withdrawal-pin.js';

export type { MoneyOwner, PayoutOwner } from './owner.js';

/**
 * The withdrawal holds that stop an owner's payouts. A person's are their own. A business has no
 * holds of its own (that needs a migration, so R2-B asks rather than adds one); its money stops
 * when any of its owners' accounts is frozen as taken over, since that owner may be the thief.
 * `ownersSince` also counts owners removed after that time: one removed after a payout was
 * requested is still the person who may have requested it.
 *
 * An organisation has no holds of its own; a suspension stops its money instead (call S12, checked
 * by the quote, the request and the start). Given one of its payouts, it has the takeover holds of
 * the person who asked for that payout's request (Task 18, owner 12 Dec): the actor of the
 * `giving.withdrawal_requested` audit on any part of the request, still checked once they have
 * left the organisation, since the hold is about who asked. Without a payout, none.
 */
export function holdsOf(
  owner: PayoutOwner,
  ownersSince?: Date,
  payoutId?: string,
): SQL {
  if ('profileId' in owner)
    return sql`${withdrawalHolds.profileId} = ${owner.profileId}`;
  if ('organisationId' in owner) {
    if (payoutId === undefined) return sql`FALSE`;
    return sql`(${withdrawalHolds.reason} = 'account_takeover' AND ${withdrawalHolds.profileId} IN (
      SELECT p.id FROM profiles p WHERE p.user_id IN (${organisationAskers(
        sql`${payoutId}::uuid`,
        sql`${owner.organisationId}`,
      )})))`;
  }
  const removed = ownersSince
    ? sql`(m.removed_at IS NULL OR m.removed_at > ${ownersSince.toISOString()}::timestamptz)`
    : sql`m.removed_at IS NULL`;
  return sql`(${withdrawalHolds.reason} = 'account_takeover' AND ${withdrawalHolds.profileId} IN (
    SELECT p.id FROM profiles p JOIN business_managers m ON m.user_id = p.user_id
     WHERE m.business_id = ${owner.businessId} AND m.role = 'owner' AND ${removed}))`;
}

/**
 * The users who asked for an organisation payout's request (Task 18): the actor of the
 * `giving.withdrawal_requested` audit on any of its parts. Shared by the start's hold check and a
 * freeze's held issues, so the two find the same person.
 */
function organisationAskers(payoutRef: SQL, organisationRef: SQL): SQL {
  return sql`SELECT a.actor_user_id FROM giving_audit_events a
     WHERE a.organisation_id = ${organisationRef}
       AND a.action = 'giving.withdrawal_requested'
       AND a.subject_id IN (
         SELECT part.id::text FROM payouts part
          WHERE part.id = ${payoutRef}
             OR part.withdrawal_group_id = (
                  SELECT asked.withdrawal_group_id FROM payouts asked
                   WHERE asked.id = ${payoutRef}))`;
}

/** Rows of `table` that belong to the owner. */
const ownedBy = (
  table:
    | typeof payouts
    | typeof payoutDestinations
    | typeof paymentAccounts
    | typeof proPurchases,
  owner: PayoutOwner,
): SQL => {
  switch (ownerKind(owner)) {
    case 'organisation':
      return eq(table.organisationId, ownerId(owner));
    case 'business':
      return eq(table.businessId, ownerId(owner));
    case 'person':
      return eq(table.profileId, ownerId(owner));
  }
};

/** What TipMe owes the owner from the ledger, less payouts in flight; may be below zero (Q8). */
async function ownerAvailable(
  tx: Database | Tx,
  owner: PayoutOwner,
): Promise<bigint> {
  return (await ownerBalance(tx, owner)).availableMinor;
}

/**
 * The same read, and whether the owner is a person on You collect. That comes from the balance's
 * own query, so a direct recipient's withdrawal makes no You collect query at all (Task 12, M4).
 * An organisation's is its `organisation_payable` less what is in flight and held (Giving slice 3b).
 */
async function ownerBalance(
  tx: Database | Tx,
  owner: PayoutOwner,
): Promise<{ availableMinor: bigint; collecting: boolean }> {
  switch (ownerKind(owner)) {
    case 'organisation':
      return {
        availableMinor: (await organisationBalanceIn(tx, ownerId(owner)))
          .availableMinor,
        collecting: false,
      };
    case 'business':
      return {
        availableMinor: (await businessBalanceIn(tx, ownerId(owner)))
          .availableMinor,
        collecting: false,
      };
    case 'person':
      break;
  }
  const balance = await balanceWithModeIn(tx, ownerId(owner));
  return {
    availableMinor: balance.availableMinor,
    collecting: balance.collecting,
  };
}

export interface PayoutResult {
  payoutId: string;
  amountMinor: bigint;
  currency: string;
  replayed: boolean;
}

/**
 * Requests a payout of the recipient's net for succeeded tips. Each tip can be in only one active
 * payout (partial unique index); the idempotency key makes retries return the original payout.
 */
export async function createPayout(
  db: Database,
  input: {
    profileId: string;
    tipIds: string[];
    idempotencyKey: string;
    traceId?: string | null;
  },
): Promise<PayoutResult> {
  const traceId = input.traceId ?? activeTraceId();
  const ids = [...new Set(input.tipIds)].sort();
  // A reused key must describe the same request (same recipient, same tips) to replay.
  const fingerprint = createHash('sha256')
    .update(JSON.stringify([input.profileId, ids]))
    .digest('hex');
  return guarded(() =>
    db.transaction(async (tx) => {
      const replay = async (): Promise<PayoutResult | null> => {
        const [existing] = await tx
          .select()
          .from(payouts)
          .where(eq(payouts.idempotencyKey, input.idempotencyKey));
        if (!existing) return null;
        if (existing.requestFingerprint !== fingerprint)
          throw new OperationError('IDEMPOTENCY_CONFLICT');
        return {
          payoutId: existing.id,
          amountMinor: existing.amountMinor,
          currency: existing.currency,
          replayed: true,
        };
      };
      const earlier = await replay();
      if (earlier) return earlier;

      if (ids.length === 0) throw new OperationError('TIP_NOT_PAYABLE');
      const rows = await tx
        .select({
          id: tips.id,
          profileId: tips.profileId,
          status: tips.status,
          currency: tips.currency,
          net: tipQuotes.recipientNetMinor,
          // Business release 2: the business's share of the net is never the person's to withdraw.
          share: tipBusinessShares.shareMinor,
          // ...and a tip a refund or chargeback took back (in part) is not paid out tip by tip.
          reversed: sql<boolean>`EXISTS (SELECT 1 FROM ledger_transactions r
            WHERE r.tip_id = ${tips.id} AND r.operation_type = 'reversal')`,
          // You collect: read with the tips, so a direct recipient's payout asks nothing more.
          collecting: sql<boolean>`${profiles.collectionMode} IS NOT DISTINCT FROM 'collect'`,
        })
        .from(tips)
        .innerJoin(profiles, eq(profiles.id, tips.profileId))
        .innerJoin(paymentIntents, eq(paymentIntents.id, tips.intentId))
        .innerJoin(tipQuotes, eq(tipQuotes.id, paymentIntents.quoteId))
        .leftJoin(tipBusinessShares, eq(tipBusinessShares.tipId, tips.id))
        .where(inArray(tips.id, ids))
        .for('update', { of: tips });
      // The same request may have committed while this one waited for the tips' locks.
      const afterLock = await replay();
      if (afterLock) return afterLock;
      // A reversal holds the tip's lock until it commits, and the locked read above saw the
      // reversals as they were when it began: read them again now (R2-A review finding 4).
      const reversedNow = await tx
        .select({ tipId: ledgerTransactions.tipId })
        .from(ledgerTransactions)
        .where(
          and(
            inArray(ledgerTransactions.tipId, ids),
            eq(ledgerTransactions.operationType, 'reversal'),
          ),
        )
        .limit(1);
      if (reversedNow.length > 0) throw new OperationError('TIP_NOT_PAYABLE');
      const claimed = await tx
        .select({ tipId: payoutItems.tipId })
        .from(payoutItems)
        .where(
          and(inArray(payoutItems.tipId, ids), eq(payoutItems.active, true)),
        );
      if (
        rows.length !== ids.length ||
        claimed.length > 0 ||
        rows.some(
          (row) =>
            row.profileId !== input.profileId ||
            row.status !== 'SUCCEEDED' ||
            row.reversed,
        )
      ) {
        throw new OperationError('TIP_NOT_PAYABLE');
      }
      const currencies = new Set(rows.map((row) => row.currency));
      const [currency] = currencies;
      if (currencies.size !== 1 || !currency)
        throw new OperationError('CURRENCY_MISMATCH');
      const amountMinor = rows.reduce(
        (sum, row) => sum + row.net - (row.share ?? 0n),
        0n,
      );
      // You collect (Task 12, spec §8): the same new-account limits as a withdrawal request.
      if (rows.some((row) => row.collecting))
        refuseOverCollectLimits(
          amountMinor,
          await collectWithdrawalRoom(tx, input.profileId, new Date()),
        );

      const payoutId = newId();
      const inserted = await tx
        .insert(payouts)
        .values({
          id: payoutId,
          profileId: input.profileId,
          currency,
          amountMinor,
          status: 'REQUESTED',
          idempotencyKey: input.idempotencyKey,
          requestFingerprint: fingerprint,
        })
        .onConflictDoNothing({ target: payouts.idempotencyKey })
        .returning({ id: payouts.id });
      if (inserted.length === 0) {
        const raced = await replay();
        if (raced) return raced;
        throw new OperationError('IDEMPOTENCY_CONFLICT');
      }
      await tx
        .insert(payoutItems)
        .values(ids.map((tipId) => ({ payoutId, tipId })));
      await recordTransition(tx, {
        entityType: 'payout',
        entityId: payoutId,
        fromStatus: null,
        toStatus: 'REQUESTED',
        cause: 'system',
        traceId,
      });
      return { payoutId, amountMinor, currency, replayed: false };
    }),
  );
}

/** Why a payout failed, as allowlisted by the payments package. */
export type PayoutFailure = 'in_debt' | 'destination' | 'other';

/** Pauses a recipient's withdrawals, once per issue. Requests check this under the profile lock. */
export async function holdWithdrawals(
  tx: Tx,
  input: {
    profileId: string;
    reason:
      | 'reversal'
      | 'in_debt'
      | 'unexpected_payout'
      | 'account_takeover'
      // Spec 2026-12-05 §4.5: a direct page that saved a bank account another page already uses.
      | 'same_bank'
      // Bank-name check (spec 2026-12-09): the bank's account name did not match the legal name.
      | 'bank_name';
    issueId: string;
  },
): Promise<void> {
  // A redelivered cause finds its issue closed: staff already settled it, and nothing would ever
  // release a hold placed now.
  const [issue] = await tx
    .select({ status: issues.status })
    .from(issues)
    .where(eq(issues.id, input.issueId));
  if (issue?.status !== 'open') return;
  const [existing] = await tx
    .select({ id: withdrawalHolds.id })
    .from(withdrawalHolds)
    .where(
      and(
        eq(withdrawalHolds.issueId, input.issueId),
        isNull(withdrawalHolds.releasedAt),
      ),
    );
  if (existing) return;
  await tx.insert(withdrawalHolds).values({ id: newId(), ...input });
  // Each payout not yet started is a person's to decide from now on, and they need its issue to do
  // it: while withdrawals are switched off no job runs to raise it. The start job's own check is
  // what stops the money, including for a request that raced this.
  const unstarted = await tx
    .select({ id: payouts.id })
    .from(payouts)
    .where(
      and(
        // A takeover also stops the businesses this person owns (R2-B, `holdsOf`), and the
        // organisation withdrawals they asked for (Task 18).
        input.reason === 'account_takeover'
          ? sql`(${payouts.profileId} = ${input.profileId} OR ${payouts.businessId} IN (
              SELECT m.business_id FROM business_managers m JOIN profiles p ON p.user_id = m.user_id
               WHERE p.id = ${input.profileId} AND m.role = 'owner')
              OR (${payouts.organisationId} IS NOT NULL AND (
                SELECT p.user_id FROM profiles p WHERE p.id = ${input.profileId}
              ) IN (${organisationAskers(sql`${payouts.id}`, sql`${payouts.organisationId}`)})))`
          : eq(payouts.profileId, input.profileId),
        eq(payouts.status, 'REQUESTED'),
        isNull(payouts.providerReference),
        isNull(payouts.startStep),
        isNull(payouts.startUncertainAt),
      ),
    );
  for (const payout of unstarted)
    await openIssue(tx, {
      dedupeKey: `payout_held.${payout.id}`,
      kind: 'payout_held',
      subject: { payoutId: payout.id },
      now: new Date(),
    });
}

/**
 * Staff freeze a recipient's withdrawals after a reported account takeover, from the Pages screen.
 * Audited with the written reason, which stays out of the issue's summary and the recipient's view.
 * It stops money leaving and moves none: a payout already with the provider isn't recalled. It ends
 * by its own issue closing as "the owner has the account back", once no other hold's cause is open. Under the profile
 * lock, so a second report finds the first. A report while that issue is open adds to it; one after it
 * closed, even with withdrawals still held by another issue, opens a new issue that the hold moves to.
 */
export function freezeWithdrawals(
  db: Database,
  input: {
    profileId: string;
    staffUserId: string;
    reason: string;
    now?: Date;
  },
): Promise<{ state: 'frozen' | 'already_frozen'; issueId: string }> {
  const now = input.now ?? new Date();
  return guarded(() =>
    db.transaction(async (tx) => {
      const [profile] = await tx
        .select({ id: profiles.id })
        .from(profiles)
        .where(eq(profiles.id, input.profileId))
        .for('update');
      if (!profile) throw new OperationError('PROFILE_NOT_FOUND');
      // Read under the profile lock, so a close that has committed is seen. One still in flight has
      // the issue row and waits for this lock; locking the issue here would deadlock against it.
      const held = await tx
        .select({
          id: withdrawalHolds.id,
          issueId: withdrawalHolds.issueId,
          issueStatus: issues.status,
        })
        .from(withdrawalHolds)
        .innerJoin(issues, eq(issues.id, withdrawalHolds.issueId))
        .where(
          and(
            eq(withdrawalHolds.profileId, input.profileId),
            eq(withdrawalHolds.reason, 'account_takeover'),
            isNull(withdrawalHolds.releasedAt),
          ),
        );
      const working = held.find(({ issueStatus }) => issueStatus === 'open');
      if (working) {
        // A second report: its written reason is evidence, though it changes nothing else.
        await recordAudit(tx, {
          staffUserId: input.staffUserId,
          action: 'withdrawals.freeze_reported_again',
          permission: 'payouts.resolve',
          subjectType: 'profile',
          subjectId: input.profileId,
          reason: input.reason,
          now,
        });
        return { state: 'already_frozen' as const, issueId: working.issueId };
      }
      const earlier = held.map(({ issueId }) => issueId).join(', ');
      const issue = await openIssue(tx, {
        // A takeover can be reported again after the last one closed.
        dedupeKey: `account_takeover.${input.profileId}.${newId()}`,
        kind: 'account_takeover_reported',
        subject: { profileId: input.profileId },
        now,
        note: earlier ? `Earlier report, now closed: ${earlier}.` : undefined,
      });
      await holdWithdrawals(tx, {
        profileId: input.profileId,
        reason: 'account_takeover',
        issueId: issue.id,
      });
      // A row left by a closed takeover, kept only by another hold issue, would be released when that
      // closes: the new row is what holds now. Ended in this transaction, so there is no gap.
      if (held.length > 0)
        await tx
          .update(withdrawalHolds)
          .set({
            releasedAt: sql`clock_timestamp()`,
            releasedBy: input.staffUserId,
          })
          .where(
            inArray(
              withdrawalHolds.id,
              held.map(({ id }) => id),
            ),
          );
      await recordAudit(tx, {
        staffUserId: input.staffUserId,
        action: 'withdrawals.frozen',
        permission: 'payouts.resolve',
        subjectType: 'profile',
        subjectId: input.profileId,
        reason: input.reason,
        now,
      });
      if (earlier)
        await recordAudit(tx, {
          staffUserId: input.staffUserId,
          action: 'withdrawals.freeze_reopened',
          permission: 'payouts.resolve',
          subjectType: 'profile',
          subjectId: input.profileId,
          reason: `New report after ${earlier} closed. Issue ${issue.id} now holds withdrawals, frozen until it closes as account_secured.`,
          now,
        });
      // Ids only: the alert route is a chat room, and the written reason stays in the audit log.
      await enqueueOutbox(tx, {
        eventType: WITHDRAWAL_FREEZE_OPENED_EVENT,
        aggregateId: issue.id,
        payload: { issueId: issue.id, profileId: input.profileId },
      });
      return { state: 'frozen' as const, issueId: issue.id };
    }),
  );
}

/** The issue holding this page's takeover freeze, or null when it isn't frozen. */
export function withdrawalFreezeIssue(
  db: Database | Tx,
  input: { profileId: string },
): Promise<string | null> {
  return guarded(async () => {
    const [row] = await db
      .select({ issueId: withdrawalHolds.issueId })
      .from(withdrawalHolds)
      .where(
        and(
          eq(withdrawalHolds.profileId, input.profileId),
          eq(withdrawalHolds.reason, 'account_takeover'),
          isNull(withdrawalHolds.releasedAt),
        ),
      );
    return row?.issueId ?? null;
  });
}

/**
 * For staff screens: the issue holding the freeze, and whether it can still be worked. It can be
 * closed while another open issue keeps the hold; a new report then opens a new issue.
 */
export function withdrawalFreezeState(
  db: Database | Tx,
  input: { profileId: string },
): Promise<{ issueId: string | null; issueOpen: boolean }> {
  return guarded(async () => {
    const rows = await db
      .select({ issueId: withdrawalHolds.issueId, status: issues.status })
      .from(withdrawalHolds)
      .innerJoin(issues, eq(issues.id, withdrawalHolds.issueId))
      .where(
        and(
          eq(withdrawalHolds.profileId, input.profileId),
          eq(withdrawalHolds.reason, 'account_takeover'),
          isNull(withdrawalHolds.releasedAt),
        ),
      );
    const row = rows.find(({ status }) => status === 'open') ?? rows[0];
    return {
      issueId: row?.issueId ?? null,
      issueOpen: row?.status === 'open',
    };
  });
}

/** Whether a reported takeover has this page's withdrawals, and so its bank, frozen. */
export async function withdrawalsFrozen(
  db: Database | Tx,
  input: { profileId: string },
): Promise<boolean> {
  return (await withdrawalFreezeIssue(db, input)) !== null;
}

/**
 * The provider reports a refund or dispute on a paid tip: one issue per partner refund or dispute
 * for staff, and that recipient's withdrawals wait. No balance or ledger entry changes here
 * (ADR-0004); staff reverse it from the issue (`tip.reverse`, business release 2).
 *
 * Several events about one refund or dispute join the same issue, so it is reversed at most once.
 * A refund follows the partner's refund guide: `refund.created` (accepted, processing) notes it as
 * pending; `refund.paid` (final) records what it gave back and its own fee, and only then can it be
 * reversed; `refund.failed` (final) says nothing moved. A final state is never undone by a later
 * event. A dispute is alerted and held; the partner documents no dispute events, so staff enter its
 * amount. An event naming no refund or dispute still alerts, keyed by the event, but can't be
 * reversed from TipMe. A dispute won takes nothing back: no issue, no hold.
 */
export function flagPaymentReversal(
  db: Database,
  input: {
    attemptId: string;
    eventId: string;
    eventType: string;
    partnerReversalId?: string | null;
    disputeWon?: boolean;
    refundState?: 'pending' | 'paid' | 'failed' | null;
    refundedMinor?: bigint | null;
    refundFeeMinor?: bigint | null;
    /**
     * The `refund_fee_return` switch (owner, 12 Nov 2026): a final refund is recorded in the ledger at once,
     * without two staff. That is all it gates (an open question for the owner). Since 14 Nov 2026 a
     * refund returns nothing of TipMe's fee, and a chargeback always returns it, with no switch.
     */
    feeReturnOn?: boolean;
    now?: Date;
  },
): Promise<'flagged' | 'dispute_won'> {
  if (input.disputeWon) return Promise.resolve('dispute_won');
  // Dedupe keys allow word characters, dots and dashes only.
  const suffix = (input.partnerReversalId ?? input.eventId).replace(
    /[^\w.-]/g,
    '_',
  );
  // Only a well-formed partner id makes the issue reversible.
  const partnerReversalId =
    input.partnerReversalId &&
    /^(refund|dispute)\.[A-Za-z0-9_-]{1,100}$/.test(input.partnerReversalId)
      ? input.partnerReversalId
      : null;
  const state = partnerReversalId?.startsWith('refund.')
    ? (input.refundState ?? null)
    : null;
  const now = input.now ?? new Date();
  return guarded(() =>
    db.transaction(async (tx) => {
      await enqueueOutbox(tx, {
        eventType: 'payment.reversed',
        aggregateId: input.attemptId,
        dedupeSuffix: suffix,
        payload: { attemptId: input.attemptId, eventType: input.eventType },
      });
      const [tip] = await tx
        .select({
          id: tips.id,
          profileId: tips.profileId,
          businessId: tipBusinessShares.businessId,
        })
        .from(paymentAttempts)
        .innerJoin(tips, eq(tips.intentId, paymentAttempts.intentId))
        .leftJoin(tipBusinessShares, eq(tipBusinessShares.tipId, tips.id))
        .where(eq(paymentAttempts.id, input.attemptId));
      const stateFields = (): Partial<IssueSubject> =>
        state === 'paid' && input.refundedMinor
          ? {
              refundState: 'paid',
              refundedMinor: input.refundedMinor.toString(),
              refundFeeMinor: (input.refundFeeMinor ?? 0n).toString(),
            }
          : state === 'paid'
            ? {} // paid, but its amount couldn't be read: alert only
            : state
              ? { refundState: state }
              : {};
      const FAILED_NOTE =
        'The partner reports the refund failed: nothing moved. Close this issue.';
      const dedupeKey = `event.payment.reversed.${input.attemptId}.${suffix}`;
      const [known] = await tx
        .select({
          id: issues.id,
          status: issues.status,
          subject: issues.subject,
          summary: issues.summary,
        })
        .from(issues)
        .where(eq(issues.dedupeKey, dedupeKey))
        .for('update');
      let issueId: string;
      if (known && (known.status === 'open' || state !== 'paid')) {
        issueId = known.id;
        // A final state stays final; a later event only moves pending (or none) on.
        const current = known.subject.refundState;
        if (state && current !== 'paid' && current !== 'failed') {
          await tx
            .update(issues)
            .set({
              subject: { ...known.subject, ...stateFields() },
              ...(state === 'failed'
                ? { summary: `${known.summary} ${FAILED_NOTE}` }
                : {}),
            })
            .where(eq(issues.id, known.id));
        }
      } else {
        // First event about it, or a refund paid after staff closed its pending issue: that one
        // can't be reopened, so the paid refund gets its own (still one reversal, by its key).
        const issue = await openIssue(tx, {
          dedupeKey: known ? `${dedupeKey}.paid` : dedupeKey,
          kind: 'payment_reversed',
          subject: {
            attemptId: input.attemptId,
            ...(tip?.businessId ? { businessId: tip.businessId } : {}),
            ...(partnerReversalId ? { partnerReversalId } : {}),
            ...stateFields(),
          },
          now,
          ...(state === 'failed' ? { note: FAILED_NOTE } : {}),
        });
        issueId = issue.id;
      }
      // Owner, 12 Nov 2026 (the `refund_fee_return` switch): once a refund is final (refund.paid, for the
      // amount it gave back; never after a final failure), it is reversed in the ledger here, in
      // this transaction (`reverseTip`; TipMe keeps its fee on a refund, owner 14 Nov 2026). Money
      // never moves without its posting, and both are keyed on the refund: a replayed event finds
      // the reversal done and does nothing. Staff confirming it later is refused as done. If it
      // can't be reversed here (more than is left), it waits for staff, as before.
      if (
        input.feeReturnOn &&
        state === 'paid' &&
        input.refundedMinor &&
        partnerReversalId &&
        tip &&
        known?.subject.refundState !== 'failed'
      ) {
        try {
          const reversed = await tx.transaction((savepoint) =>
            reverseTip(savepoint, {
              tipId: tip.id,
              partnerReversalId,
              refundedMinor: input.refundedMinor!,
              refundFeeMinor: input.refundFeeMinor ?? 0n,
              now,
            }),
          );
          if (reversed.created)
            await tx
              .update(issues)
              .set({
                summary: sql`${issues.summary} || ${' TipMe reversed it in the ledger when the refund was final, taking back what the tip gave its recipients; TipMe keeps its fee. Check it, then close this issue.'}`,
              })
              .where(eq(issues.id, issueId));
        } catch (error) {
          if (!(error instanceof OperationError)) throw error;
        }
      }
      // A failed refund moved nothing: no hold for it.
      if (state === 'failed') return 'flagged' as const;
      // Everyone the tip paid waits: the person, or each person of a team tip (R2-D). Never a
      // throw here, which would roll back the alert itself.
      const people = !tip
        ? []
        : tip.profileId !== null
          ? [tip.profileId]
          : (
              await tx
                .select({ profileId: teamTipSplits.profileId })
                .from(teamTipSplits)
                .where(eq(teamTipSplits.tipId, tip.id))
            ).map((split) => split.profileId);
      for (const profileId of people)
        await holdWithdrawals(tx, {
          profileId,
          reason: 'reversal',
          issueId,
        });
      return 'flagged' as const;
    }),
  );
}

const openFeeShortIssue = (tx: Tx, payoutId: string, now: Date) =>
  openIssue(tx, {
    dedupeKey: `payout_fee_short.${payoutId}`,
    kind: 'payout_fee_short',
    subject: { payoutId },
    now,
  });

/**
 * The fee the provider actually charged becomes the payout's cost. Above what the top-up covered (or,
 * when the user pays, above what they were charged), the difference came out of the account at the
 * provider: TipMe absorbs it, and a person has to look.
 */
async function noteActualFee(
  tx: Tx,
  payout: {
    id: string;
    feeTransferReference: string | null;
    feePayer: string;
    userFeeMinor: bigint;
  },
  feeMinor: bigint,
  now: Date,
): Promise<void> {
  await tx.update(payouts).set({ feeMinor }).where(eq(payouts.id, payout.id));
  // The user pays the partner's whole fee (owner, 14 Nov 2026): any difference is settled on
  // their balance when the payout is paid, never here.
  if (payout.feePayer === 'user') return;
  const [credit] = payout.feeTransferReference
    ? await tx
        .select({ amountMinor: providerFeeCredits.amountMinor })
        .from(providerFeeCredits)
        .where(
          eq(providerFeeCredits.transferReference, payout.feeTransferReference),
        )
    : [];
  if (feeMinor > (credit?.amountMinor ?? 0n))
    await openFeeShortIssue(tx, payout.id, now);
}

/** Records the fee an answer from the provider reported. Only a payout through an account has one. */
export function recordPayoutFee(
  db: Database,
  input: { payoutId: string; feeMinor: bigint; now: Date },
): Promise<void> {
  return guarded(() =>
    db.transaction(async (tx) => {
      const [payout] = await tx
        .select()
        .from(payouts)
        .where(eq(payouts.id, input.payoutId))
        .for('update');
      if (
        !payout?.accountReference ||
        (payout.status !== 'REQUESTED' && payout.status !== 'PROCESSING')
      )
        return;
      await noteActualFee(tx, payout, input.feeMinor, input.now);
    }),
  );
}

/** Whether the provider itself is checking this payout, which the recipient is told. */
export function setPayoutReview(
  db: Database,
  input: { payoutId: string; inReview: boolean; now: Date },
): Promise<void> {
  return guarded(async () => {
    await db
      .update(payouts)
      .set({
        providerReviewAt: input.inReview
          ? sql`COALESCE(${payouts.providerReviewAt}, ${input.now.toISOString()}::timestamptz)`
          : null,
      })
      .where(
        and(
          eq(payouts.id, input.payoutId),
          inArray(payouts.status, ['REQUESTED', 'PROCESSING']),
        ),
      );
  });
}

const STATUS: Record<'processing' | 'paid' | 'failed', PayoutStatus> = {
  processing: 'PROCESSING',
  paid: 'PAID',
  failed: 'FAILED',
};

/** The owner of a payout row that may not carry `organisationId` (an older caller's own select). */
const ownerOfPayout = (payout: {
  profileId: string | null;
  businessId: string | null;
  organisationId?: string | null;
  oauthAppId?: string | null;
}): PayoutRowOwner =>
  payoutRowOwnerOf({
    ...payout,
    organisationId: payout.organisationId ?? null,
  });

/** What a payout's failure releases, whoever decided it: its tips, and the recipient is told. */
async function releaseFailedPayout(
  tx: Tx,
  payout: {
    id: string;
    profileId: string | null;
    businessId: string | null;
    /** Giving slice 3b: an organisation's payout. A caller that leaves it out stops at NOT_A_PERSON. */
    organisationId?: string | null;
    /** Public API step 9: an app's App earnings payout. */
    oauthAppId?: string | null;
  },
): Promise<void> {
  // Release the tips so they can be paid out again.
  await tx
    .update(payoutItems)
    .set({ active: false })
    .where(eq(payoutItems.payoutId, payout.id));
  await enqueueOutbox(tx, {
    eventType: 'payout.failed',
    aggregateId: payout.id,
    payload: { payoutId: payout.id, ...ownerOfPayout(payout) },
  });
  // Public API (step 4): the failure is final and the money is back in the balance.
  await recordPayoutEvent(tx, { payoutId: payout.id, type: 'payout.failed' });
  // Final review I1: what it reserved is back in the person's balance. A dispute on their tips that
  // opened meanwhile held only what was left then, so this money is held for it, up to what it
  // still needs, in this transaction (the one move to FAILED, so once).
  if (payout.profileId) {
    const [reserved] = await tx
      .select({
        amountMinor: payouts.amountMinor,
        userFeeMinor: payouts.userFeeMinor,
      })
      .from(payouts)
      .where(eq(payouts.id, payout.id));
    if (reserved)
      await creditDisputeHolds(tx, {
        profileId: payout.profileId,
        returningMinor: reserved.amountMinor + reserved.userFeeMinor,
        now: new Date(),
      });
  }
}

/**
 * A person, not the provider, decided this payout failed. So no provider event is written: the
 * provider said nothing to store, and only the audit row and a `staff` transition say what happened.
 * The caller holds the row lock and has checked what makes this safe.
 */
export async function failPayoutByStaff(
  tx: Tx,
  payout: {
    id: string;
    profileId: string | null;
    businessId: string | null;
    /** Giving slice 3b: passed by every caller, so an organisation's payout is released as its own. */
    organisationId: string | null;
    status: string;
  },
): Promise<void> {
  await tx
    .update(payouts)
    .set({ status: 'FAILED', startUncertainAt: null })
    .where(eq(payouts.id, payout.id));
  await recordTransition(tx, {
    entityType: 'payout',
    entityId: payout.id,
    fromStatus: payout.status,
    toStatus: 'FAILED',
    cause: 'staff',
    traceId: activeTraceId(),
  });
  await releaseFailedPayout(tx, payout);
}

type PayoutOutcomeInput = {
  payoutId: string;
  provider: string;
  providerEventId: string;
  /** Null when the provider refused the payout, so there is none to refer to. */
  providerReference: string | null;
  outcome: 'processing' | 'paid' | 'failed';
  signatureVerified: true;
  payload: unknown;
  /** Why it failed, when the provider's answer says. A debt pauses withdrawals. */
  failureReason?: PayoutFailure;
  /** The fee the provider actually charged, when its answer says. */
  actualFeeMinor?: bigint;
  traceId?: string | null;
  now?: Date;
};
type PayoutOutcomeResult = {
  outcome: 'applied' | 'duplicate' | 'ignored' | 'conflict';
  payoutStatus: string;
};

/** Applies a verified provider message about a payout; `paid` settles the payable in the ledger. */
export function recordPayoutOutcome(
  db: Database,
  input: PayoutOutcomeInput,
): Promise<PayoutOutcomeResult> {
  return guarded(() =>
    db.transaction((tx) => recordPayoutOutcomeIn(tx, input)),
  );
}

async function recordPayoutOutcomeIn(
  tx: Tx,
  input: PayoutOutcomeInput,
): Promise<PayoutOutcomeResult> {
  const traceId = input.traceId ?? activeTraceId();
  // The stored name, whichever adapter (bachs-live, bachs-sandbox) reports it.
  const provider = recordedProviderName(input.provider);
  const [payout] = await tx
    .select()
    .from(payouts)
    .where(eq(payouts.id, input.payoutId))
    .for('update');
  if (!payout) throw new OperationError('PAYOUT_NOT_FOUND');
  const eventRowId = newId();
  const stored = await tx
    .insert(providerEvents)
    .values({
      id: eventRowId,
      provider,
      providerEventId: input.providerEventId,
      eventType: `payout.${input.outcome}`,
      signatureVerified: input.signatureVerified,
      payloadHash: createHash('sha256')
        .update(JSON.stringify(jsonSafe(input.payload)))
        .digest('hex'),
      payload: jsonSafe(input.payload),
      payoutId: payout.id,
    })
    .onConflictDoNothing({
      target: [providerEvents.provider, providerEvents.providerEventId],
    })
    .returning({ id: providerEvents.id });
  if (stored.length === 0)
    return { outcome: 'duplicate' as const, payoutStatus: payout.status };

  const to = STATUS[input.outcome];
  const finish = async (
    outcome: 'applied' | 'ignored' | 'conflict',
    status: string,
  ) => {
    await tx
      .update(providerEvents)
      .set({
        processedAt: input.now ?? new Date(),
        processingOutcome: outcome,
      })
      .where(eq(providerEvents.id, eventRowId));
    return { outcome, payoutStatus: status };
  };
  if (!canTransition(PAYOUT_TRANSITIONS, payout.status, to)) {
    if (to === 'PAID' && payout.status === 'FAILED') {
      // The provider says it paid after we recorded a failure (and released the tips):
      // money may really have reached the recipient. Flag it for operations.
      await enqueueOutbox(tx, {
        eventType: 'payout.conflict',
        aggregateId: payout.id,
        dedupeSuffix: eventRowId,
        payload: { payoutId: payout.id, ...payoutRowOwnerOf(payout) },
      });
      return finish('conflict', payout.status);
    }
    if (to === 'FAILED' && payout.status === 'PAID') {
      // The provider says it failed, or the bank sent it back, after TipMe booked it as paid. Staff
      // check where the money is; one issue per payout, whoever's it is, and no balance changes.
      await openIssue(tx, {
        dedupeKey: `payout_conflict.failed_after_paid.${payout.id}`,
        kind: 'payout_conflict',
        subject: { payoutId: payout.id },
        note: 'It says the withdrawal failed or was returned after TipMe recorded it as paid. No balance was changed: check at the provider where the money is.',
        now: input.now ?? new Date(),
      });
      return finish('conflict', payout.status);
    }
    return finish('ignored', payout.status);
  }

  const now = input.now ?? new Date();
  await tx
    .update(payouts)
    .set({
      status: to,
      provider,
      providerReference: input.providerReference ?? payout.providerReference,
      ...(to === 'PAID' ? { paidAt: now } : {}),
    })
    .where(eq(payouts.id, payout.id));
  await recordTransition(tx, {
    entityType: 'payout',
    entityId: payout.id,
    fromStatus: payout.status,
    toStatus: to,
    cause: 'provider_event',
    providerEventId: eventRowId,
    traceId,
  });
  if (
    to !== 'FAILED' &&
    payout.accountReference &&
    input.actualFeeMinor !== undefined
  )
    await noteActualFee(tx, payout, input.actualFeeMinor, now);
  // Giving slice 3b: a person's, a business's or an organisation's payout; never a guess (NOT_A_PERSON).
  // Public API step 9: or an app's App earnings, which take only its `app_payable`.
  const owner = payoutRowOwnerOf(payout);
  if (to === 'PAID') {
    await postLedgerTransaction(tx, {
      operationType: 'payout',
      operationKey: `payout.${payout.id}`,
      currency: payout.currency,
      payoutId: payout.id,
      traceId,
      // A business's payout takes its own business_payable (R2-B), a person's their recipient_payable,
      // an organisation's its organisation_payable (Giving slice 3b).
      lines: buildPayoutPosting({
        amountMinor: payout.amountMinor,
        ...owner,
      }),
    });
    await enqueueOutbox(tx, {
      eventType: 'payout.paid',
      aggregateId: payout.id,
      payload: {
        payoutId: payout.id,
        ...owner,
        currency: payout.currency,
        amountMinor: formatMinor(payout.amountMinor),
      },
    });
    // Public API (step 4): paid on the partner's verified event and booked above.
    await recordPayoutEvent(tx, {
      payoutId: payout.id,
      type: 'payout.paid',
      now,
    });
    const feeMinor = input.actualFeeMinor ?? payout.feeMinor ?? 0n;
    if (payout.feePayer === 'user') {
      // The user's fee, taken from what they chose (owner, 12 Nov 2026), comes off their payable.
      if (payout.userFeeMinor > 0n)
        await postLedgerTransaction(tx, {
          operationType: 'payout',
          operationKey: `payout-user-fee.${payout.id}`,
          currency: payout.currency,
          payoutId: payout.id,
          traceId,
          lines: buildUserPayoutFeePosting({
            feeMinor: payout.userFeeMinor,
            ...owner,
          }),
        });
      // The user pays the partner's whole fee, whatever it is (owner, 14 Nov 2026). The partner
      // only says it once the payout exists, so ₦50 was taken from the amount; more is a fee line
      // on the same payable (below zero if it must be, recorded, and paid back by the next tips),
      // less is credited back. Staff are told, for information: TipMe pays nothing.
      const difference = feeMinor - payout.userFeeMinor;
      if (difference !== 0n) {
        await postLedgerTransaction(tx, {
          operationType: 'payout',
          operationKey:
            difference > 0n
              ? `payout-fee-extra.${payout.id}`
              : `payout-fee-credit.${payout.id}`,
          currency: payout.currency,
          payoutId: payout.id,
          traceId,
          lines:
            difference > 0n
              ? buildUserPayoutFeePosting({ feeMinor: difference, ...owner })
              : buildUserPayoutFeeRefundPosting({
                  feeMinor: -difference,
                  ...owner,
                }),
        });
        await openIssue(tx, {
          dedupeKey: `payout_fee_adjusted.${payout.id}`,
          kind: 'payout_fee_adjusted',
          subject: { payoutId: payout.id, ...owner },
          now,
        });
      }
    } else if (payout.accountReference && feeMinor > 0n) {
      // Requested under the old rule (or paid by an unused top-up): the fee is TipMe's cost; the
      // pretend provider has no such cost.
      await postLedgerTransaction(tx, {
        operationType: 'payout',
        operationKey: `payout-fee.${payout.id}`,
        currency: payout.currency,
        payoutId: payout.id,
        traceId,
        lines: buildPayoutFeePosting({ feeMinor }),
      });
      // The top-up is used up only now: a payout that fails leaves it for the next one.
      const spent = payout.feeTransferReference
        ? await tx
            .update(providerFeeCredits)
            .set({ usedByPayoutId: payout.id })
            .where(
              and(
                eq(
                  providerFeeCredits.transferReference,
                  payout.feeTransferReference,
                ),
                isNull(providerFeeCredits.usedByPayoutId),
              ),
            )
            .returning({ reference: providerFeeCredits.transferReference })
        : [];
      if (spent.length === 0) await openFeeShortIssue(tx, payout.id, now);
    }
  }
  if (to === 'FAILED') {
    await releaseFailedPayout(tx, payout);
    if (input.failureReason === 'in_debt') {
      const issue = await openIssue(tx, {
        dedupeKey: `provider_in_debt.${payout.id}`,
        kind: 'provider_in_debt',
        subject: { payoutId: payout.id },
        now,
      });
      // A business has no holds of its own (that needs a migration): staff get the issue, and the
      // provider refuses further payouts from an account in debt anyway.
      if (payout.profileId !== null)
        await holdWithdrawals(tx, {
          profileId: payout.profileId,
          reason: 'in_debt',
          issueId: issue.id,
        });
    }
  }
  return finish('applied', to);
}

/**
 * What a withdrawal reads from the provider. The port's own shape, kept structural because
 * provider types stay in the payments package (ADR-0004). Starting the payout is the worker's job.
 */
export interface PayoutReader {
  name: string;
  /** `connectedAccounts: false` is the pretend provider, which has no account or bank to reach. */
  capabilities?: { connectedAccounts: boolean };
  payoutCapability(accountRef: string): Promise<{
    status: 'active' | 'restricted' | 'missing';
    requirementsDue: string[];
  }>;
  payoutBalance(
    accountRef: string,
    currency: 'NGN',
  ): Promise<{ availableMinor: bigint }>;
  quotePayoutFee(
    accountRef: string,
    amountMinor: bigint,
    currency: 'NGN',
  ): Promise<{ feeMinor: bigint; exact: boolean }>;
}

export type WithdrawalQuoteResult =
  | {
      state: 'ready';
      withdrawableMinor: bigint;
      ledgerMinor: bigint;
      providerMinor: bigint;
      /**
       * The fee quoted by the provider that would carry the largest part of a full withdrawal: the
       * one fee the person (or a business) may pay (P8).
       */
      feeMinor: bigint;
      /**
       * What each provider in the owner's set would carry of a full withdrawal, in drain order, with
       * the providers that carry nothing left out. Before You collect's limits, which only lower the
       * total. Amounts only: a provider is never named to the person.
       */
      capsMinor: bigint[];
      /** Some of the balance can't be read or paid right now (a failed read, an account issue). */
      partial: boolean;
      /** Money at a provider whose bank isn't the one shown: "add your bank details again". */
      bankDetailsNeeded: boolean;
      /** A tip went through a provider that is no longer connected; its money isn't counted. */
      heldElsewhere: boolean;
      /**
       * Who pays `feeMinor` on a withdrawal asked for now. By default the account pays every
       * withdrawal ('user', taken from the amount chosen): a person's page since 25 Nov 2026
       * (profit guards) and a business since 12 Nov 2026. 'tipme' only when a withdrawal fee waiver
       * is in force for the account or its kind (fee waivers, W8), or an unused top-up can pay it.
       */
      feePaidBy: 'user' | 'tipme';
      /**
       * Every provider read, in drain order (zero ones included): what it can pay now (the request's
       * cap), its fee and who would pay it. withdrawalFeeFor decides an amount's fee from these.
       */
      feeParts: {
        capMinor: bigint;
        feeMinor: bigint;
        feePaidBy: 'user' | 'tipme';
      }[];
      /**
       * A person's page: which withdrawal of the Lagos day this one would be (1 for the first, not
       * counting failed ones). 1 for a business. `freePerDay` is always 0, kept for the contract.
       */
      ordinalToday: number;
      freePerDay: number;
      destination: { bankName: string; last4: string };
      /**
       * A person on You collect (G1 fix round 1, I1): the most the new-account limits let them
       * withdraw now (the first-withdrawal cap and what is left of today's limit, the smaller).
       * Null with no such limit. Never set for a business or an organisation.
       */
      limitRoomMinor?: bigint | null;
    }
  | { state: 'setup_needed'; requirementsDue: string[]; onboardingUrl?: string }
  | { state: 'no_destination' }
  // A business's also says why (`businessBankBlock`).
  | BusinessBankBlock
  | {
      state: 'paused';
      reason:
        | 'reversal'
        | 'in_debt'
        | 'unexpected_payout'
        | 'review'
        | 'switched_off';
    }
  | { state: 'provider_unavailable' };

/**
 * Whether a withdrawal can be requested at all, before an amount is chosen (spec §8): false only
 * when the person's money is at providers that are no longer connected and no configured provider
 * holds an account or a successful tip of theirs.
 */
export function withdrawalsAvailable(
  db: Database,
  input: { profileId: string; providers: PayoutProviderSet },
): Promise<boolean> {
  return guarded(async () => {
    const reach = await ownerProviderReach(
      db,
      { profileId: input.profileId },
      input.providers,
    );
    return !reach.heldElsewhere || reach.anyConfigured;
  });
}

/** The smaller of the first-withdrawal cap and today's room left; null with neither limit. */
function limitRoomOf(
  room: Awaited<ReturnType<typeof collectWithdrawalRoom>>,
): bigint | null {
  const limits = [room.firstCapMinor, room.dailyLeftMinor].filter(
    (minor): minor is bigint => minor !== null,
  );
  if (limits.length === 0) return null;
  return limits.reduce((a, b) => (b < a ? b : a));
}

/**
 * G1 item 4: a You collect recipient whose verified name support changed (`collect_name.change`)
 * and whose bank hasn't been checked under the new name yet (`collect_name_recheck_at`). Nothing
 * more is transferred to them until it is (Task 15), and nothing leaves for that bank either: the
 * quote says the bank is being checked (`destination_pending`) and a request is refused
 * `PAYOUT_DESTINATION_NEEDED`, as for any bank still being checked. A direct recipient has none.
 */
async function collectNameRecheckPending(
  db: Database | Tx,
  profileId: string,
): Promise<boolean> {
  const [row] = await db
    .select({ id: profiles.id })
    .from(profiles)
    .where(
      and(
        eq(profiles.id, profileId),
        eq(profiles.collectionMode, 'collect'),
        sql`${profiles.collectNameRecheckAt} IS NOT NULL`,
      ),
    );
  return row !== undefined;
}

/** Where a withdrawal would go, from TipMe's own records; the provider is not asked here. */
async function payoutRoute(
  db: Database,
  input: {
    owner: MoneyOwner;
    provider: PayoutReader;
    /**
     * G1 item 4: read the name recheck too. Only the route the screen's bank is read from (the
     * quote's and the request's anchor) decides it, so other reads (other providers' routes, staff
     * balance reads) skip that extra query. Its own query: the route's two selects are on
     * payment_accounts and payout_destinations, either of which may have no row.
     */
    recheck?: boolean;
  },
): Promise<{
  /** Whether this provider pays through a connected account at all. */
  accountless: boolean;
  accountReference: string | null;
  /** The provider will no longer pay this account out by itself. */
  manualPayouts: boolean;
  /** When TipMe last recorded a change to the account, as an ISO string; null without one. */
  accountChangedAt: string | null;
  destination: {
    id: string;
    bankCode: string;
    bankName: string;
    last4: string;
    accountHash: string | null;
    status: string;
  } | null;
  /** G1 item 4: a person's bank is being checked again under a changed name (You collect). */
  nameRecheck?: boolean;
}> {
  const stored = recordedProviderName(input.provider.name);
  const accountless = input.provider.capabilities?.connectedAccounts === false;
  const environment = bachsEnvironment(input.provider.name);
  const [account] =
    accountless || !environment
      ? []
      : await db
          .select({
            reference: paymentAccounts.providerAccountReference,
            manualPayoutsAt: paymentAccounts.manualPayoutsAt,
            updatedAt: paymentAccounts.updatedAt,
          })
          .from(paymentAccounts)
          .where(
            and(
              ownedBy(paymentAccounts, input.owner),
              eq(paymentAccounts.provider, stored),
              eq(paymentAccounts.environment, environment),
            ),
          );
  const [destination] = await db
    .select({
      id: payoutDestinations.id,
      bankCode: payoutDestinations.bankCode,
      bankName: payoutDestinations.bankName,
      last4: payoutDestinations.accountLast4,
      accountHash: payoutDestinations.accountHash,
      status: payoutDestinations.status,
    })
    .from(payoutDestinations)
    .where(
      and(
        ownedBy(payoutDestinations, input.owner),
        eq(payoutDestinations.provider, stored),
        isNull(payoutDestinations.replacedAt),
      ),
    );
  return {
    accountless,
    accountReference: account?.reference ?? null,
    manualPayouts: Boolean(account?.manualPayoutsAt),
    accountChangedAt: account?.updatedAt.toISOString() ?? null,
    destination: destination ?? null,
    nameRecheck:
      input.recheck === true &&
      'profileId' in input.owner &&
      (await collectNameRecheckPending(db, input.owner.profileId)),
  };
}

/** The refusal an unusable route means, or null when the route can carry a payout. */
function routeBlock(
  route: Awaited<ReturnType<typeof payoutRoute>>,
):
  | { state: 'setup_needed'; requirementsDue: string[] }
  | { state: 'no_destination' }
  | { state: 'destination_pending' }
  | null {
  if (!route.accountless && !route.accountReference)
    return { state: 'setup_needed', requirementsDue: [] };
  // Otherwise the provider could pay the balance out itself while a withdrawal also spends it.
  if (!route.accountless && !route.manualPayouts)
    return { state: 'setup_needed', requirementsDue: [] };
  if (route.destination?.status === 'pending_review' || route.nameRecheck)
    return { state: 'destination_pending' };
  if (route.destination?.status === 'rejected')
    return { state: 'no_destination' };
  if (!route.destination && !route.accountless)
    return { state: 'no_destination' };
  return null;
}

/**
 * Told why a read failed, and at which provider (for staff logs only), so wrong keys don't pass as
 * an outage. Never carries account data.
 */
export type ProviderReadFailureLog = (
  failure: ReturnType<typeof safeError>,
  provider: string,
) => void;

/**
 * A short-lived store, shared by every API copy, for what the provider last said about one payment
 * account (named by provider and profile). Only a quote reads it, to show the figure; a withdrawal
 * always asks the provider. A miss or any store failure is null, so a broken store only means
 * asking the provider. Implementations keep every entry briefly (seconds, not minutes).
 */
export interface PartnerQuoteCache {
  /** The account's entries as of now (the current version), or null when the store is unusable. */
  open(scope: PartnerQuoteScope): Promise<PartnerQuoteEntries | null>;
}

/** The account a cache entry is about: a person's, or a business's own (R2-B). */
export type PartnerQuoteScope = { provider: string } & MoneyOwner;

export interface PartnerQuoteEntries {
  get(part: string): Promise<string | null>;
  set(part: string, value: string): Promise<void>;
}

/**
 * The cache never decides alone: every key carries this stamp of what TipMe has recorded about
 * the account (route, every payout's status, the ledger). Any recorded change to the provider's
 * side (a payout requested, started, paid, failed or reversed, a bank or account change, a new
 * tip) changes the key, whichever process recorded it, so a lost invalidation can't serve a stale
 * figure. Read before the provider is, so an answer in flight is stored under the old stamp.
 */
async function partnerStamp(
  db: Pick<Database, 'execute'>,
  input: {
    owner: MoneyOwner;
    route: Awaited<ReturnType<typeof payoutRoute>>;
    ledgerMinor: bigint;
  },
): Promise<string> {
  // Hashed in Postgres, so 32 characters come back however many payouts there are.
  const result = await db.execute<{ digest: string | null }>(sql`
    SELECT md5(string_agg(
             ${payouts.id} || ':' || ${payouts.status} || ':' || COALESCE(${payouts.providerReference}, ''),
             ',' ORDER BY ${payouts.id})) AS digest
      FROM ${payouts} WHERE ${ownedBy(payouts, input.owner)}`);
  const { route } = input;
  return createHash('sha256')
    .update(
      JSON.stringify([
        route.accountReference,
        route.manualPayouts,
        route.accountChangedAt,
        route.destination?.id ?? null,
        route.destination?.status ?? null,
        result.rows[0]?.digest ?? '',
        input.ledgerMinor.toString(),
      ]),
    )
    .digest('hex')
    .slice(0, 32);
}

type CachedBase = {
  status: 'active' | 'restricted' | 'missing';
  requirementsDue: string[];
  availableMinor?: string;
};

function parseBase(text: string | null): CachedBase | null {
  if (!text) return null;
  try {
    const value = JSON.parse(text) as Partial<CachedBase>;
    if (
      (value.status === 'active' ||
        value.status === 'restricted' ||
        value.status === 'missing') &&
      Array.isArray(value.requirementsDue) &&
      value.requirementsDue.every((item) => typeof item === 'string') &&
      (value.status !== 'active' ||
        (typeof value.availableMinor === 'string' &&
          /^\d+$/.test(value.availableMinor)))
    )
      return value as CachedBase;
  } catch {
    // Unreadable is a miss.
  }
  return null;
}

function parseFee(
  text: string | null,
): { feeMinor: bigint; exact: boolean } | null {
  if (!text) return null;
  try {
    const value = JSON.parse(text) as { feeMinor?: unknown; exact?: unknown };
    if (
      typeof value.feeMinor === 'string' &&
      /^\d+$/.test(value.feeMinor) &&
      typeof value.exact === 'boolean'
    )
      return { feeMinor: BigInt(value.feeMinor), exact: value.exact };
  } catch {
    // Unreadable is a miss.
  }
  return null;
}

/** The store's answer, or null on any failure: a store problem is never the quote's problem. */
async function safely<T>(run: () => Promise<T>): Promise<T | null> {
  try {
    return await run();
  } catch {
    return null;
  }
}

/** Never awaited: a slow store must not hold the quote, and a lost write is only a later miss. */
function store(entries: PartnerQuoteEntries, part: string, value: string) {
  try {
    void entries.set(part, value).catch(() => undefined);
  } catch {
    // Not stored.
  }
}

/** The one currency a base entry's balance is in; the part names carry it. */
const BASE_CURRENCY = 'NGN';

/** The provider, read through the quote's cache. Only successful answers are stored. */
function cachedReader(
  provider: PayoutReader,
  entries: PartnerQuoteEntries,
  stamp: string,
): PayoutReader {
  const basePart = `base:${BASE_CURRENCY}:${stamp}`;
  let base: CachedBase | null = null;
  const loadBase = async (accountRef: string): Promise<CachedBase> => {
    if (base) return base;
    const cached = parseBase(await safely(() => entries.get(basePart)));
    if (cached) return (base = cached);
    const capability = await provider.payoutCapability(accountRef);
    const fresh: CachedBase =
      capability.status === 'active'
        ? {
            ...capability,
            availableMinor: (
              await provider.payoutBalance(accountRef, BASE_CURRENCY)
            ).availableMinor.toString(),
          }
        : capability;
    store(entries, basePart, JSON.stringify(fresh));
    return (base = fresh);
  };
  return {
    name: provider.name,
    ...(provider.capabilities ? { capabilities: provider.capabilities } : {}),
    async payoutCapability(accountRef) {
      const { status, requirementsDue } = await loadBase(accountRef);
      return { status, requirementsDue };
    },
    async payoutBalance(accountRef, currency) {
      // A second currency must never reuse the NGN figure.
      if (currency !== BASE_CURRENCY)
        return provider.payoutBalance(accountRef, currency);
      return {
        availableMinor: BigInt(
          (await loadBase(accountRef)).availableMinor ?? 0,
        ),
      };
    },
    async quotePayoutFee(accountRef, amountMinor, currency) {
      const part = `fee:${currency}:${stamp}:${amountMinor}`;
      const cached = parseFee(await safely(() => entries.get(part)));
      if (cached) return cached;
      const fee = await provider.quotePayoutFee(
        accountRef,
        amountMinor,
        currency,
      );
      store(
        entries,
        part,
        JSON.stringify({ feeMinor: fee.feeMinor.toString(), exact: fee.exact }),
      );
      return fee;
    },
  };
}

/**
 * Everything the provider must confirm for a payout. Any failed read is 'unavailable': a withdrawal
 * never falls back to the ledger alone, because the money leaves the provider's balance, not ours.
 * Never call this inside a transaction: it is network IO, and the profile lock must stay short.
 */
async function readProvider(
  provider: PayoutReader,
  accountRef: string,
  amountMinor: (availableMinor: bigint) => bigint,
  onReadFailure?: ProviderReadFailureLog,
): Promise<
  | { state: 'ok'; availableMinor: bigint; feeMinor: bigint }
  | { state: 'setup_needed'; requirementsDue: string[] }
  | { state: 'unavailable' }
> {
  try {
    const capability = await provider.payoutCapability(accountRef);
    if (capability.status !== 'active')
      return {
        state: 'setup_needed',
        requirementsDue: capability.requirementsDue,
      };
    const { availableMinor } = await provider.payoutBalance(accountRef, 'NGN');
    const { feeMinor } = await provider.quotePayoutFee(
      accountRef,
      amountMinor(availableMinor),
      'NGN',
    );
    return { state: 'ok', availableMinor, feeMinor };
  } catch (error) {
    onReadFailure?.(safeError(error), provider.name);
    return { state: 'unavailable' };
  }
}

/**
 * Money queued for the worker has left the ledger's available balance but not yet the provider's,
 * so the provider's figure still includes it. Counting it again would promise the same money twice.
 * With `provider` (a recorded name, such as `'bachs'`), only what is queued at that provider: its
 * own balance is the only one still holding it (`queued_P`, spec §5).
 */
export async function queuedNotStarted(
  db: Pick<Database, 'select'>,
  owner: PayoutOwner,
  provider?: string,
  /**
   * Giving slice 3b: an organisation has an account per kind at one provider, so what is queued is
   * counted per account (`payouts.account_reference`; null on the pretend provider). Only read for
   * an organisation: a person or a business has one account at a provider.
   */
  accountReference?: string | null,
): Promise<bigint> {
  const [row] = await db
    .select({
      // What will leave the account: the amount sent and the fee the user pays from it.
      total: sql<string>`COALESCE(SUM(${payouts.amountMinor} + ${payouts.userFeeMinor}), 0)`,
    })
    .from(payouts)
    .where(
      and(
        ownedBy(payouts, owner),
        eq(payouts.status, 'REQUESTED'),
        isNull(payouts.providerReference),
        provider === undefined ? undefined : eq(payouts.provider, provider),
        ownerKind(owner) !== 'organisation' || accountReference === undefined
          ? undefined
          : accountReference === null
            ? isNull(payouts.accountReference)
            : eq(payouts.accountReference, accountReference),
      ),
    );
  return BigInt(row?.total ?? 0);
}

/**
 * What is promised out of the owner's account at `provider` (a recorded name) that its balance still
 * shows: withdrawals queued there and not yet started (amount plus the user's fee), and Pro paid from
 * the balance there that is still open (COLLECTING or UNKNOWN). An UNKNOWN one may already have
 * moved and so be counted twice until it is read back; that only ever refuses, never overspends.
 * The one figure the withdrawal quote, the withdrawal request, Pro from the balance and the split
 * check all take off a provider's balance, so none can spend what another has reserved (spec §5, §8).
 *
 * Also, at every provider but a plain single-provider owner's only one (`role` 'only'), the money
 * there that is someone else's and still has to leave this account: `owedToOthersAt` (rulings
 * F-R1, F-R2). A single provider's share may be of a tip not yet settled, so not yet in its
 * available balance, and taking it off would lower the withdrawable below the truth; the ledger,
 * which already leaves the share out, caps that owner. Any other owner may reach the active
 * provider with more of the ledger left than their own money there (an earlier part passed over:
 * bank details, unread, not set up, money held elsewhere), so there the share is left out too: that
 * only refuses, for a share not yet settled, during its settle window.
 */
export async function committedAtProvider(
  db: Pick<Database, 'select'>,
  owner: PayoutOwner,
  provider: string,
  role: ProviderRole,
  /** An organisation's part: the account at `provider` it is reserved out of (Giving slice 3b). */
  accountReference?: string | null,
): Promise<bigint> {
  const queued = await queuedNotStarted(db, owner, provider, accountReference);
  const [pro] = await db
    .select({
      total: sql<string>`COALESCE(SUM(${proPurchases.amountMinor}), 0)`,
    })
    .from(proPurchases)
    .where(
      and(
        ownedBy(proPurchases, owner),
        eq(proPurchases.method, 'balance'),
        inArray(proPurchases.status, ['COLLECTING', 'UNKNOWN']),
        eq(proPurchases.provider, provider),
      ),
    );
  const others =
    role === 'only' ? 0n : await owedToOthersAt(db, owner, provider);
  return queued + BigInt(pro?.total ?? 0) + others;
}

/**
 * Money in the owner's account at `provider` that is owed to someone else and hasn't left it yet:
 *
 * - a share transfer whose `out` leg takes from this owner there and hasn't been confirmed: a
 *   staff member's `sweep`, a business's `recover` or `collect_recover`, `waiting` or `out_sent`,
 *   or in `review` before its out leg was confirmed (`deliver_minor` unset; it may not have moved,
 *   so it is counted: that only refuses). A recover `waiting` counts only once its tip's sweep is
 *   `done`: until then the share isn't in the business's account to take (`sendOut` waits too);
 * - a person's refund of a direct tip there still open (REQUESTED, PROCESSING, UNKNOWN): our partner
 *   takes it from the recipient's account, and only refund.paid books it in the ledger. A collect
 *   tip's refund (`collect_plan` set) comes from TipMe's own balance, so it isn't counted.
 */
async function owedToOthersAt(
  db: Pick<Database, 'select'>,
  owner: PayoutOwner,
  provider: string,
): Promise<bigint> {
  const kind = ownerKind(owner);
  // Nothing in an organisation's account is owed to anyone else before slice 4's refunds: a gift's
  // transfer only ever comes in.
  if (kind === 'organisation') return 0n;
  const outLegOpen = or(
    eq(shareTransfers.status, 'out_sent'),
    and(
      eq(shareTransfers.status, 'review'),
      isNull(shareTransfers.deliverMinor),
    ),
  );
  if (kind === 'business') {
    const [shares] = await db
      .select({
        total: sql<string>`COALESCE(SUM(${shareTransfers.amountMinor}), 0)`,
      })
      .from(shareTransfers)
      .where(
        and(
          eq(shareTransfers.businessId, ownerId(owner)),
          eq(shareTransfers.provider, provider),
          inArray(shareTransfers.kind, ['recover', 'collect_recover']),
          or(
            outLegOpen,
            and(
              eq(shareTransfers.status, 'waiting'),
              sql`EXISTS (
                SELECT 1 FROM share_transfers s
                 WHERE s.tip_id = ${shareTransfers.tipId}
                   AND s.kind = CASE ${shareTransfers.kind}
                                  WHEN 'recover' THEN 'sweep' ELSE 'collect_sweep' END
                   AND s.status = 'done')`,
            ),
          ),
        ),
      );
    return BigInt(shares?.total ?? 0);
  }
  const [shares] = await db
    .select({
      total: sql<string>`COALESCE(SUM(${shareTransfers.amountMinor}), 0)`,
    })
    .from(shareTransfers)
    .where(
      and(
        eq(shareTransfers.profileId, ownerId(owner)),
        eq(shareTransfers.provider, provider),
        eq(shareTransfers.kind, 'sweep'),
        or(eq(shareTransfers.status, 'waiting'), outLegOpen),
      ),
    );
  const [refunds] = await db
    .select({
      total: sql<string>`COALESCE(SUM(${tipRefunds.amountMinor}), 0)`,
    })
    .from(tipRefunds)
    .innerJoin(tips, eq(tips.id, tipRefunds.tipId))
    .where(
      and(
        eq(tips.profileId, ownerId(owner)),
        eq(tipRefunds.provider, provider),
        isNull(tipRefunds.collectPlan),
        inArray(tipRefunds.status, ['REQUESTED', 'PROCESSING', 'UNKNOWN']),
      ),
    );
  return BigInt(shares?.total ?? 0) + BigInt(refunds?.total ?? 0);
}

const lower = (a: bigint, b: bigint) => (a < b ? a : b);
const notNegative = (a: bigint) => (a < 0n ? 0n : a);

async function activeHold(
  db: Pick<Database, 'select'>,
  owner: PayoutOwner,
): Promise<'reversal' | 'in_debt' | 'unexpected_payout' | 'review' | null> {
  const [hold] = await db
    .select({ reason: withdrawalHolds.reason })
    .from(withdrawalHolds)
    .where(and(holdsOf(owner), isNull(withdrawalHolds.releasedAt)))
    .orderBy(asc(withdrawalHolds.createdAt))
    .limit(1);
  if (!hold) return null;
  // Whoever holds the account may be the one who took it: a freeze never says what it is about.
  // Nor does a shared bank account (spec 2026-12-05 §4.5): the page sees today's paused words.
  if (hold.reason === 'account_takeover' || hold.reason === 'same_bank')
    return 'review';
  return hold.reason as 'reversal' | 'in_debt' | 'unexpected_payout';
}

/** Whether the provider itself is checking one of the recipient's unfinished payouts. */
export function withdrawalInReview(
  db: Database,
  owner: string | PayoutOwner,
): Promise<boolean> {
  const whose = typeof owner === 'string' ? { profileId: owner } : owner;
  return guarded(async () => {
    const [row] = await db
      .select({ id: payouts.id })
      .from(payouts)
      .where(
        and(
          ownedBy(payouts, whose),
          inArray(payouts.status, ['REQUESTED', 'PROCESSING']),
          isNotNull(payouts.providerReviewAt),
        ),
      )
      .limit(1);
    return Boolean(row);
  });
}

/** A quote TipMe's own records already decide: never `ready`, which needs the partner. */
export type WithdrawalQuoteBlock = Exclude<
  WithdrawalQuoteResult,
  { state: 'ready' }
>;

/**
 * Everything a quote decides from TipMe's own records, before the payment partner: the switch,
 * holds, below zero and the active provider's payout route. `route` when nothing blocks. Money at
 * another provider no longer blocks (spec §8): the quote counts it, or says why it can't. For a
 * person or a business (R2-B), the same checks.
 */
async function quoteGate(
  db: Database,
  owner: PayoutOwner,
  active: PayoutReader,
  now: Date,
): Promise<
  | { block: WithdrawalQuoteBlock }
  | { route: Awaited<ReturnType<typeof payoutRoute>> }
> {
  if (await withdrawalsSwitchedOff(db))
    return { block: { state: 'paused', reason: 'switched_off' } };
  if ('organisationId' in owner) {
    const { organisationId } = owner;
    // Call S12: a suspended organisation's withdrawals wait, and the organisation sees "review".
    if (!(await guarded(() => organisationMayPayOut(db, organisationId))))
      return { block: { state: 'paused', reason: 'review' } };
    if ((await guarded(() => ownerAvailable(db, owner))) < 0n)
      return { block: { state: 'paused', reason: 'reversal' } };
    return guarded(() => organisationAnchor(db, organisationId, active, now));
  }
  const { hold, route } = await guarded(async () => ({
    hold: await activeHold(db, owner),
    route: await payoutRoute(db, { owner, provider: active, recheck: true }),
  }));
  if (hold) return { block: { state: 'paused', reason: hold } };
  // Q8 (R2-A): below zero after a reversal, withdrawals wait until it is back above zero.
  if ((await guarded(() => ownerAvailable(db, owner))) < 0n)
    return { block: { state: 'paused', reason: 'reversal' } };
  // P3: the active route decides the setup and bank states. The screen's one bank is the active
  // provider's, so without it no other provider's part can be checked as the same bank.
  const block = routeBlock(route);
  if (block) return { block };
  // A business's bank whose name is with staff, or that replaced another within 24 hours.
  if ('businessId' in owner) {
    const { businessId } = owner;
    const waits = await guarded(() =>
      businessBankBlock(db, {
        businessId,
        provider: recordedProviderName(active.name),
        now,
      }),
    );
    if (waits) return { block: waits };
  }
  return { route };
}

/**
 * The organisation's route the screen's bank is read from (Giving slice 3b, spec §8): its bank at
 * the active provider must have passed the name check and be out of a new bank's 24 hours
 * (`organisationBankBlock`), then the first of its accounts there, in withdrawal order, that can
 * carry a payout. With none, the first account's refusal says why (setting up, or no bank on it).
 */
async function organisationAnchor(
  db: Database | Tx,
  organisationId: string,
  active: PayoutReader,
  now: Date,
): Promise<{ block: WithdrawalQuoteBlock } | { route: Route }> {
  const bank = await organisationBankBlock(db, {
    organisationId,
    provider: active.name,
    now,
  });
  if (bank) return { block: { state: bank } };
  const routes = await organisationPayoutRoutes(db, {
    organisationId,
    provider: active,
  });
  const usable = routes.find((route) => routeBlock(route) === null);
  if (usable) return { route: usable };
  const [first] = routes;
  return {
    block: (first && routeBlock(first)) ?? {
      state: 'setup_needed',
      requirementsDue: [],
    },
  };
}

/**
 * The part of a quote TipMe's own records decide, for a live update (a signal, never a person
 * asking): the payment partner is never called and its cache is not read. `unchecked` means
 * nothing here stops a withdrawal, and only a full quote can say how much.
 */
export async function localWithdrawalQuote(
  db: Database,
  input: { profileId: string; providers: PayoutProviderSet },
): Promise<WithdrawalQuoteBlock | { state: 'unchecked' }> {
  const gate = await quoteGate(
    db,
    { profileId: input.profileId },
    input.providers.active,
    new Date(),
  );
  return 'block' in gate ? gate.block : { state: 'unchecked' };
}

type QuoteInput = {
  /** Every configured provider; the quote reads those in the owner's set (spec §5). */
  providers: PayoutProviderSet;
  onReadFailure?: ProviderReadFailureLog;
  /** Only for showing the quote; a request takes none and always asks the provider. */
  cache?: PartnerQuoteCache;
  /** The moment "today" is counted at (the Lagos calendar day); tests only. */
  now?: Date;
};

/** What the recipient can withdraw right now and, if nothing, why. Never moves money. */
export function withdrawalQuote(
  db: Database,
  input: QuoteInput & { profileId: string },
): Promise<WithdrawalQuoteResult> {
  return quoteFor(db, { profileId: input.profileId }, input);
}

/**
 * What a business can withdraw from its own balance (R2-B), the same quote as a person's: TipMe's
 * ledger (its `business_payable`) and the provider's balance of the business's own account. Only
 * an owner may ask; the caller checks that. Never moves money.
 */
export function businessWithdrawalQuote(
  db: Database,
  input: QuoteInput & { businessId: string },
): Promise<WithdrawalQuoteResult> {
  return quoteFor(db, { businessId: input.businessId }, input);
}

/**
 * What an organisation can withdraw (Giving slice 3b, spec §8): its ledger (`organisation_payable`,
 * less what is in flight and held) and each of its partner accounts at the configured providers,
 * receive-only first, under its own limits (§7). No partner quote cache (call S11): `cache` is
 * ignored. Who may ask is the caller's check (`mayWithdrawUnderLock` decides on the request). Never
 * moves money.
 */
export function organisationWithdrawalQuote(
  db: Database,
  input: QuoteInput & { organisationId: string },
): Promise<WithdrawalQuoteResult> {
  return quoteFor(db, { organisationId: input.organisationId }, input);
}

type Route = Awaited<ReturnType<typeof payoutRoute>>;
export type { Route as PayoutRoute };

/**
 * Whether a withdraw-only provider's part can be paid to the bank the screen shows (the active
 * provider's), P4 and P5. 'bank': a missing, pending, rejected or different bank there, which the
 * person fixes by adding their bank details again. 'partial': what the person can't fix (no account
 * reference, or the provider would pay the account out by itself). Neither is ever paid.
 */
function partRoute(route: Route, active: Route): 'ok' | 'bank' | 'partial' {
  if (!route.accountless && (!route.accountReference || !route.manualPayouts))
    return 'partial';
  const there = route.destination;
  // P5: an accountless provider with no bank row counts as the same bank, as today's pretend bank.
  if (!there) return route.accountless ? 'ok' : 'bank';
  if (there.status !== 'usable' || !active.destination) return 'bank';
  return sameBank(active.destination, there) ? 'ok' : 'bank';
}

/**
 * One place a withdrawal can draw from: a provider and the owner's route there (Giving slice 3b).
 * A person or a business has one per provider in its set; an organisation one per partner account,
 * at each configured provider (active first), its accounts in withdrawal order.
 */
type PartSource = {
  provider: PayoutReader;
  route: Route;
  /** For what is reserved out of it (`committedAtProvider`); only a person's or business's use it. */
  role: ProviderRole;
  /** The active provider's. */
  isActive: boolean;
  /** The route the screen's bank is read from: its account not set up is the owner's to finish (P3). */
  decides: boolean;
};

/**
 * The owner's part sources for a quote or a request, with why any route was passed over: 'bank'
 * (its bank isn't the one the screen shows) or 'partial' (what the owner can't fix). Read from
 * TipMe's own records; the provider is not asked.
 */
async function partSourcesOf(
  db: Database,
  owner: PayoutOwner,
  providers: PayoutProviderSet,
  anchor: Route,
): Promise<{
  sources: PartSource[];
  bankDetailsNeeded: boolean;
  partial: boolean;
  heldElsewhere: boolean;
}> {
  const { active } = providers;
  const sources: PartSource[] = [];
  let bankDetailsNeeded = false;
  let partial = false;
  const take = (source: PartSource, checked: boolean) => {
    const state = checked ? partRoute(source.route, anchor) : 'ok';
    // Never read, so never counted: this money can't go to the bank the screen shows.
    if (state === 'bank') bankDetailsNeeded = true;
    if (state === 'partial') partial = true;
    if (state === 'ok') sources.push(source);
  };
  if ('organisationId' in owner) {
    for (const provider of [active, ...providers.withdrawOnly]) {
      const isActive = provider === active;
      const routes = await organisationPayoutRoutes(db, {
        organisationId: owner.organisationId,
        provider,
      });
      for (const route of routes) {
        const decides =
          isActive &&
          route.accountReference === anchor.accountReference &&
          route.destination?.id === anchor.destination?.id;
        take(
          {
            provider,
            route,
            role: isActive ? 'active' : 'withdraw_only',
            isActive,
            decides,
          },
          !decides,
        );
      }
    }
    return { sources, bankDetailsNeeded, partial, heldElsewhere: false };
  }
  const reach = await ownerProviderSet(db, owner, providers);
  for (const provider of reach.providers) {
    const isActive = provider === active;
    const route = isActive
      ? anchor
      : await payoutRoute(db, { owner, provider });
    take(
      {
        provider,
        route,
        role: providerRoleIn(reach, provider, active),
        isActive,
        decides: isActive,
      },
      !isActive,
    );
  }
  return {
    sources,
    bankDetailsNeeded,
    partial,
    heldElsewhere: reach.heldElsewhere,
  };
}

/** What one part source carries of a full withdrawal. */
type QuotedPart = {
  provider: PayoutReader;
  route: Route;
  isActive: boolean;
  /** max(0, balance − queued at this provider, or at this account for an organisation) */
  availMinor: bigint;
  /** What it carries, after the parts before it in drain order and the ledger cap. */
  takeMinor: bigint;
  feeMinor: bigint;
};

/** A person's or a business's owner, the only ones with a partner quote cache (call S11). */
const cachedOwner = (owner: PayoutOwner): MoneyOwner | null =>
  'organisationId' in owner ? null : owner;

async function quoteFor(
  db: Database,
  owner: PayoutOwner,
  input: QuoteInput,
): Promise<WithdrawalQuoteResult> {
  const { active } = input.providers;
  const now = input.now ?? new Date();
  const gate = await quoteGate(db, owner, active, now);
  if ('block' in gate) return gate.block;
  const activeRoute = gate.route;
  const { ledger, found } = await guarded(async () => ({
    ledger: await ownerBalance(db, owner),
    found: await partSourcesOf(db, owner, input.providers, activeRoute),
  }));
  const ledgerMinor = ledger.availableMinor;
  const cacheOwner = cachedOwner(owner);
  const cache = cacheOwner ? input.cache : undefined;
  // Spec §5: each part in drain order takes what it can, until the ledger total is reached.
  let remaining = notNegative(ledgerMinor);
  let { partial } = found;
  const { bankDetailsNeeded } = found;
  const parts: QuotedPart[] = [];
  for (const { provider, route, role, isActive, decides } of found.sources) {
    const queuedMinor = await guarded(() =>
      committedAtProvider(
        db,
        owner,
        recordedProviderName(provider.name),
        role,
        route.accountReference,
      ),
    );
    const entries =
      cache && cacheOwner
        ? await safely(() =>
            cache.open({ provider: provider.name, ...cacheOwner }),
          )
        : null;
    const reader =
      entries && cacheOwner
        ? cachedReader(
            provider,
            entries,
            await guarded(() =>
              partnerStamp(db, { owner: cacheOwner, route, ledgerMinor }),
            ),
          )
        : provider;
    const take = (available: bigint) =>
      lower(remaining, notNegative(available - queuedMinor));
    const read = await readProvider(
      reader,
      route.accountReference ?? ownerId(owner),
      take,
      input.onReadFailure,
    );
    if (read.state === 'setup_needed') {
      // The route the screen's bank is read from is the owner's to finish, as today (P3).
      if (decides) return read;
      partial = true;
      continue;
    }
    if (read.state === 'unavailable') {
      partial = true;
      continue;
    }
    const takeMinor = take(read.availableMinor);
    remaining -= takeMinor;
    parts.push({
      provider,
      route,
      isActive,
      availMinor: notNegative(read.availableMinor - queuedMinor),
      takeMinor,
      feeMinor: read.feeMinor,
    });
  }
  // Nothing could be read at all: today's outage, not a ready quote of nothing.
  const [first, ...others] = parts;
  if (!first) return { state: 'provider_unavailable' };
  // P8: the fee is the one the part carrying the largest share quotes (the active provider's when
  // nothing can be carried), as that is the part a fee the owner pays comes off.
  const carrier = others.reduce(
    (best, part) =>
      part.takeMinor > best.takeMinor ||
      (best.takeMinor === 0n &&
        part.takeMinor === 0n &&
        part.isActive &&
        !best.isActive)
        ? part
        : best,
    first,
  );
  const providerMinor = parts.reduce((sum, part) => sum + part.availMinor, 0n);
  // Ruling R6: who pays can differ by provider (an unused top-up is held at one only), so every
  // provider read says its own; the screen decides for the amount typed (withdrawalFeeFor) from the
  // same split the request makes. The overall answer is the full balance's carrier's. A fee waiver
  // in force makes every part TipMe's. Not binding (W9): the request decides again under the owner
  // lock. One read after the other: a transaction is one connection.
  const payers: ('user' | 'tipme')[] = [];
  for (const part of parts) {
    const decision = await guarded(() =>
      feePayerFor(
        db,
        owner,
        part.route,
        part.provider.name,
        part.feeMinor,
        now,
      ),
    );
    payers.push(decision.payer);
  }
  const feePaidBy = payers[parts.indexOf(carrier)] ?? 'user';
  // You collect (Task 12, spec §8): a collect recipient's new-account limits lower what the quote
  // offers, as the request would refuse more. An organisation's own limits always do (§7, call
  // S10). Nothing for a direct recipient or a business.
  let ordinalToday = 1;
  let room: Awaited<ReturnType<typeof collectWithdrawalRoom>> | null = null;
  switch (ownerKind(owner)) {
    case 'person':
      ordinalToday =
        (await guarded(() => personsWithdrawalsToday(db, ownerId(owner), now)))
          .counted + 1;
      if (ledger.collecting)
        room = await guarded(() =>
          collectWithdrawalRoom(db, ownerId(owner), now),
        );
      break;
    case 'organisation':
      room = await guarded(() =>
        organisationWithdrawalRoom(db, ownerId(owner), now),
      );
      break;
    case 'business':
      break;
  }
  const withdrawable = parts.reduce((sum, part) => sum + part.takeMinor, 0n);
  // The flags say money is held back. When the providers read cover the whole ledger, none is,
  // whatever an unread provider holds. Compared before You collect's limits, which are not a
  // provider problem.
  const heldBack = withdrawable < notNegative(ledgerMinor);
  return {
    state: 'ready',
    withdrawableMinor: room
      ? notNegative(withinCollectLimits(withdrawable, room))
      : withdrawable,
    ...(ownerKind(owner) === 'person'
      ? { limitRoomMinor: room ? limitRoomOf(room) : null }
      : {}),
    ledgerMinor,
    providerMinor,
    feeMinor: carrier.feeMinor,
    capsMinor: parts
      .map((part) => part.takeMinor)
      .filter((minor) => minor > 0n),
    partial: partial && heldBack,
    bankDetailsNeeded: bankDetailsNeeded && heldBack,
    heldElsewhere: found.heldElsewhere,
    feePaidBy,
    feeParts: parts.map((part, index) => ({
      capMinor: part.availMinor,
      feeMinor: part.feeMinor,
      feePaidBy: payers[index] ?? 'user',
    })),
    ordinalToday,
    // Kept for the contract; nobody has free withdrawals now (owner, 25 Nov 2026).
    freePerDay: 0,
    destination: activeRoute.destination
      ? {
          bankName: activeRoute.destination.bankName,
          last4: activeRoute.destination.last4,
        }
      : { bankName: 'Pretend bank', last4: '0000' },
  };
}

/**
 * A person's withdrawal requests on the Lagos calendar day of `now` that were asked for and not
 * wholly failed (`counted`). The quote shows it as the Nth withdrawal.
 */
async function personsWithdrawalsToday(
  db: Database | Tx,
  profileId: string,
  now: Date,
): Promise<{ counted: number }> {
  const start = lagosDayStart(now);
  const end = new Date(start.getTime() + 86_400_000);
  // P7: a request is one withdrawal however many parts it has. It counts until every part failed.
  const result = await db.execute<{ counted: number }>(sql`
    SELECT count(*)::int AS counted
      FROM (
        SELECT 1
          FROM ${payouts}
         WHERE ${payouts.profileId} = ${profileId}
           AND ${payouts.createdAt} >= ${start.toISOString()}::timestamptz
           AND ${payouts.createdAt} < ${end.toISOString()}::timestamptz
         GROUP BY COALESCE(${payouts.withdrawalGroupId}, ${payouts.id})
        HAVING bool_or(${payouts.status} <> 'FAILED')
      ) r`);
  const row = result.rows[0];
  return { counted: row?.counted ?? 0 };
}

/**
 * Who pays a withdrawal's fee, and under which fee waiver rule (spec 2026-11-23 §4, W8). `waivedFeeMinor`
 * is the fee the account would have paid without the waiver (0 when today's rule had TipMe paying
 * anyway); a request stores it on the part that carries the fee.
 */
export interface FeeDecision {
  payer: 'user' | 'tipme';
  waiverId: string | null;
  waivedFeeMinor: bigint;
}

/**
 * Today's rule for who pays the partner's fee on a withdrawal asked for now, with no waiver.
 * Everyone pays it from the amount (the existing user-pays path): a person on every withdrawal
 * (owner, 25 Nov 2026; it replaces 18 Nov's two free a day) and a business since 12 Nov 2026. One
 * exception, TipMe paying: an unused top-up TipMe already sent to the account pays it
 * (fee-credits.ts, a read: nothing is claimed here), so that money is neither stranded nor counted
 * twice. When TipMe pays, the whole amount is sent, TipMe tops the fee up from the platform payment
 * reserve before the payout (coverFee, or an unused top-up), and books the partner's real fee as
 * its own cost when the payout is paid. The `business_payout_fee_absorbed` switch that once came
 * first for a business is now the business kind waiver rule (migration 0131).
 */
async function defaultFeePayer(
  db: Database | Tx,
  route: { accountReference: string | null },
  providerName: string,
  feeMinor: bigint,
): Promise<'user' | 'tipme'> {
  if (!route.accountReference || feeMinor <= 0n) return 'user';
  const credit = await freeFeeCredit(db, {
    accountRef: route.accountReference,
    provider: recordedProviderName(providerName),
    currency: 'NGN',
    feeMinor,
  });
  return credit ? 'tipme' : 'user';
}

/**
 * Who pays the partner's fee on a withdrawal asked for now (spec 2026-11-23 §4): a withdrawal fee
 * waiver in force for the owner (its account rule, else its kind's) makes TipMe pay; otherwise
 * today's rule (defaultFeePayer). Withdrawal waivers are never paused: their fee comes from the
 * payout reserve top-up, not the balance tip processing is charged to (W6). A payout keeps the rule
 * it was asked under (`fee_payer`, `fee_waiver_id`), so a waiver ending later changes nothing asked.
 */
async function feePayerFor(
  db: Database | Tx,
  owner: PayoutOwner,
  route: { accountReference: string | null },
  providerName: string,
  feeMinor: bigint,
  now: Date,
): Promise<FeeDecision> {
  // The waiver first, then today's rule, which a waiver still needs: only a fee the account would
  // have paid counts as waived (W8). One read after the other: a transaction is one connection.
  const waiver = await feeWaiverFor(db, { owner, fee: 'withdrawal', now });
  const payer = await defaultFeePayer(db, route, providerName, feeMinor);
  if (waiver.payer === 'tipme')
    return {
      payer: 'tipme',
      waiverId: waiver.ruleId,
      waivedFeeMinor: payer === 'user' ? feeMinor : 0n,
    };
  return { payer, waiverId: null, waivedFeeMinor: 0n };
}

/** What stands in for an account reference with the pretend provider, which has none. */
const ownerReference = (owner: MoneyOwner) => ownerId(owner);

/**
 * The reference the owner's balance at `provider` is read under, as the quote reads it: their
 * account reference there, or the owner's own id at an accountless (pretend) provider. Null when
 * they have no account there, so that provider holds nothing of theirs. Never asks the provider.
 */
export async function balanceReferenceAt(
  db: Database,
  owner: MoneyOwner,
  provider: PayoutReader,
): Promise<string | null> {
  const route = await guarded(() => payoutRoute(db, { owner, provider }));
  return route.accountless ? ownerReference(owner) : route.accountReference;
}

/**
 * What `provider` holds of the owner's now, for staff (Split accounts, spec §7): read under the
 * reference the quote uses, and through the quote's own cache entries when `cache` is given, so a
 * staff look shares the provider's rate limit with quotes instead of adding to it. No account
 * there: 0, and the provider is not asked. A failed read throws; the caller says which provider.
 */
export async function providerBalanceAt(
  db: Database,
  owner: MoneyOwner,
  provider: PayoutReader,
  input: { cache?: PartnerQuoteCache } = {},
): Promise<bigint> {
  const route = await guarded(() => payoutRoute(db, { owner, provider }));
  const reference = route.accountless
    ? ownerReference(owner)
    : route.accountReference;
  if (reference === null) return 0n;
  const { cache } = input;
  const entries = cache
    ? await safely(() => cache.open({ provider: provider.name, ...owner }))
    : null;
  if (!entries)
    return (await provider.payoutBalance(reference, BASE_CURRENCY))
      .availableMinor;
  const { availableMinor: ledgerMinor } = await guarded(() =>
    ownerBalance(db, owner),
  );
  const reader = cachedReader(
    provider,
    entries,
    await guarded(() => partnerStamp(db, { owner, route, ledgerMinor })),
  );
  // The cache keeps a balance only for an account that can pay out; any other is asked directly.
  if ((await reader.payoutCapability(reference)).status !== 'active')
    return (await provider.payoutBalance(reference, BASE_CURRENCY))
      .availableMinor;
  return (await reader.payoutBalance(reference, BASE_CURRENCY)).availableMinor;
}

type RequestInput = {
  amountMinor: bigint;
  idempotencyKey: string;
  /**
   * Who the quote the person confirmed showed paying the transfer fee (Ruling R6). Absent from a
   * screen loaded before this release: then the payer is decided here as it always was.
   */
  feePaidBy?: 'user' | 'tipme';
  /** Every configured provider; the request may be paid through those in the owner's set (§5). */
  providers: PayoutProviderSet;
  traceId?: string | null;
  onReadFailure?: ProviderReadFailureLog;
  /**
   * The acting person's withdrawal PIN (ADR-0017): checked for their own balance and for a business
   * they own, never for an organisation. Left out while the `withdrawal_pin` switch is on, the
   * withdrawal is refused.
   */
  pin?: WithdrawalPinEntry;
  /** The moment "today" is counted at (the Lagos calendar day); tests only. */
  now?: Date;
};

/**
 * What a request recorded. `payoutId` is part 1, or the only payout. `groupId` is null when one
 * provider paid it alone (P6). `parts` are in drain order, each with what it sends.
 */
export type RequestResult = {
  payoutId: string;
  status: string;
  replayed: boolean;
  groupId: string | null;
  parts: { payoutId: string; amountMinor: bigint; status: string }[];
};

/**
 * A recipient withdraws any amount up to what both TipMe's ledger and the providers' balances allow
 * (PR-008, spec §5). Every provider in the owner's set is read first, outside any transaction; then
 * the owner row is locked so two withdrawals at once can never overdraw, and holds are checked under
 * that lock so a concurrent one is seen. Under it the request is split across the providers, as few
 * payouts as possible in drain order, each part reserved against its own provider's balance. Nothing
 * is posted to the ledger until a provider confirms a part as paid: until then its amount is reserved,
 * and a failed part simply releases its own. No provider is asked to move money here: each part's
 * `payouts.start` job, committed with it, makes the worker do that. A replay returns the original
 * payouts whatever has changed since, and queues nothing.
 */
export function requestWithdrawal(
  db: Database,
  input: RequestInput & { profileId: string },
): Promise<RequestResult> {
  return requestFor(db, { profileId: input.profileId }, input);
}

/**
 * A business's own withdrawal (R2-B), from its `business_payable` balance to its own bank, through
 * exactly the person's path: the same states, idempotency, switch, holds, parts and start jobs, with
 * no new kind of partner call. The business row is the lock (as `reverseTip` takes it), so two at
 * once can never overdraw and a reversal is seen; below zero refuses `BALANCE_BELOW_ZERO` (Q8). Only
 * an owner of the business may ask, checked again under that lock, with their own withdrawal PIN.
 */
export function requestBusinessWithdrawal(
  db: Database,
  input: RequestInput & { businessId: string; userId: string },
): Promise<RequestResult> {
  return requestFor(db, { businessId: input.businessId }, input, input.userId);
}

/**
 * An organisation's withdrawal (Giving slice 3b, spec §6, §8): from its `organisation_payable` to
 * its checked bank, through the same path as a person's and a business's (states, idempotency,
 * switch, parts and start jobs). Its parts are its partner accounts, receive-only first; it pays
 * one ₦50 fee, on the largest part, and TipMe pays any other part's. Its own limits apply (§7). The
 * organisation row is the lock, under which `mayWithdrawUnderLock` decides who may ask (the owner,
 * or an HQ admin the owner allowed), and a suspension, a bank not yet passed or in its 24 hours
 * refuse. Writes `giving.withdrawal_requested` to the organisation's audit trail, its subject the
 * first part's payout.
 */
export function requestOrganisationWithdrawal(
  db: Database,
  input: RequestInput & { organisationId: string; userId: string },
): Promise<RequestResult> {
  return requestFor(
    db,
    { organisationId: input.organisationId },
    input,
    input.userId,
  );
}

/** One part the request may draw from: read, usable, and on the bank the screen shows. */
type ReadPart = {
  provider: PayoutReader;
  /** For what is reserved out of it (`committedAtProvider`). */
  role: ProviderRole;
  route: Route;
  availableMinor: bigint;
  feeMinor: bigint;
};

/**
 * What every part source can carry, read outside any transaction (P9). A route that can't reach
 * the bank the screen shows is never read, so never sent to (P4, P5). One that can't be read
 * counts as 0, and `unreadable` says so for the refusal.
 */
async function readRequestParts(
  db: Database,
  owner: PayoutOwner,
  input: RequestInput,
): Promise<{ parts: ReadPart[]; unreadable: boolean }> {
  const { active } = input.providers;
  const now = input.now ?? new Date();
  // P3: the route the screen's bank is read from decides the setup and bank states. An
  // organisation's also needs its bank checked and out of its 24 hours (spec §8).
  const anchored = await guarded(
    async (): Promise<{ block: WithdrawalQuoteBlock } | { route: Route }> => {
      if ('organisationId' in owner)
        return organisationAnchor(db, owner.organisationId, active, now);
      const route = await payoutRoute(db, {
        owner,
        provider: active,
        recheck: true,
      });
      const block = routeBlock(route);
      return block ? { block } : { route };
    },
  );
  if ('block' in anchored) {
    if (anchored.block.state === 'setup_needed')
      throw new OperationError('PAYOUT_SETUP_NEEDED');
    throw new OperationError('PAYOUT_DESTINATION_NEEDED');
  }
  const { sources } = await guarded(() =>
    partSourcesOf(db, owner, input.providers, anchored.route),
  );
  const parts: ReadPart[] = [];
  let unreadable = false;
  for (const { provider, route, role, decides } of sources) {
    const read = await readProvider(
      provider,
      route.accountReference ?? ownerId(owner),
      // The fee for the most this part could carry; the part is decided under the lock.
      (available) => lower(input.amountMinor, notNegative(available)),
      input.onReadFailure,
    );
    if (read.state === 'setup_needed') {
      if (decides) throw new OperationError('PAYOUT_SETUP_NEEDED');
      continue;
    }
    if (read.state === 'unavailable') {
      unreadable = true;
      continue;
    }
    parts.push({
      provider,
      role,
      route,
      availableMinor: read.availableMinor,
      feeMinor: read.feeMinor,
    });
  }
  return { parts, unreadable };
}

async function requestFor(
  db: Database,
  owner: PayoutOwner,
  input: RequestInput,
  actingUserId?: string,
): Promise<RequestResult> {
  const traceId = input.traceId ?? activeTraceId();
  const now = input.now ?? new Date();
  const kind = ownerKind(owner);
  // Not the bank account: a retry after a bank change replays the payouts in flight, which keep the
  // destinations they recorded. The new account is for the next withdrawal. A person's stays as it
  // always was; a business's or an organisation's names its kind, so a key can never cross owners.
  const amount = input.amountMinor.toString();
  const fingerprint = createHash('sha256')
    .update(
      JSON.stringify(
        kind === 'person'
          ? ['withdrawal', ownerId(owner), amount]
          : ['withdrawal', kind, ownerId(owner), amount],
      ),
    )
    .digest('hex');
  // P6: part 1 carries the client's key; a replay finds it and returns the whole group.
  const replayIn = async (
    reader: Pick<Database, 'select'>,
  ): Promise<RequestResult | null> => {
    const [existing] = await reader
      .select()
      .from(payouts)
      .where(eq(payouts.idempotencyKey, input.idempotencyKey));
    if (!existing) return null;
    if (existing.requestFingerprint !== fingerprint)
      throw new OperationError('IDEMPOTENCY_CONFLICT');
    const group = existing.withdrawalGroupId
      ? await reader
          .select({
            id: payouts.id,
            amountMinor: payouts.amountMinor,
            status: payouts.status,
          })
          .from(payouts)
          .where(eq(payouts.withdrawalGroupId, existing.withdrawalGroupId))
          .orderBy(asc(payouts.groupPart))
      : [existing];
    return {
      payoutId: existing.id,
      status: existing.status as string,
      replayed: true,
      groupId: existing.withdrawalGroupId,
      parts: group.map((part) => ({
        payoutId: part.id,
        amountMinor: part.amountMinor,
        status: part.status as string,
      })),
    };
  };
  // Before any provider read: a retry must get its payouts even when a provider is down.
  const earlier = await guarded(() => replayIn(db));
  if (earlier) return earlier;
  if (input.amountMinor <= 0n) throw new OperationError('INVALID_INPUT');
  // Only an owner of the business, or one allowed to withdraw for the organisation, acts for it:
  // asked before any provider read, and under the lock.
  const ownerCheck = async (reader: Database | Tx): Promise<void> => {
    switch (kind) {
      case 'person':
        return;
      case 'business':
        if (!actingUserId) throw new OperationError('NOT_A_MANAGER');
        await managerOf(reader, actingUserId, ownerId(owner), {
          owner: true,
        });
        return;
      case 'organisation':
        if (!actingUserId)
          throw new OperationError('GIVING_WITHDRAW_NOT_ALLOWED');
        await mayWithdrawUnderLock(reader, actingUserId, ownerId(owner));
        // R2-B's rule for a business's owners: an asker whose account is frozen as taken over waits.
        await refuseAskerUnderTakeover(reader, actingUserId);
        // Call S12: a suspended organisation's money waits.
        if (!(await organisationMayPayOut(reader, ownerId(owner))))
          throw new OperationError('WITHDRAWALS_PAUSED');
        return;
    }
  };
  await guarded(() => ownerCheck(db));
  // Before any provider read: while off nothing about this request needs one.
  if ((await withdrawalsSwitchState(db)).paused)
    throw new OperationError('WITHDRAWALS_SWITCHED_OFF');
  // ADR-0017: the acting person's PIN, after the replay (a retry of an accepted request is never
  // judged) and before anything is read or written for this one. A wrong try is committed before it
  // throws. `ownerCheck` refused a business's request with nobody acting.
  const pinHolder: PinHolder | null =
    kind === 'person'
      ? { profileId: ownerId(owner) }
      : kind === 'business' && actingUserId
        ? { userId: actingUserId }
        : null;
  const pinVersion = pinHolder
    ? await checkWithdrawalPin(db, { ...pinHolder, pin: input.pin, now })
    : null;
  const read = await readRequestParts(db, owner, input);

  return guarded(() =>
    db.transaction(async (tx) => {
      switch (kind) {
        case 'business': {
          const [business] = await tx
            .select({ id: businesses.id })
            .from(businesses)
            .where(eq(businesses.id, ownerId(owner)))
            .for('update');
          if (!business) throw new OperationError('NOT_A_MANAGER');
          break;
        }
        case 'organisation': {
          const [organisation] = await tx
            .select({ id: givingOrganisations.id })
            .from(givingOrganisations)
            .where(eq(givingOrganisations.id, ownerId(owner)))
            .for('update');
          if (!organisation)
            throw new OperationError('GIVING_WITHDRAW_NOT_ALLOWED');
          break;
        }
        case 'person':
          await tx
            .select({ id: profiles.id })
            .from(profiles)
            .where(eq(profiles.id, ownerId(owner)))
            .for('update');
          break;
      }
      const afterLock = await replayIn(tx);
      if (afterLock) return afterLock;
      // G1 item 4, under the lock and after the replay (fix round 1, M2): a name changed since the
      // route was read is seen, and a retry of a request already accepted still gets its answer.
      if (
        kind === 'person' &&
        (await collectNameRecheckPending(tx, ownerId(owner)))
      )
        throw new OperationError('PAYOUT_DESTINATION_NEEDED');
      // Under the lock: an owner removed (or an admin no longer allowed) meanwhile can no longer
      // take the money, and a suspension that committed meanwhile is seen.
      await ownerCheck(tx);
      // Under the lock too, and read for real: a switch that can't be read refuses here.
      if ((await withdrawalsSwitchState(tx)).paused)
        throw new OperationError('WITHDRAWALS_SWITCHED_OFF');
      // The PIN that was right is still the one set: not replaced, locked or newly asked for since.
      if (pinHolder)
        await assertWithdrawalPin(tx, {
          ...pinHolder,
          version: pinVersion,
          now,
        });
      if (await activeHold(tx, owner))
        throw new OperationError('WITHDRAWALS_PAUSED');
      // An organisation's bank under review, refused or in its 24 hours since the read: refused.
      if (
        kind === 'organisation' &&
        (await organisationBankBlock(tx, {
          organisationId: ownerId(owner),
          provider: input.providers.active.name,
          now,
        }))
      )
        throw new OperationError('PAYOUT_DESTINATION_NEEDED');
      // A business's bank the same: its name with staff, or in its 24 hours after a change.
      if (
        kind === 'business' &&
        (await businessBankBlock(tx, {
          businessId: ownerId(owner),
          provider: recordedProviderName(input.providers.active.name),
          now,
        }))
      )
        throw new OperationError('PAYOUT_DESTINATION_NEEDED');
      const { availableMinor, collecting } = await ownerBalance(tx, owner);
      // Q8: a reversal after the money left can take the balance below zero. Nothing more leaves
      // until it is back; nothing is collected automatically. Under the lock reverseTip also takes.
      if (availableMinor < 0n) throw new OperationError('BALANCE_BELOW_ZERO');
      // Each part's own balance, less what is promised out of it there and not yet gone
      // (`queued_P` plus open Pro balance payments, `committedAtProvider`; an organisation's per
      // account). Under the lock, so a request that committed meanwhile is seen: two at once never
      // spend the same money (Review Focus 2).
      const capsMinor: bigint[] = [];
      for (const part of read.parts)
        capsMinor.push(
          notNegative(
            part.availableMinor -
              (await committedAtProvider(
                tx,
                owner,
                recordedProviderName(part.provider.name),
                part.role,
                part.route.accountReference,
              )),
          ),
        );
      const providersMinor = capsMinor.reduce((sum, cap) => sum + cap, 0n);
      const withdrawable = lower(availableMinor, providersMinor);
      // P9 (T6-R2): more than the ledger holds is too little money, whatever could be read. Within
      // the ledger, an unread provider might have covered it, so it is an outage.
      if (input.amountMinor > withdrawable)
        throw new OperationError(
          input.amountMinor <= availableMinor && read.unreadable
            ? 'PAYOUT_PROVIDER_UNAVAILABLE'
            : 'INSUFFICIENT_BALANCE',
        );
      // You collect (Task 12, spec §8): a collect recipient's first withdrawal is capped, and their
      // Lagos day limited until ID checks exist, on the request's total. An organisation's own
      // limits (§7, call S10) are held the same way. Under the owner lock, so two at once can't
      // both use the same room. A direct recipient and a business have no such limits.
      switch (kind) {
        case 'person':
          if (collecting)
            refuseOverCollectLimits(
              input.amountMinor,
              await collectWithdrawalRoom(tx, ownerId(owner), now),
            );
          break;
        case 'organisation':
          refuseOverCollectLimits(
            input.amountMinor,
            await organisationWithdrawalRoom(tx, ownerId(owner), now),
          );
          break;
        case 'business':
          break;
      }
      // The smallest tip is the smallest withdrawal (owner, 14 Nov 2026), for a person and a
      // business alike, except to take all that can be taken: nobody is left with money they
      // cannot withdraw, or an account they cannot close.
      if (belowWithdrawalMinimum(input.amountMinor, withdrawable))
        throw new OperationError('WITHDRAWAL_TOO_SMALL');
      // As few payouts as possible, in drain order; a part under the minimum only to empty its
      // provider (spec §5). Taking everything is always allowed, also when the ledger, not a
      // provider, is what runs out: then each provider carries what the quote said it would (its
      // take in drain order), so every part empties what it can give.
      // The same split the screen asks withdrawalFeeFor about (Ruling R6), so both agree on who pays.
      const allocation = requestAllocation(
        input.amountMinor,
        capsMinor,
        withdrawable,
      );
      if (!allocation) throw new OperationError('WITHDRAWAL_TOO_SMALL');
      const chosen = read.parts.flatMap((part, index) => {
        const amountMinor = allocation[index] ?? 0n;
        return amountMinor > 0n ? [{ ...part, index, amountMinor }] : [];
      });
      // The fee is decided once for the request (spec §5): whoever pays it pays it once, off the
      // largest part (the first in drain order among equals), so the small parts never fall below
      // it. TipMe pays every other part's fee. A person pays it from the amount chosen on every
      // request, however many parts it has (owner, 25 Nov 2026). A business: one fee under its own
      // rule (owner, 12 and 23 Nov 2026); an organisation the same (spec §6). Decided here under the
      // owner lock. Nothing can be sent when the largest part is not more than its fee. Found by its
      // part's place: an organisation's parts may share a provider.
      const carrierIndex = feeCarrierIndex(allocation);
      const carrier = chosen.find((part) => part.index === carrierIndex);
      if (!carrier) throw new OperationError('INSUFFICIENT_BALANCE');
      // Under a fee waiver every part is TipMe's and records the rule; only the carrier records the
      // one fee the account would have paid (W8, spec §7a).
      const decision = await feePayerFor(
        tx,
        owner,
        carrier.route,
        carrier.provider.name,
        carrier.feeMinor,
        now,
      );
      // Ruling R6: never a fee the person didn't see. A top-up used up, or a waiver started or
      // ended, since the quote: nothing is recorded, and the screen shows the new fee to confirm again.
      // TODO(next release): require feePaidBy. A screen from before R6 sends none, and is decided
      // here without the check, so it can still be charged a fee it didn't show.
      if (input.feePaidBy !== undefined && input.feePaidBy !== decision.payer)
        throw new OperationError('WITHDRAWAL_FEE_CHANGED');
      const userPaid =
        decision.payer === 'user'
          ? userPaidWithdrawal({
              chosenMinor: carrier.amountMinor,
              feeMinor: carrier.feeMinor,
            })
          : null;
      if (decision.payer === 'user' && !userPaid)
        throw new OperationError('WITHDRAWAL_BELOW_FEE');
      for (const part of chosen) {
        const destinationId = part.route.destination?.id;
        if (!destinationId) continue;
        // Held until commit: a bank change waits, and no part ever records a replaced account.
        const [current] = await tx
          .select({ id: payoutDestinations.id })
          .from(payoutDestinations)
          .where(
            and(
              eq(payoutDestinations.id, destinationId),
              eq(payoutDestinations.status, 'usable'),
              isNull(payoutDestinations.replacedAt),
            ),
          )
          .for('share');
        if (!current) throw new OperationError('PAYOUT_DESTINATION_NEEDED');
      }
      // P6: one part alone leaves the group NULL, so the common path does not change.
      const groupId = chosen.length > 1 ? newId() : null;
      const recorded: RequestResult['parts'] = [];
      for (const [index, part] of chosen.entries()) {
        const payoutId = newId();
        const paysFee = part === carrier && userPaid;
        const amountMinor = paysFee ? userPaid.sendMinor : part.amountMinor;
        const inserted = await tx
          .insert(payouts)
          .values({
            id: payoutId,
            ...payoutOwnerColumns(owner),
            currency: 'NGN',
            amountMinor,
            feePayer: paysFee ? 'user' : 'tipme',
            userFeeMinor: paysFee ? userPaid.feeMinor : 0n,
            feeWaiverId: decision.waiverId,
            waivedFeeMinor: part === carrier ? decision.waivedFeeMinor : 0n,
            status: 'REQUESTED',
            // Client keys are UUIDs, so `<key>:<n>` never meets another request's key (P6).
            idempotencyKey:
              index === 0
                ? input.idempotencyKey
                : `${input.idempotencyKey}:${index + 1}`,
            requestFingerprint: fingerprint,
            provider: recordedProviderName(part.provider.name),
            destinationId: part.route.destination?.id ?? null,
            feeMinor: part.feeMinor,
            accountReference: part.route.accountReference,
            withdrawalGroupId: groupId,
            groupPart: groupId ? index + 1 : null,
          })
          .onConflictDoNothing({ target: payouts.idempotencyKey })
          .returning({ id: payouts.id });
        if (inserted.length === 0) {
          // Part 1's key was taken meanwhile: that request's payouts are the answer. Any later
          // part's conflict means a key that is not this request's, so nothing is kept.
          const raced = index === 0 ? await replayIn(tx) : null;
          if (raced) return raced;
          throw new OperationError('IDEMPOTENCY_CONFLICT');
        }
        await recordTransition(tx, {
          entityType: 'payout',
          entityId: payoutId,
          fromStatus: null,
          toStatus: 'REQUESTED',
          cause: 'system',
          traceId,
        });
        await enqueueOutbox(tx, {
          eventType: PAYOUT_START_EVENT,
          aggregateId: payoutId,
          payload: { payoutId, ...owner },
        });
        recorded.push({ payoutId, amountMinor, status: 'REQUESTED' });
      }
      const [first] = recorded as [RequestResult['parts'][number]];
      // Giving slice 3b: who asked, in the organisation's own trail (Task 13 reads it for the
      // notices). Ids only; one row per request, on its first part.
      if (kind === 'organisation')
        await recordGivingAudit(tx, {
          organisationId: ownerId(owner),
          actorUserId: actingUserId ?? null,
          action: 'giving.withdrawal_requested',
          subjectId: first.payoutId,
          now,
        });
      return {
        payoutId: first.payoutId,
        status: 'REQUESTED',
        replayed: false,
        groupId,
        parts: recorded,
      };
    }),
  );
}
