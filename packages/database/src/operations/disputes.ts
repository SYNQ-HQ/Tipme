import { createHash } from 'node:crypto';
import {
  buildDisputeFeePosting,
  buildDisputeLossPosting,
  disputeRecovery,
  disputeStatusAfter,
  dollarDisputeHold,
  type DisputeStatus,
} from '@tipme/domain';
import {
  and,
  asc,
  eq,
  inArray,
  isNotNull,
  isNull,
  lte,
  or,
  sql,
} from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import {
  collectTransfers,
  disputes,
  shareTransfers,
  ledgerAccounts,
  ledgerEntries,
  ledgerTransactions,
  oauthApps,
  tipRefunds,
  paymentAttempts,
  profiles,
  providerEvents,
  tips,
} from '../schema.js';
import { recordTipEvent } from './api-events.js';
import {
  appBalanceIn,
  balanceIn,
  disputeHeldSql,
  disputeReviewSql,
} from './balance.js';
import {
  appFeeBackKey,
  matchCollectAttempt,
  reduceUnsentShare,
  releaseHeldShare,
  repayAppShortfall,
  sharePosition,
  takeUnsentShare,
  type SharePosition,
} from './collect-transfers.js';

/** A tip's transfer (sharePosition only reads those): it names its tip and profile. */
type CollectTransferRow = typeof collectTransfers.$inferSelect & {
  tipId: string;
  profileId: string;
};
import { tellDisputeHold } from './dispute-hold.js';
import { dollarsText } from './dollar-charge.js';
import {
  paidDollars,
  postDollarLoss,
  type PaidDollars,
} from './dollar-money-back.js';
import { dollarExchangeOpen } from './dollar-state.js';
import { guarded, OperationError } from './errors.js';
import { newId } from './ids.js';
import { moneyText } from './collect-reserve.js';
import { openIssue } from './issues.js';
import { postLedgerTransaction } from './ledger.js';
import { jsonSafe } from './provider-events.js';
import { scheduleCollectRecover } from './share-transfers.js';
import {
  refundPullBackHeld,
  tellRefundAndDispute,
  yieldRefundsToLostDispute,
} from './tip-refunds.js';
import { queueReferralCheck } from './referral-check.js';

/*
 * You collect (plan Task 9, spec §6.2, R4, R6, P13, P14, P20, P27). A dispute on a tip TipMe
 * collected is TipMe's: the partner charges TipMe's account. Each partner event is stored once and
 * folded into one `disputes` row (out-of-order safe: `disputeStatusAfter`). Then the dispute is
 * advanced as far as it can go:
 *
 *   open      the share is held: proven unmoved (never sent, or its last send definitely refused)
 *             → `review` (reason `dispute`); moved → that amount of the recipient's balance
 *             (`held_minor`, R4) and a notice; in flight → nothing until its read-back settles it
 *             (Review Focus 3, P26), then one of those. A business's share still in TipMe's balance
 *             (its `collect_sweep`) is not sent while the dispute is unsettled (R3).
 *   won       the hold is released (P20); the fee stays an expense.
 *   closed    no ruling (the partner's `prevented` reads as closed: the supporter got their money
 *             back by refund, which the refund event books). No loss, no notice, and no release
 *             that would pay the same money twice: the hold is kept for the refund (P28) and staff
 *             are told. TipMe's refund of the tip, once paid, consumes the hold and settles the
 *             dispute in the refund's own booking (Task 10, `tip-refunds.ts`). With no refund for
 *             the tip after CLOSED_HOLD_KEPT_MS it is released and the dispute settled.
 *   lost      recovered from what TipMe still holds or can take back first (disputeRecovery): the
 *             person's held share is cancelled (or reduced), or a `back` transfer takes what is still
 *             in their account (the transfer machine sends it); then the business's unswept share;
 *             then the loss is booked (`dispute_loss.<id>`, a reversal of the payment) and TipMe
 *             absorbs the rest. A business share already swept is absorbed and raised to staff.
 *             Nothing changes unless the loss can be booked in the payment's currency. Waiting a
 *             day on money in flight raises `dispute_waiting.<id>`.
 *
 * Tips from abroad (ADR-0018): the card was charged dollars, so the dispute is compared in cents
 * (`dollar_minor`) with that charge. `amount_minor` is the naira at stake for the creator (their net in
 * proportion, never above it), so every step below holds and takes back naira as for any tip. Before the
 * dollars are exchanged there is no share to hold: an unsettled dispute keeps the tip out of an exchange.
 * A dispute in another currency than the charge can't be compared: the whole share is held, nothing is
 * booked and staff are told.
 *
 * Every step is conditional and idempotent; the transfer sweep (`runDisputeSteps`) retries what
 * could not be done yet. The partner documents no dispute fee field, so a fee is booked only when
 * one is reported, in its currency; otherwise `dispute_fee_unposted` asks staff (R6). Never $15 on a
 * guess.
 */

/** The partner's dispute event as the adapter normalises it (Task 5). Structural, as ADR-0004. */
export interface CollectDisputeEvent {
  eventId: string;
  eventType: string;
  partnerDisputeId: string;
  chargeReference: string | null;
  providerReference: string | null;
  operationReference: string | null;
  status: DisputeStatus;
  amountMinor: bigint;
  currency: string;
  reason: string | null;
  respondBy: Date | null;
  feeMinor: bigint | null;
  feeCurrency: string | null;
  occurredAt: Date;
}

export type DisputeOutcome =
  'opened' | 'updated' | 'won' | 'lost' | 'duplicate' | 'unmatched' | 'stale';

type DisputeRow = typeof disputes.$inferSelect;

/** How long before evidence is due staff get a reminder. */
const DEADLINE_NOTICE_MS = 48 * 3_600_000;
/**
 * A closed dispute's hold is kept this long for the refund that may book it (P28: Task 10 releases
 * or consumes it); with no refund for the tip by then, it is released.
 */
export const CLOSED_HOLD_KEPT_MS = 14 * 24 * 3_600_000;
/** A lost dispute waiting this long on a transfer in flight is raised to staff. */
const LOST_WAITING_ALERT_MS = 24 * 3_600_000;
const SWEEP_LIMIT = 100;

const min = (a: bigint, b: bigint) => (a < b ? a : b);

/** "₦9,500", or "₦9,500.50" with kobo: as the mail templates write naira. */
function naira(minor: bigint): string {
  const kobo = minor % 100n;
  const whole = new Intl.NumberFormat('en').format(minor / 100n);
  return `₦${whole}${kobo === 0n ? '' : `.${String(kobo).padStart(2, '0')}`}`;
}

