import {
  bankChecksExpireBefore,
  paymentRecordsExpireBefore,
} from '@tipme/domain';
import { sql, type SQL } from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import { guarded } from './errors.js';

// Deleting old data (owner, 27 Dec 2026; docs/security/privacy-register.md). Each function deletes
// whatever its caller's switch says: `delete_closed_notes` for the notes, `delete_expired_records` for
// the rest. All are safe to repeat: a second run finds nothing left.
//
// The ledger and the status history refuse every update and delete (0001_invariants.sql), and they
// name tips and payouts, so those rows can't go. What is removed is everything on them that leads to a
// person: names, bank details and the partner's references. Amounts, dates and results stay.

/** Rows changed per statement, so one run never holds a long lock. */
export const RECORD_RETENTION_BATCH = 1000;
/** Stands in a column that can't be empty. */
const DELETED = 'deleted';

type Options = { batchSize?: number };

/** Runs a statement that changes at most `batchSize` rows until it finds no more; returns the count. */
async function inBatches(
  db: Database,
  batchSize: number,
  statement: SQL,
): Promise<number> {
  let total = 0;
  for (;;) {
    const changed = (await db.execute(statement)).rowCount ?? 0;
    total += changed;
    if (changed < batchSize) return total;
  }
}

/** A tip nothing is still being decided about: no undecided or unsettled dispute, no refund under way. */
const nothingPending = (tipId: SQL) => sql`
  NOT EXISTS (SELECT 1 FROM disputes d WHERE d.tip_id = ${tipId}
               AND (d.status IN ('open', 'responded') OR d.settled_at IS NULL))
  AND NOT EXISTS (SELECT 1 FROM tip_refunds r WHERE r.tip_id = ${tipId}
               AND r.status NOT IN ('PAID', 'FAILED'))`;

/**
 * The tips of closed accounts whose note can go: not disputed, and no open issue names the tip (a
 * reported note staff are still looking at).
 */
const closedNotes = (profileId: string | null) => sql`
  SELECT m.tip_id FROM tip_messages m
    JOIN tips t ON t.id = m.tip_id
    JOIN profiles p ON p.id = t.profile_id
   WHERE ${profileId === null ? sql`p.page_state = 'deleted'` : sql`p.id = ${profileId}`}
     AND ${nothingPending(sql`t.id`)}
     AND NOT EXISTS (SELECT 1 FROM issues i
                      WHERE i.status = 'open' AND i.subject->>'tipId' = t.id::text)`;

/** The copy of a note a developer's checkout sent TipMe. */
const checkoutNotes = (profileId: string | null) => sql`
  SELECT c.id FROM api_checkouts c JOIN profiles p ON p.id = c.profile_id
   WHERE c.message IS NOT NULL
     AND ${profileId === null ? sql`p.page_state = 'deleted'` : sql`p.id = ${profileId}`}`;

/** The notes of one page, inside the transaction that closes its account. */
export async function deletePageNotesIn(
  tx: Tx,
  profileId: string,
): Promise<void> {
  await tx.execute(sql`
    WITH gone AS (DELETE FROM tip_messages WHERE tip_id IN (${closedNotes(profileId)}) RETURNING tip_id)
    DELETE FROM message_flags WHERE tip_id IN (SELECT tip_id FROM gone)`);
  await tx.execute(
    sql`UPDATE api_checkouts SET message = NULL WHERE id IN (${checkoutNotes(profileId)})`,
  );
}

/**
 * The notes left by accounts already closed: closed before the switch was on, or kept at closing
 * because the tip was disputed or the note reported.
 */
export function deleteNotesOfClosedAccounts(
  db: Database,
  options: Options = {},
): Promise<{ notes: number }> {
  const batchSize = options.batchSize ?? RECORD_RETENTION_BATCH;
  return guarded(async () => {
    let notes = 0;
    for (;;) {
      const result = await db.execute<{ n: number }>(sql`
        WITH gone AS (
          DELETE FROM tip_messages
           WHERE tip_id IN (${closedNotes(null)} ORDER BY m.tip_id LIMIT ${batchSize})
          RETURNING tip_id
        ), flags AS (
          DELETE FROM message_flags WHERE tip_id IN (SELECT tip_id FROM gone)
        )
        SELECT count(*)::int AS n FROM gone`);
      const count = result.rows[0]?.n ?? 0;
      notes += count;
      if (count < batchSize) break;
    }
    await inBatches(
      db,
      batchSize,
      sql`UPDATE api_checkouts SET message = NULL
           WHERE id IN (${checkoutNotes(null)} ORDER BY c.id LIMIT ${batchSize})`,
    );
    return { notes };
  });
}