/**
 * What is held for disputes on a recipient's tips still open (spec §6.2, §10; Task 14's "A payment
 * to you is being questioned"). Never negative. Two parts that never name the same money:
 * - held from their balance: the balance's own dispute sum (disputeHeldSql, one builder, so the two
 *   never drift; R5-I1), over disputes not yet settled (a closed dispute's hold kept for a refund is
 *   never told, P28);
 * - shares never moved, held in review for a dispute (RM11): in `held_for_recipients`, and so not
 *   counted as kept or on its way (heldParts).
 */
export async function collectDisputeHeldMinor(
  db: Database | Tx,
  profileId: string,
): Promise<bigint> {
  const result = await db.execute<{ held: string }>(sql`
    SELECT (${disputeHeldSql(profileId, { openOnly: true })}
            + ${disputeReviewSql(sql`${profileId}`)})::text AS held`);
  return BigInt(result.rows[0]?.held ?? '0');
}

export { disputeHoldCopy } from './dispute-hold.js';

const FINAL: ReadonlySet<DisputeStatus> = new Set(['won', 'lost', 'closed']);

const outcomeOf = (status: DisputeStatus): DisputeOutcome =>
  status === 'won' ? 'won' : status === 'lost' ? 'lost' : 'updated';

/**
 * One partner event about a dispute on a collect tip. Matched to the tip as every platform event is
 * (R2); stored once (the partner's event id); folded into the dispute row; then advanced. A repeat
 * delivery is `duplicate`; an older event that changes nothing is `stale`.
 */
export function applyDisputeEvent(
  db: Database,
  i: { event: CollectDisputeEvent; provider: string; now: Date },
): Promise<{ outcome: DisputeOutcome }> {
  return guarded(async () => {
    const { event, now } = i;
    const attemptId = await matchCollectAttempt(db, {
      providerReference: event.providerReference,
      operationReference: event.operationReference,
      chargeReference: event.chargeReference,
    });
    if (!attemptId) return { outcome: 'unmatched' };
    const [tip] = await db
      .select({ id: tips.id, profileId: tips.profileId })
      .from(paymentAttempts)
      .innerJoin(tips, eq(tips.intentId, paymentAttempts.intentId))
      .where(eq(paymentAttempts.id, attemptId));
    const folded = await db.transaction(async (tx) => {
      const payload = jsonSafe(event);
      const stored = await tx
        .insert(providerEvents)
        .values({
          id: newId(),
          provider: i.provider,
          providerEventId: event.eventId,
          eventType: event.eventType,
          signatureVerified: true,
          payloadHash: createHash('sha256')
            .update(JSON.stringify(payload))
            .digest('hex'),
          payload,
          attemptId,
          processedAt: now,
        })
        .onConflictDoNothing({
          target: [providerEvents.provider, providerEvents.providerEventId],
        })
        .returning({ id: providerEvents.id });
      if (!stored[0]) return { outcome: 'duplicate' as const, disputeId: null };
      if (!tip) {
        // A collect payment with no tip should not exist: the event is kept, and a person looks.
        await openIssue(tx, {
          dedupeKey: `dispute_no_tip.${event.partnerDisputeId}`,
          kind: 'dispute_opened',
          subject: { attemptId },
          note: `Dispute ${event.partnerDisputeId} names collect payment ${attemptId}, which has no tip. Nothing was held or booked.`,
          now,
        });
        return { outcome: 'unmatched' as const, disputeId: null };
      }
      const disputeId = newId();
      const dollars = await paidDollars(tx, tip.id);
      const inserted = await tx
        .insert(disputes)
        .values({
          id: disputeId,
          provider: i.provider,
          partnerDisputeId: event.partnerDisputeId,
          tipId: tip.id,
          ...stakeOf(event, dollars),
          reason: event.reason,
          status: event.status,
          respondBy: event.respondBy,
          decidedAt: FINAL.has(event.status) ? now : null,
          lastEventAt: event.occurredAt,
          createdAt: now,
          updatedAt: now,
        })
        .onConflictDoNothing({ target: disputes.partnerDisputeId })
        .returning({ id: disputes.id });
      const [row] = await tx
        .select()
        .from(disputes)
        .where(eq(disputes.partnerDisputeId, event.partnerDisputeId))
        .for('update');
      if (!row) throw new Error('dispute vanished');
      // One partner dispute is about one charge: an event naming another tip changes nothing.
      if (row.tipId !== tip.id)
        return { outcome: 'stale' as const, disputeId: null };
      let outcome: DisputeOutcome;
      if (inserted[0]) {
        outcome = event.status === 'open' ? 'opened' : outcomeOf(event.status);
        await openIssue(tx, {
          dedupeKey: `dispute_opened.${row.id}`,
          kind: 'dispute_opened',
          subject: { tipId: tip.id, attemptId },
          note: `Dispute ${event.partnerDisputeId}: ${disputedWords(event, dollars)}${event.reason ? `, reason ${event.reason}` : ''}. ${event.respondBy ? `Respond by ${event.respondBy.toISOString()}.` : 'The partner gives no response deadline.'}`,
          now,
        });
        // Referrals (owner, 18 Dec 2026): a disputed tip counts toward no later stage. Queued.
        await queueReferralCheck(tx, { tipId: tip.id }, `dispute.${row.id}`);
      } else {
        const status = disputeStatusAfter(
          row.status as DisputeStatus,
          event.status,
        );
        const newer = event.occurredAt > row.lastEventAt;
        outcome =
          status !== row.status
            ? outcomeOf(status)
            : newer
              ? 'updated'
              : 'stale';
        if (outcome !== 'stale')
          await tx
            .update(disputes)
            .set({
              status,
              ...(FINAL.has(status) && !row.decidedAt
                ? { decidedAt: now }
                : {}),
              ...(newer
                ? {
                    lastEventAt: event.occurredAt,
                    ...(event.respondBy ? { respondBy: event.respondBy } : {}),
                    ...(event.reason ? { reason: event.reason } : {}),
                  }
                : {}),
              updatedAt: now,
            })
            .where(eq(disputes.id, row.id));
      }
      await bookFee(tx, row, event, now);
      await tx
        .update(providerEvents)
        .set({ processingOutcome: `dispute_${outcome}` })
        .where(eq(providerEvents.id, stored[0].id));
      return { outcome, disputeId: row.id };
    });
    // Best effort now; the transfer sweep finishes whatever is left (runDisputeSteps).
    if (folded.disputeId) await advanceDispute(db, folded.disputeId, now);
    return { outcome: folded.outcome };
  });
}

/** What a dispute row stores as disputed: as reported, or for a tip from abroad see the header. */
function stakeOf(
  event: CollectDisputeEvent,
  dollars: PaidDollars | null,
): { amountMinor: bigint; currency: string; dollarMinor?: bigint } {
  if (!dollars)
    return { amountMinor: event.amountMinor, currency: event.currency };
  if (event.currency !== dollars.charge.currency)
    return { amountMinor: dollars.netMinor, currency: 'NGN' };
  return {
    amountMinor: dollarDisputeHold({
      netMinor: dollars.netMinor,
      disputedMinor: event.amountMinor,
      totalMinor: dollars.charge.totalMinor,
    }),
    currency: 'NGN',
    dollarMinor: event.amountMinor,
  };
}

/** The same for staff. */
function disputedWords(
  event: CollectDisputeEvent,
  dollars: PaidDollars | null,
): string {
  if (!dollars) return `${naira(event.amountMinor)} ${event.currency}`;
  const charged = dollarsText(dollars.charge.totalMinor);
  return event.currency === dollars.charge.currency
    ? `${dollarsText(event.amountMinor)} of the ${charged} charged for a tip from abroad`
    : `${moneyText(event.amountMinor, event.currency)}, but the tip was charged ${charged}`;
}

/**
 * The partner's dispute fee, TipMe's own cost (R6): booked once, in the currency reported, and kept
 * whatever the ruling. With none reported, staff are asked to post it by hand (one issue).
 */
async function bookFee(
  tx: Tx,
  row: DisputeRow,
  event: CollectDisputeEvent,
  now: Date,
): Promise<void> {
  const reported =
    event.feeMinor !== null &&
    event.feeMinor > 0n &&
    event.feeCurrency !== null &&
    /^[A-Z]{3}$/.test(event.feeCurrency);
  if (reported && row.feeMinor === null) {
    await tx
      .update(disputes)
      .set({
        feeMinor: event.feeMinor,
        feeCurrency: event.feeCurrency,
        updatedAt: now,
      })
      .where(eq(disputes.id, row.id));
    await postLedgerTransaction(tx, {
      operationType: 'dispute_fee',
      operationKey: `dispute_fee.${row.id}`,
      currency: event.feeCurrency!,
      tipId: row.tipId,
      traceId: null,
      lines: buildDisputeFeePosting({ feeMinor: event.feeMinor! }),
    });
    return;
  }
  if (row.feeMinor === null && !reported)
    await openIssue(tx, {
      dedupeKey: `dispute_fee_unposted.${row.id}`,
      kind: 'dispute_fee_unposted',
      subject: { tipId: row.tipId },
      note: `Dispute ${row.partnerDisputeId}: the partner reported no fee. Check the fee it took from TipMe's balance and in which currency.`,
      now,
    });
}

/**
 * Fix round 1 (I1): locks the dispute's tip row, before the dispute row. A refund ask (askTipRefund)
 * locks the tip first too, so a hold released here and a refund counting on that hold are never both
 * committed with the money reserved by nothing.
 */
export async function lockDisputeTip(tx: Tx, disputeId: string): Promise<void> {
  const [found] = await tx
    .select({ tipId: disputes.tipId })
    .from(disputes)
    .where(eq(disputes.id, disputeId));
  if (!found) return;
  await tx
    .select({ id: tips.id })
    .from(tips)
    .where(eq(tips.id, found.tipId))
    .for('update');
}

/** Locks the dispute row for one step. */
async function lockDispute(tx: Tx, disputeId: string): Promise<DisputeRow> {
  const [row] = await tx
    .select()
    .from(disputes)
    .where(eq(disputes.id, disputeId))
    .for('update');
  if (!row) throw new OperationError('INVALID_INPUT');
  return row;
}

/** What the recipient can still give back now, under their profile's lock (as a withdrawal). */
async function recipientAvailable(tx: Tx, profileId: string): Promise<bigint> {
  await tx
    .select({ id: profiles.id })
    .from(profiles)
    .where(eq(profiles.id, profileId))
    .for('update');
  const { availableMinor } = await balanceIn(tx, profileId);
  return availableMinor > 0n ? availableMinor : 0n;
}

/** What is disputed of the share. In another currency its number says nothing here: all of it. */
const disputedOf = (row: DisputeRow, share: CollectTransferRow): bigint =>
  row.currency === share.currency ? row.amountMinor : share.amountMinor;

/**
 * How much of a moved share can be held or taken back: this tip's share at most, never more than is
 * disputed, and never more than is still in the balance. The same cap on open and on loss, so a
 * dispute never reaches the recipient's later tips.
 */
async function fromMovedShare(
  tx: Tx,
  row: DisputeRow,
  share: CollectTransferRow,
): Promise<bigint> {
  return min(
    min(share.amountMinor, disputedOf(row, share)),
    await recipientAvailable(tx, share.profileId),
  );
}

/**
 * Holds the share for a dispute (or, closed, for the refund): proven unmoved → review; moved → that
 * much of the balance; gone → nothing. Null while the share is in flight: nothing is held under a
 * transfer that may land; the read-back decides first. The recipient is told only while the
 * dispute is open (never after it closed).
 */
async function holdShare(
  tx: Tx,
  row: DisputeRow,
  position: SharePosition,
  reason: 'dispute' | 'refund',
  now: Date,
): Promise<'held' | 'balance' | 'none' | null> {
  if (position.state === 'in_flight') return null;
  // Still dollars (a tip from abroad): nothing to hold yet. The dispute keeps it from being exchanged.
  if (position.state === 'gone' || position.state === 'awaiting') return 'none';
  if (position.state === 'held') {
    const took = await takeUnsentShare(tx, {
      transferId: position.row.id,
      to: 'review',
      reviewReason: reason,
      now,
    });
    return took ? 'held' : null;
  }
  const share = position.row;
  const held = await fromMovedShare(tx, row, share);
  await tx
    .update(disputes)
    .set({ heldMinor: held, updatedAt: now })
    .where(eq(disputes.id, row.id));
  // The notice's ruling (final review): a refund's reservation this dispute now stops is held
  // because of it, so it is told too, up to what is disputed.
  const reserved =
    held > 0n || reason !== 'dispute'
      ? 0n
      : (
          await tx
            .select({ heldMinor: tipRefunds.heldMinor })
            .from(tipRefunds)
            .where(eq(tipRefunds.tipId, row.tipId))
        ).reduce((sum, r) => sum + r.heldMinor, 0n);
  const told = held > 0n ? held : min(reserved, disputedOf(row, share));
  if (told > 0n && reason === 'dispute')
    await tellDisputeHold(tx, {
      disputeId: row.id,
      tipId: row.tipId,
      profileId: share.profileId,
      heldMinor: told,
      now,
    });
  return 'balance';
}