/**
 * Bank details and identity checks of people who closed their account long enough ago. An account
 * with money still moving is left whole until it isn't. Its withdrawals stay, naming no bank.
 */
export function deleteExpiredBankChecks(
  db: Database,
  now: Date,
  options: Options = {},
): Promise<{ accounts: number }> {
  const batchSize = options.batchSize ?? RECORD_RETENTION_BATCH;
  const cutoff = bankChecksExpireBefore(now).toISOString();
  return guarded(async () => {
    let accounts = 0;
    for (;;) {
      const due = await db.execute<{ id: string }>(sql`
        SELECT p.id FROM profiles p JOIN users u ON u.id = p.user_id
         WHERE p.page_state = 'deleted' AND u.deleted_at <= ${cutoff}::timestamptz
           AND (EXISTS (SELECT 1 FROM payout_destinations x WHERE x.profile_id = p.id)
             OR EXISTS (SELECT 1 FROM payment_accounts x WHERE x.profile_id = p.id)
             OR EXISTS (SELECT 1 FROM payment_account_archive x WHERE x.profile_id = p.id
                         AND x.provider_account_reference NOT LIKE ${`${DELETED}%`})
             OR EXISTS (SELECT 1 FROM collect_bank_name_reviews x WHERE x.profile_id = p.id))
           AND NOT EXISTS (SELECT 1 FROM payouts x WHERE x.profile_id = p.id
                            AND x.status IN ('REQUESTED', 'PROCESSING'))
           AND NOT EXISTS (SELECT 1 FROM collect_transfers x WHERE x.profile_id = p.id
                            AND x.status NOT IN ('paid', 'cancelled'))
           AND NOT EXISTS (SELECT 1 FROM tips t JOIN disputes d ON d.tip_id = t.id
                            WHERE t.profile_id = p.id AND d.settled_at IS NULL)
         ORDER BY p.id LIMIT ${batchSize}`);
      for (const { id } of due.rows)
        await db.transaction(async (tx) => {
          await tx.execute(
            sql`UPDATE payouts SET destination_id = NULL, account_reference = NULL WHERE profile_id = ${id}`,
          );
          await tx.execute(
            sql`UPDATE pro_purchases SET account_reference = NULL WHERE profile_id = ${id}`,
          );
          await tx.execute(
            sql`UPDATE collect_transfers SET account_reference = ${DELETED}
                 WHERE profile_id = ${id} AND account_reference IS NOT NULL`,
          );
          await tx.execute(
            sql`UPDATE provider_fee_credits SET account_reference = ${DELETED}
                 WHERE payout_id IN (SELECT id FROM payouts WHERE profile_id = ${id})`,
          );
          // Money was moved out of this one (You collect): the transfers keep its row, without its number.
          await tx.execute(
            sql`UPDATE payment_account_archive a
                   SET provider_account_reference = ${DELETED} || ':' || a.id, next_sweep_at = NULL
                 WHERE a.profile_id = ${id}
                   AND EXISTS (SELECT 1 FROM collect_transfers c WHERE c.moved_account_id = a.id)`,
          );
          for (const table of [
            sql`payout_destinations`,
            sql`collect_bank_name_reviews`,
            sql`payment_accounts`,
          ])
            await tx.execute(
              sql`DELETE FROM ${table} WHERE profile_id = ${id}`,
            );
          await tx.execute(
            sql`DELETE FROM payment_account_archive a WHERE a.profile_id = ${id}
                   AND NOT EXISTS (SELECT 1 FROM collect_transfers c WHERE c.moved_account_id = a.id)`,
          );
        });
      accounts += due.rows.length;
      if (due.rows.length < batchSize) return { accounts };
    }
  });
}