/**
 * Moves a dispute on as far as it can go now (see the header). Idempotent; a step that has to wait
 * (a transfer in flight, a transfer back not paid yet, a closed dispute's hold kept for a refund) is
 * left for the sweep.
 */
export function advanceDispute(
  db: Database,
  disputeId: string,
  now: Date,
): Promise<void> {
  return guarded(() =>
    db.transaction(async (tx) => {
      // The tip first, then the dispute (I1): the 14-day release can't race a refund ask.
      await lockDisputeTip(tx, disputeId);
      const row = await lockDispute(tx, disputeId);
      if (row.settledAt) return;
      const position = await sharePosition(tx, row.tipId);
      const status = row.status as DisputeStatus;
      if (status === 'open' || status === 'responded') {
        if (row.shareStep !== null) return;
        const step = await holdShare(tx, row, position, 'dispute', now);
        if (step)
          await tx
            .update(disputes)
            .set({ shareStep: step, updatedAt: now })
            .where(eq(disputes.id, row.id));
        return;
      }
      if (status === 'won') {
        if (row.shareStep === 'held' && position.row)
          await releaseHeldShare(tx, {
            transferId: position.row.id,
            reason: 'dispute',
            now,
          });
        await tx
          .update(disputes)
          .set({ heldMinor: 0n, settledAt: now, updatedAt: now })
          .where(eq(disputes.id, row.id));
        return;
      }
      if (status === 'closed') {
        await closeWithoutRuling(tx, row, position, now);
        return;
      }
      await settleLost(tx, row, position, now);
    }),
  );
}

/**
 * Whether a closed dispute's hold must stay past CLOSED_HOLD_KEPT_MS (P28). TipMe's own refund of the
 * tip books the real thing: a paid one settles the dispute in its own transaction (consuming the
 * hold, Task 10), so the dispute never gets here; one still open (asked, sent, or unanswered)
 * keeps the hold until it is paid or fails. Otherwise only money already booked back (a reversal)
 * or a refund the partner made that TipMe didn't ask for (stored unmatched: nothing books it, and
 * releasing the share would pay it twice) keeps it, and staff were told by the closed issue.
 */
export async function refundKeepsHold(tx: Tx, tipId: string): Promise<boolean> {
  const result = await tx.execute<{ keeps: boolean }>(sql`
    SELECT EXISTS (SELECT 1 FROM tip_refunds r WHERE r.tip_id = ${tipId}
                      AND r.status IN ('REQUESTED', 'PROCESSING', 'UNKNOWN'))
        OR EXISTS (SELECT 1 FROM ledger_transactions t
                    WHERE t.tip_id = ${tipId} AND t.operation_type = 'reversal')
        OR EXISTS (
          SELECT 1 FROM unmatched_provider_events u
            JOIN payment_attempts pa ON TRUE
            JOIN tips tp ON tp.intent_id = pa.intent_id AND tp.id = ${tipId}
           WHERE u.reason = 'collect_event' AND u.event_type LIKE '%refund%'
             AND (u.payload->>'operationReference' = pa.id::text
                  OR u.payload->>'providerReference' = pa.provider_reference
                  OR u.payload->>'chargeReference' IN (
                       SELECT c.charge_reference FROM collect_transfers c
                        WHERE c.tip_id = ${tipId} AND c.charge_reference IS NOT NULL
                       UNION ALL
                       SELECT d.charge_reference FROM tip_dollar_payments d
                        WHERE d.tip_id = ${tipId} AND d.charge_reference IS NOT NULL)))
      AS keeps`);
  return result.rows[0]?.keeps === true;
}

/**
 * Closed without a ruling. The supporter may have been refunded (the partner's `prevented`), and
 * the refund event books that money: releasing the share to the recipient as well would pay it
 * twice. So nothing is booked, the hold is kept for the refund (P28) and staff are told; the
 * recipient is not told anything new. With no refund for the tip after CLOSED_HOLD_KEPT_MS, the hold
 * is released and the dispute settled.
 */
async function closeWithoutRuling(
  tx: Tx,
  row: DisputeRow,
  position: SharePosition,
  now: Date,
): Promise<void> {
  let step = row.shareStep;
  if (step === 'held' && position.row)
    await releaseHeldShare(tx, {
      transferId: position.row.id,
      reason: 'dispute',
      as: 'refund',
      now,
    });
  if (step === null) {
    step = await holdShare(tx, row, position, 'refund', now);
    if (step === null) return; // In flight: wait for the read-back.
    await tx
      .update(disputes)
      .set({ shareStep: step, updatedAt: now })
      .where(eq(disputes.id, row.id));
  }
  await openIssue(tx, {
    dedupeKey: `dispute_closed.${row.id}`,
    kind: 'collect_transfer_review',
    subject: { tipId: row.tipId },
    note: `Dispute ${row.partnerDisputeId} closed without a ruling. Nothing was booked as lost. The share stays held for a refund for ${CLOSED_HOLD_KEPT_MS / 86_400_000} days; with none, it is released.`,
    now,
  });
  const since = (row.decidedAt ?? now).getTime();
  if (now.getTime() - since < CLOSED_HOLD_KEPT_MS) return;
  if (await refundKeepsHold(tx, row.tipId)) return;
  if (step === 'held' && position.row)
    await releaseHeldShare(tx, {
      transferId: position.row.id,
      reason: 'refund',
      now,
    });
  await tx
    .update(disputes)
    .set({ heldMinor: 0n, settledAt: now, updatedAt: now })
    .where(eq(disputes.id, row.id));
}

/** A lost dispute waiting on money in flight: after a day, staff hear of it (once). */
async function waiting(
  tx: Tx,
  row: DisputeRow,
  now: Date,
  what: string,
): Promise<'waiting_back'> {
  const since = (row.decidedAt ?? row.lastEventAt).getTime();
  if (now.getTime() - since > LOST_WAITING_ALERT_MS)
    await openIssue(tx, {
      dedupeKey: `dispute_waiting.${row.id}`,
      kind: 'collect_transfer_stuck',
      subject: { tipId: row.tipId },
      note: `Dispute ${row.partnerDisputeId} was lost over a day ago and is still waiting: ${what}. Nothing has been booked as lost yet.`,
      now,
    });
  return 'waiting_back';
}

type ShareSweepRow = typeof shareTransfers.$inferSelect;
type RecoveredPart = { amountMinor: bigint } & (
  { profileId: string } | { businessId: string }
);

/**
 * Lost: recovery from what TipMe still holds or can take back first (the person's share, then the
 * business's), then TipMe absorbs the rest (§6.2, R3, P29). Everything that decides whether the
 * loss can be booked now is read first; only then is anything changed, all in this transaction with
 * the booking. A step that has to wait for money in flight (a transfer back, a business share being
 * pulled back) starts it and changes nothing else.
 */
async function settleLost(
  tx: Tx,
  row: DisputeRow,
  position: SharePosition,
  now: Date,
): Promise<'posted' | 'waiting_back'> {
  if (position.state === 'in_flight')
    return waiting(
      tx,
      row,
      now,
      "the share's transfer is still being read back",
    );
  if (await dollarExchangeOpen(tx, row.tipId))
    return waiting(tx, row, now, "the tip's dollars are being exchanged");
  // Task 10 (RC1): a refund of the tip gives way. One that may be at the partner makes the loss wait;
  // what refunds already took back from the recipient is counted first, never taken again.
  const refunds = await yieldRefundsToLostDispute(tx, {
    tipId: row.tipId,
    now,
  });
  if (refunds.busy)
    return waiting(tx, row, now, 'a refund of the tip is still in flight');
  // Final review I1: a refund still reserving the recipient's balance (its transfer back not sent)
  // gives way now, before the recovery is worked out. Stopping it hands its reservation to this
  // dispute (creditDisputeHolds), so the hold read below names that money and the transfer
  // back takes it, never TipMe. It would be stopped anyway: nothing sends a refund on a lost
  // dispute's tip. Its second call, with the booking, finds nothing left to stop.
  if (refunds.reservedMinor > 0n) {
    await refunds.release();
    const [fresh] = await tx
      .select({ heldMinor: disputes.heldMinor })
      .from(disputes)
      .where(eq(disputes.id, row.id));
    if (fresh) row.heldMinor = fresh.heldMinor;
  }
  const sweeps = (await tx
    .select()
    .from(shareTransfers)
    .where(
      and(
        eq(shareTransfers.tipId, row.tipId),
        inArray(shareTransfers.kind, [
          'collect_sweep',
          'collect_recover',
          'collect_return',
        ]),
      ),
    )
    .for('update')) as ShareSweepRow[];
  const businessSweep = sweeps.find((t) => t.kind === 'collect_sweep');
  // This dispute's own pull-back; another dispute's on the same tip took its own part already.
  const pullBack = sweeps.find(
    (t) => t.kind === 'collect_recover' && t.disputeId === row.id,
  );
  // RI2: a refund's pull-back given back to the business (`collect_return`, paid) is the business's
  // again, so it no longer counts as taken from it.
  const pulledByOthers =
    sweeps
      .filter((t) => t.kind === 'collect_recover' && t.disputeId !== row.id)
      .reduce((sum, t) => sum + t.amountMinor, 0n) -
    sweeps
      .filter((t) => t.kind === 'collect_return' && t.status === 'done')
      .reduce((sum, t) => sum + t.amountMinor, 0n);
  if (businessSweep?.status === 'in_sent')
    return waiting(tx, row, now, "the business share's transfer is in flight");
  // A sweep in review that wasn't refused may have moved (the partner listed other money): a person
  // decides, and nothing is touched until then.
  if (businessSweep?.status === 'review' && !businessSweep.refusedAt) {
    await openIssue(tx, {
      dedupeKey: `dispute_business_review.${row.id}`,
      kind: 'collect_transfer_review',
      subject: { tipId: row.tipId },
      note: `Dispute ${row.partnerDisputeId} was lost, but the business share's transfer ${businessSweep.id} is in review and may have moved. Nothing was booked; settle the share first.`,
      now,
    });
    return 'waiting_back';
  }
  // The payment it reverses, and its currency: a dispute TipMe can't book changes nothing.
  const [payment] = await tx
    .select({
      id: ledgerTransactions.id,
      currency: ledgerTransactions.currency,
    })
    .from(ledgerTransactions)
    .where(
      and(
        eq(ledgerTransactions.tipId, row.tipId),
        eq(ledgerTransactions.operationType, 'payment'),
      ),
    );
  if (!payment) throw new Error('a collect tip has its payment posting');
  if (payment.currency !== row.currency) {
    await openIssue(tx, {
      dedupeKey: `dispute_currency.${row.id}`,
      kind: 'collect_recon_mismatch',
      subject: { tipId: row.tipId },
      note: `Dispute ${row.partnerDisputeId} is in ${row.currency}, the tip in ${payment.currency}. Nothing was booked, and what is held of the share is still held. Check it at the partner.`,
      now,
    });
    return 'waiting_back';
  }
  const dollars = await paidDollars(tx, row.tipId);
  if (dollars && row.dollarMinor === null) {
    await openIssue(tx, {
      dedupeKey: `dispute_currency.${row.id}`,
      kind: 'collect_recon_mismatch',
      subject: { tipId: row.tipId },
      note: `Dispute ${row.partnerDisputeId} was lost, but it isn't in dollars, which this tip was charged in. The share stays held and nothing was booked.`,
      now,
    });
    return 'waiting_back';
  }

  // App fees (review I-8, plan Task 5): the app's part comes first, in proportion to its fee in
  // what the supporter paid, so the person tipped (and the business) never give any of it; they
  // share only what is left of the disputed amount. Locks the app row.
  const appPart = await appDisputePart(tx, {
    paymentId: payment.id,
    disputedMinor: row.amountMinor,
    roomMinor: row.amountMinor,
  });
  const othersMinor = row.amountMinor - (appPart?.amountMinor ?? 0n);

  // The person's part: what it will be, before anything changes.
  let personMinor = 0n;
  let takeHeld: CollectTransferRow | null = null;
  if (position.state === 'held') {
    const recovery = disputeRecovery({
      disputedMinor: othersMinor,
      netMinor: position.row.amountMinor,
      share: { state: 'held', heldMinor: position.row.amountMinor },
    });
    if ('wait' in recovery) return 'waiting_back';
    personMinor = recovery.fromHeldMinor;
    takeHeld = position.row;
  } else if (position.state === 'awaiting') {
    personMinor = min(othersMinor, position.awaitingMinor);
  } else if (position.state === 'moved') {
    const moved = position.row;
    // What a refund of this tip already took back is TipMe's to use first (RC1).
    const fromRefund = min(
      refunds.heldMinor,
      min(othersMinor, moved.amountMinor),
    );
    personMinor = fromRefund;
    const [back] = await tx
      .select()
      .from(collectTransfers)
      .where(
        and(
          eq(collectTransfers.disputeId, row.id),
          eq(collectTransfers.kind, 'back'),
          isNull(collectTransfers.oauthAppId),
        ),
      );
    if (back) {
      if (back.status !== 'paid')
        return waiting(tx, row, now, 'the transfer back is not paid yet');
      personMinor = fromRefund + back.amountMinor;
    } else if (fromRefund < min(othersMinor, moved.amountMinor)) {
      // The same cap as on open: this tip's share, at most what is still in the balance.
      const inBalance =
        row.shareStep === 'balance'
          ? row.heldMinor
          : await fromMovedShare(tx, row, moved);
      const recovery = disputeRecovery({
        disputedMinor: othersMinor - fromRefund,
        netMinor: moved.amountMinor - fromRefund,
        share: { state: 'moved', inBalanceMinor: inBalance },
      });
      if ('wait' in recovery) return 'waiting_back';
      if (recovery.backMinor > 0n && moved.accountReference) {
        // The same machine sends it (collectToPlatform, as the recipient's account). Held from
        // their balance until it is paid.
        await tx.insert(collectTransfers).values({
          id: newId(),
          kind: 'back',
          tipId: row.tipId,
          profileId: moved.profileId,
          disputeId: row.id,
          accountReference: moved.accountReference,
          provider: moved.provider,
          environment: moved.environment,
          amountMinor: recovery.backMinor,
          currency: moved.currency,
          status: 'ready',
          idempotencyKey: `tipme-collect-back-${row.id}`,
          nextTryAt: now,
          createdAt: now,
          updatedAt: now,
        });
        await tx
          .update(disputes)
          .set({
            heldMinor: recovery.backMinor,
            shareStep: row.shareStep ?? 'balance',
            updatedAt: now,
          })
          .where(eq(disputes.id, row.id));
        return 'waiting_back';
      }
    }
  }

  // The business's part (R3), up to what is still disputed.
  const left = othersMinor - personMinor;
  let businessMinor = 0n;
  let takeSweep: ShareSweepRow | null = null;
  let absorbedBusiness: bigint | null = null;
  if (businessSweep?.businessId && left > 0n) {
    const owed = businessSweep.deliverMinor ?? businessSweep.amountMinor;
    if (
      businessSweep.status === 'out_paid' ||
      businessSweep.status === 'review'
    ) {
      // Still in TipMe's balance: its leg in never sent, or every try definitely refused.
      businessMinor = min(owed, left);
      takeSweep = businessSweep;
    } else if (businessSweep.status === 'done') {
      // RI2 (Task 11): what a failed refund of the tip already pulled back from the business is
      // still held by TipMe for it (held_for_recipients(business)): this loss uses it first, so the
      // business never gives it twice and TipMe absorbs none of it.
      const fromRefundPull = min(
        (await refundPullBackHeld(tx, row.tipId)).heldMinor,
        min(owed, left),
      );
      businessMinor = fromRefundPull;
      // P29: already in the business's account. Pulled back from there first, as option B does;
      // only what isn't there any more is TipMe's to absorb. Never what another dispute (or a
      // refund) took.
      const target = min(owed - pulledByOthers, left - fromRefundPull);
      if (target > 0n) {
        if (!pullBack) {
          await scheduleCollectRecover(tx, {
            tipId: row.tipId,
            disputeId: row.id,
            businessId: businessSweep.businessId,
            profileId: businessSweep.profileId,
            amountMinor: target,
            currency: businessSweep.currency,
            provider: businessSweep.provider,
            now,
          });
          return 'waiting_back';
        }
        if (pullBack.status === 'done') {
          const pulled = min(pullBack.amountMinor, target);
          businessMinor = fromRefundPull + pulled;
          if (target > pulled) absorbedBusiness = target - pulled;
        } else if (pullBack.status === 'gap') absorbedBusiness = target;
        else
          return waiting(
            tx,
            row,
            now,
            "the business share is being pulled back from the business's account",
          );
      }
    }
  }

  // App fees (owner, 21 Dec 2026): the app's part (worked out above). Still held for it: taken from
  // there. Moved to its owner's account: taken back from there by a `back` transfer first (as a
  // tip's share), and only what isn't there any more is TipMe's to cover and the app's to owe
  // (below zero). Decided before anything changes.
  const appStep = await appDisputeStep(tx, { row, part: appPart, now });
  if (appStep.kind === 'wait') return appStep.result;

  // Everything is known: take what is held, and book the loss, together.
  if (appStep.take) {
    const share = appStep.take;
    const took =
      appStep.app.heldMinor === share.amountMinor
        ? await takeUnsentShare(tx, {
            transferId: share.id,
            to: 'cancelled',
            reviewReason: 'dispute',
            now,
          })
        : await reduceUnsentShare(tx, {
            transferId: share.id,
            byMinor: appStep.app.heldMinor,
            now,
          });
    // Raced into a send: nothing booked now, so the next sweep decides again.
    if (!took)
      throw new Error("the app's share moved while its dispute was settled");
  }
  if (takeHeld) {
    const took =
      personMinor === takeHeld.amountMinor
        ? await takeUnsentShare(tx, {
            transferId: takeHeld.id,
            to: 'cancelled',
            reviewReason: 'dispute',
            now,
          })
        : // A partial dispute: the share keeps the rest (released if it was held for this dispute,
          // else still held for its own reason).
          await reduceUnsentShare(tx, {
            transferId: takeHeld.id,
            byMinor: personMinor,
            now,
          });
    if (!took) {
      await openIssue(tx, {
        dedupeKey: `dispute_share.${row.id}`,
        kind: 'collect_transfer_review',
        subject: { tipId: row.tipId },
        note: `Dispute ${row.partnerDisputeId} was lost, but its share ${takeHeld.id} could not be taken back automatically. Nothing was booked.`,
        now,
      });
      return 'waiting_back';
    }
  }
  if (takeSweep) {
    const owed = takeSweep.deliverMinor ?? takeSweep.amountMinor;
    const [taken] = await tx
      .update(shareTransfers)
      .set(
        businessMinor === owed
          ? { status: 'cancelled', updatedAt: now }
          : {
              amountMinor: sql`${shareTransfers.amountMinor} - ${businessMinor}`,
              deliverMinor: owed - businessMinor,
              updatedAt: now,
            },
      )
      .where(
        and(
          eq(shareTransfers.id, takeSweep.id),
          or(
            eq(shareTransfers.status, 'out_paid'),
            and(
              eq(shareTransfers.status, 'review'),
              isNotNull(shareTransfers.refusedAt),
            ),
          ),
        ),
      )
      .returning({ id: shareTransfers.id });
    // Raced into a send: nothing booked now, so the next sweep decides again.
    if (!taken)
      throw new Error('the business share moved while its dispute was settled');
  }
  if (absorbedBusiness !== null)
    await openIssue(tx, {
      dedupeKey: `dispute_business.${row.id}`,
      kind: 'collect_transfer_review',
      subject: { tipId: row.tipId },
      note: `Dispute ${row.partnerDisputeId} was lost after the business's share (${naira(absorbedBusiness)}) had moved to its account, and it could not be pulled back. TipMe absorbed it.`,
      now,
    });
  const share = position.row;
  const profileId =
    share?.profileId ??
    (
      await tx
        .select({ profileId: tips.profileId })
        .from(tips)
        .where(eq(tips.id, row.tipId))
    )[0]?.profileId;
  // The refunds' holds end with this posting, and an unsent refund is stopped (RC1).
  await refunds.release();
  // RC2: a refund of the tip was paid as well (its answer had been lost): both went out.
  const [refunded] = await tx
    .select({
      refundedMinor: tipRefunds.refundedMinor,
      dollarMinor: tipRefunds.dollarRefundedMinor,
    })
    .from(tipRefunds)
    .where(and(eq(tipRefunds.tipId, row.tipId), eq(tipRefunds.status, 'PAID')));
  if (refunded)
    await tellRefundAndDispute(tx, {
      tipId: row.tipId,
      refundMinor: refunded.refundedMinor ?? 0n,
      disputeMinor: row.amountMinor,
      dollars:
        refunded.dollarMinor && row.dollarMinor
          ? {
              refundMinor: refunded.dollarMinor,
              disputeMinor: row.dollarMinor,
            }
          : null,
      now,
    });
  const parts: RecoveredPart[] = [];
  if (personMinor > 0n && profileId)
    parts.push({ amountMinor: personMinor, profileId });
  if (businessMinor > 0n && businessSweep?.businessId)
    parts.push({
      amountMinor: businessMinor,
      businessId: businessSweep.businessId,
    });
  const app = appStep.kind === 'post' ? appStep.app : null;
  if (row.dollarMinor)
    await postDollarLoss(tx, {
      disputeId: row.id,
      tipId: row.tipId,
      disputedMinor: row.dollarMinor,
      netMinor: personMinor,
    });
  else
    await postLedgerTransaction(tx, {
      operationType: 'reversal',
      operationKey: `dispute_loss.${row.id}`,
      currency: row.currency,
      tipId: row.tipId,
      reversesTransactionId: payment.id,
      traceId: null,
      lines: buildDisputeLossPosting({
        disputedMinor: row.amountMinor,
        recovered: parts,
        ...(app ? { app } : {}),
      }),
    });
  // Review I-9: what TipMe just covered is repaid first from the app's fees still held for it.
  if (app && app.amountMinor > app.heldMinor)
    await repayAppShortfall(tx, { oauthAppId: app.oauthAppId, now });
  // Taken after the app withdrew it: its App earnings read below zero and its withdrawals stop.
  // Nothing is collected automatically; staff are told once. A withdrawal still in flight counts as
  // gone (review I-12): once paid it leaves the app below zero, so staff hear now.
  const after = app ? await appBalanceIn(tx, app.oauthAppId) : null;
  if (app && after && after.balanceMinor - after.reservedMinor < 0n)
    await openIssue(tx, {
      dedupeKey: `balance_below_zero.dispute_loss.${row.id}.${app.oauthAppId}`,
      kind: 'balance_below_zero',
      subject: { tipId: row.tipId, oauthAppId: app.oauthAppId },
      now,
    });
  // Public API (step 4): the chargeback is booked, so the tip's money state is final.
  await recordTipEvent(tx, { tipId: row.tipId, type: 'tip.reversed', now });
  await tx
    .update(disputes)
    .set({
      heldMinor: 0n,
      settledAt: now,
      shareStep: row.shareStep ?? (position.state === 'held' ? 'held' : 'none'),
      updatedAt: now,
    })
    .where(eq(disputes.id, row.id));
  return 'posted';
}