export interface ClearedPaymentRecords {
  tips: number;
  attempts: number;
  refunds: number;
  disputes: number;
  transfers: number;
  payouts: number;
  purchases: number;
  checkouts: number;
  events: number;
}

/**
 * Payments past their tax time: supporters' names, staff's and disputes' words, and the partner's
 * references go; amounts, dates and results stay. Anything unfinished is left whole. Notes are not
 * touched: they stay until the person who received them closes their account.
 */
export function clearExpiredPaymentRecords(
  db: Database,
  now: Date,
  options: Options = {},
): Promise<ClearedPaymentRecords> {
  const batchSize = options.batchSize ?? RECORD_RETENTION_BATCH;
  const cutoff = sql`${paymentRecordsExpireBefore(now).toISOString()}::timestamptz`;
  const limit = sql`LIMIT ${batchSize}`;
  const oldTip = sql`
    t.status IN ('SUCCEEDED', 'FAILED', 'CANCELLED')
    AND greatest(t.created_at, t.completed_at) < ${cutoff} AND ${nothingPending(sql`t.id`)}`;
  const run = (statement: SQL) => inBatches(db, batchSize, statement);
  return guarded(async () => {
    const tips = await run(sql`
      UPDATE tips SET payer_display_label = NULL WHERE id IN (
        SELECT t.id FROM tips t WHERE t.payer_display_label IS NOT NULL AND ${oldTip} ${limit})`);
    // Which returning supporter sent it. The page's own list of them stays until it closes.
    await run(sql`
      DELETE FROM tip_supporters WHERE tip_id IN (
        SELECT s.tip_id FROM tip_supporters s JOIN tips t ON t.id = s.tip_id WHERE ${oldTip} ${limit})`);
    const attempts = await run(sql`
      UPDATE payment_attempts SET provider_reference = NULL WHERE id IN (
        SELECT a.id FROM payment_attempts a JOIN tips t ON t.intent_id = a.intent_id
         WHERE a.provider_reference IS NOT NULL
           AND a.status IN ('VERIFIED_SUCCEEDED', 'VERIFIED_FAILED', 'EXPIRED') AND ${oldTip} ${limit})`);
    const refunds =
      (await run(sql`
        UPDATE tip_refunds SET provider_reference = ${DELETED}, provider_refund_reference = NULL, reason = ${DELETED}
         WHERE id IN (
          SELECT r.id FROM tip_refunds r JOIN tips t ON t.id = r.tip_id
           WHERE r.reason <> ${DELETED} AND r.status IN ('PAID', 'FAILED')
             AND greatest(r.created_at, r.updated_at) < ${cutoff} AND ${oldTip} ${limit})`)) +
      (await run(sql`
        UPDATE pro_refunds SET provider_refund_reference = NULL, reason = ${DELETED} WHERE id IN (
          SELECT r.id FROM pro_refunds r
           WHERE r.reason <> ${DELETED} AND r.status IN ('PAID', 'FAILED')
             AND greatest(r.created_at, r.updated_at) < ${cutoff} ${limit})`));
    const disputes = await run(sql`
      UPDATE disputes SET partner_dispute_id = 'deleted:' || id, reason = NULL,
             evidence_text = CASE WHEN evidence_text IS NULL THEN NULL ELSE ${DELETED} END,
             evidence_files = '[]'::jsonb
       WHERE id IN (
        SELECT d.id FROM disputes d JOIN tips t ON t.id = d.tip_id
         WHERE d.partner_dispute_id NOT LIKE 'deleted:%'
           AND greatest(d.created_at, d.updated_at) < ${cutoff} AND ${oldTip} ${limit})`);
    const transfers =
      (await run(sql`
        UPDATE collect_transfers SET transfer_reference = NULL, charge_reference = NULL,
               account_reference = CASE WHEN account_reference IS NULL THEN NULL ELSE ${DELETED} END
         WHERE id IN (
          SELECT c.id FROM collect_transfers c
           WHERE c.status IN ('paid', 'cancelled') AND greatest(c.created_at, c.updated_at) < ${cutoff}
             AND (c.tip_id IS NULL OR EXISTS (SELECT 1 FROM tips t WHERE t.id = c.tip_id AND ${oldTip}))
             AND (c.transfer_reference IS NOT NULL OR c.charge_reference IS NOT NULL
                  OR c.account_reference <> ${DELETED}) ${limit})`)) +
      (await run(sql`
        UPDATE share_transfers SET out_reference = NULL, in_reference = NULL WHERE id IN (
          SELECT s.id FROM share_transfers s JOIN tips t ON t.id = s.tip_id
           WHERE s.status IN ('done', 'cancelled') AND greatest(s.created_at, s.updated_at) < ${cutoff}
             AND (s.out_reference IS NOT NULL OR s.in_reference IS NOT NULL) AND ${oldTip} ${limit})`));
    // Used ones only: an unused credit is money still owed towards a later withdrawal's fee.
    await run(sql`
      DELETE FROM provider_fee_credits WHERE transfer_reference IN (
        SELECT f.transfer_reference FROM provider_fee_credits f JOIN payouts o ON o.id = f.used_by_payout_id
         WHERE o.status IN ('PAID', 'FAILED', 'REVERSED') AND greatest(o.created_at, o.paid_at) < ${cutoff} ${limit})`);
    const payouts = await run(sql`
      UPDATE payouts SET provider_reference = NULL, fee_transfer_reference = NULL, account_reference = NULL
       WHERE id IN (
        SELECT o.id FROM payouts o
         WHERE o.status IN ('PAID', 'FAILED', 'REVERSED') AND greatest(o.created_at, o.paid_at) < ${cutoff}
           AND (o.provider_reference IS NOT NULL OR o.fee_transfer_reference IS NOT NULL
                OR o.account_reference IS NOT NULL) ${limit})`);
    const purchases =
      (await run(sql`
      UPDATE pro_purchases SET provider_reference = NULL, checkout_url = NULL, account_reference = NULL,
             charge_reference = NULL
       WHERE id IN (
        SELECT b.id FROM pro_purchases b
         WHERE b.status IN ('PAID', 'FAILED', 'EXPIRED') AND greatest(b.created_at, b.updated_at) < ${cutoff}
           AND NOT EXISTS (SELECT 1 FROM pro_refunds r WHERE r.purchase_id = b.id
                            AND r.status NOT IN ('PAID', 'FAILED'))
           AND (b.provider_reference IS NOT NULL OR b.checkout_url IS NOT NULL
                OR b.account_reference IS NOT NULL OR b.charge_reference IS NOT NULL) ${limit})`)) +
      // Pro bought in the phone app: the store's own numbers, once it is no longer asked about them.
      (await run(sql`
        UPDATE store_payments SET reference = 'deleted:' || id WHERE id IN (
          SELECT m.id FROM store_payments m JOIN store_subscriptions s ON s.id = m.subscription_id
           WHERE s.next_read_at IS NULL AND greatest(m.created_at, m.paid_until) < ${cutoff}
             AND m.reference NOT LIKE 'deleted:%' ${limit})`)) +
      (await run(sql`
        UPDATE store_subscriptions SET reference = 'deleted:' || id WHERE id IN (
          SELECT s.id FROM store_subscriptions s
           WHERE s.next_read_at IS NULL AND greatest(s.created_at, s.paid_until) < ${cutoff}
             AND s.reference NOT LIKE 'deleted:%' ${limit})`));
    const checkouts = await run(sql`
      UPDATE api_checkouts SET supporter_name = NULL, message = NULL, return_url = NULL, metadata = '{}'::jsonb
       WHERE id IN (
        SELECT c.id FROM api_checkouts c
         WHERE c.status <> 'pending' AND c.created_at < ${cutoff}
           AND (c.supporter_name IS NOT NULL OR c.message IS NOT NULL OR c.return_url IS NOT NULL
                OR c.metadata <> '{}'::jsonb) ${limit})`);
    // The row stays: its event id still stops a resent event being handled twice.
    const events = await run(sql`
      UPDATE provider_events SET payload = '{}'::jsonb WHERE id IN (
        SELECT e.id FROM provider_events e
         WHERE e.received_at < ${cutoff} AND e.payload <> '{}'::jsonb ${limit})`);
    return {
      tips,
      attempts,
      refunds,
      disputes,
      transfers,
      payouts,
      purchases,
      checkouts,
      events,
    };
  });
}