/**
 * App fees (public API step 9, Review Focus 3): the app's part of a lost dispute on a payment that
 * carried its fee. In proportion to what the supporter paid (the payment's debit side), never more
 * than the payment credited the app less what earlier reversals took, nor than the disputed amount
 * the person's and business's parts leave. Null for a payment with no app fee. Locks the app row.
 */
type AppDisputeStep =
  | { kind: 'none'; take?: undefined }
  | { kind: 'wait'; result: 'waiting_back'; take?: undefined }
  | {
      kind: 'post';
      app: { oauthAppId: string; amountMinor: bigint; heldMinor: bigint };
      /** The app's share never sent: taken (cancelled, or reduced by `heldMinor`) with the booking. */
      take?: typeof collectTransfers.$inferSelect;
    };

/**
 * App fees (owner, 21 Dec 2026, "move app fees like tip shares"): how a lost dispute takes the
 * app's part. Never sent: from its held share. Paid to the owner's account: a `back` transfer of
 * what the app still has there (`appBalanceIn`'s available, under the app row's lock), waited for;
 * the rest TipMe covers and the app owes. In flight: wait for the read-back. Changes nothing but
 * the `back` row it may start.
 */
async function appDisputeStep(
  tx: Tx,
  i: {
    row: DisputeRow;
    part: { oauthAppId: string; amountMinor: bigint } | null;
    now: Date;
  },
): Promise<AppDisputeStep> {
  const part = i.part;
  if (!part) return { kind: 'none' };
  const [share] = await tx
    .select()
    .from(collectTransfers)
    .where(
      and(
        eq(collectTransfers.tipId, i.row.tipId),
        eq(collectTransfers.kind, 'share'),
        eq(collectTransfers.oauthAppId, part.oauthAppId),
      ),
    )
    .for('update');
  if (!share || share.status === 'cancelled')
    return { kind: 'post', app: { ...part, heldMinor: 0n } };
  const unmoved =
    (share.sentAt === null &&
      ['waiting', 'ready', 'review'].includes(share.status)) ||
    (share.status === 'review' && share.refusedAt !== null);
  if (unmoved) {
    const held = min(part.amountMinor, share.amountMinor);
    return {
      kind: 'post',
      app: { ...part, heldMinor: held },
      take: share,
    };
  }
  if (share.status !== 'paid')
    return {
      kind: 'wait',
      result: await waiting(
        tx,
        i.row,
        i.now,
        "the app fee's transfer is still being read back",
      ),
    };
  const [back] = await tx
    .select()
    .from(collectTransfers)
    .where(
      and(
        eq(collectTransfers.disputeId, i.row.id),
        eq(collectTransfers.kind, 'back'),
        eq(collectTransfers.oauthAppId, part.oauthAppId),
      ),
    );
  if (back) {
    if (back.status === 'paid')
      return {
        kind: 'post',
        app: { ...part, heldMinor: min(back.amountMinor, part.amountMinor) },
      };
    if (back.status !== 'cancelled')
      return {
        kind: 'wait',
        result: await waiting(
          tx,
          i.row,
          i.now,
          "the app fee's transfer back is not paid yet",
        ),
      };
    return { kind: 'post', app: { ...part, heldMinor: 0n } };
  }
  const { availableMinor } = await appBalanceIn(tx, part.oauthAppId);
  const backMinor = min(
    part.amountMinor,
    availableMinor > 0n ? availableMinor : 0n,
  );
  if (backMinor > 0n && share.accountReference) {
    await tx.insert(collectTransfers).values({
      id: newId(),
      kind: 'back',
      tipId: i.row.tipId,
      oauthAppId: part.oauthAppId,
      disputeId: i.row.id,
      accountReference: share.accountReference,
      provider: share.provider,
      environment: share.environment,
      amountMinor: backMinor,
      currency: share.currency,
      status: 'ready',
      idempotencyKey: appFeeBackKey(i.row.id),
      nextTryAt: i.now,
      createdAt: i.now,
      updatedAt: i.now,
    });
    return { kind: 'wait', result: 'waiting_back' };
  }
  return { kind: 'post', app: { ...part, heldMinor: 0n } };
}

async function appDisputePart(
  tx: Tx,
  i: { paymentId: string; disputedMinor: bigint; roomMinor: bigint },
): Promise<{ oauthAppId: string; amountMinor: bigint } | null> {
  const rows = await tx
    .select({
      transactionId: ledgerEntries.transactionId,
      account: ledgerAccounts.code,
      oauthAppId: ledgerEntries.oauthAppId,
      side: ledgerEntries.side,
      amountMinor: ledgerEntries.amountMinor,
    })
    .from(ledgerEntries)
    .innerJoin(ledgerAccounts, eq(ledgerAccounts.id, ledgerEntries.accountId))
    .innerJoin(
      ledgerTransactions,
      eq(ledgerTransactions.id, ledgerEntries.transactionId),
    )
    .where(
      or(
        eq(ledgerTransactions.id, i.paymentId),
        eq(ledgerTransactions.reversesTransactionId, i.paymentId),
      ),
    );
  const credit = rows.find(
    (r) =>
      r.transactionId === i.paymentId &&
      r.account === 'app_payable' &&
      r.side === 'credit',
  );
  if (!credit?.oauthAppId) return null;
  const paid = rows
    .filter((r) => r.transactionId === i.paymentId && r.side === 'debit')
    .reduce((sum, r) => sum + r.amountMinor, 0n);
  const taken = rows
    .filter(
      (r) =>
        r.transactionId !== i.paymentId &&
        r.account === 'app_payable' &&
        r.side === 'debit',
    )
    .reduce((sum, r) => sum + r.amountMinor, 0n);
  const least = (...values: bigint[]) =>
    values.reduce((a, b) => (b < a ? b : a));
  const amountMinor = least(
    paid > 0n ? (i.disputedMinor * credit.amountMinor) / paid : 0n,
    credit.amountMinor - taken,
    i.roomMinor,
  );
  if (amountMinor <= 0n) return null;
  await tx
    .select({ id: oauthApps.id })
    .from(oauthApps)
    .where(eq(oauthApps.id, credit.oauthAppId))
    .for('update');
  return { oauthAppId: credit.oauthAppId, amountMinor };
}

/**
 * Books a lost dispute once its recovery is done: `posted` now, `waiting_back` while a transfer is
 * in flight or the transfer back is not paid yet, `done` when it was already booked.
 */
export function settleLostDispute(
  db: Database,
  i: { disputeId: string; now: Date },
): Promise<'posted' | 'waiting_back' | 'done'> {
  return guarded(() =>
    db.transaction(async (tx) => {
      // The tip first, then the dispute, as every dispute step (a refund it stops locks the tip).
      await lockDisputeTip(tx, i.disputeId);
      const row = await lockDispute(tx, i.disputeId);
      if (row.settledAt) return 'done' as const;
      if (row.status !== 'lost') throw new OperationError('INVALID_INPUT');
      return settleLost(tx, row, await sharePosition(tx, row.tipId), i.now);
    }),
  );
}

/**
 * The dispute part of the transfer sweep (every 2 minutes): a reminder 48 hours before evidence is
 * due, and every unsettled dispute advanced (a read-back settled its share, a transfer back paid).
 */
export function runDisputeSteps(
  db: Database,
  i: { now: Date; limit?: number },
): Promise<{ reminded: number; advanced: number; failed: number }> {
  return guarded(async () => {
    const { now } = i;
    const limit = i.limit ?? SWEEP_LIMIT;
    const due = await db
      .select({
        id: disputes.id,
        tipId: disputes.tipId,
        partnerDisputeId: disputes.partnerDisputeId,
        respondBy: disputes.respondBy,
      })
      .from(disputes)
      .where(
        and(
          eq(disputes.status, 'open'),
          lte(disputes.respondBy, new Date(now.getTime() + DEADLINE_NOTICE_MS)),
          // Once each: a reminder already opened is not looked at again.
          sql`NOT EXISTS (SELECT 1 FROM issues i WHERE i.dedupe_key = 'dispute_deadline.' || ${disputes.id}::text)`,
        ),
      )
      .orderBy(asc(disputes.respondBy))
      .limit(limit);
    let reminded = 0;
    for (const dispute of due) {
      const { opened } = await openIssue(db, {
        dedupeKey: `dispute_deadline.${dispute.id}`,
        kind: 'dispute_deadline',
        subject: { tipId: dispute.tipId },
        note: `Dispute ${dispute.partnerDisputeId}: evidence is due by ${dispute.respondBy?.toISOString()}.`,
        now,
      });
      if (opened) reminded += 1;
    }
    const open = await db
      .select({ id: disputes.id })
      .from(disputes)
      .where(isNull(disputes.settledAt))
      .orderBy(asc(disputes.createdAt), asc(disputes.id))
      .limit(limit);
    let advanced = 0;
    let failed = 0;
    for (const { id } of open) {
      try {
        await advanceDispute(db, id, now);
        advanced += 1;
      } catch {
        // One dispute's trouble never stops the others; it is tried again next sweep.
        failed += 1;
      }
    }
    return { reminded, advanced, failed };
  });
}
