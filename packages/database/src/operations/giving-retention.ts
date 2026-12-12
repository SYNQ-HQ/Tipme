import {
  GIVING_GIFT_EVENT_PAYLOAD_DAYS,
  GIVING_RECEIPT_EMAIL_DAYS,
  GIVING_RECEIPT_LINK_DAYS,
} from '@tipme/domain';
import { sql } from 'drizzle-orm';
import type { Database } from '../client.js';
import { guarded } from './errors.js';

// TipMe Giving, Task 17 (spec §8): a giver's receipt email is used for the receipt only. Unless
// the giver ticked "Share my contact with {Organisation}", it is deleted after
// GIVING_RECEIPT_EMAIL_DAYS. Only the sealed address and its hint go: the gift, its amount and any
// name the giver gave stay. Verification documents are not purged here (kept while active plus 6
// years after closing; no job in phase 1, see docs/security/privacy-register.md).

const DAY_MS = 86_400_000;
/** Gifts cleared per statement, so one run never holds a long lock. */
export const GIVING_RETENTION_BATCH = 1000;

/**
 * Clears `receipt_email_sealed`, `receipt_email_hint` and any receipt link still waiting
 * (`receipt_link_sealed`, Task 18) on unshared gifts older than the
 * retention time, 1,000 ids at a time. Safe to repeat: a gift with no email left is not selected,
 * so a second run deletes 0. Runs whatever the `giving` switch says.
 */
export function deleteExpiredReceiptEmails(
  db: Database,
  now: Date,
  options: { batchSize?: number } = {},
): Promise<{ deleted: number }> {
  const batchSize = options.batchSize ?? GIVING_RETENTION_BATCH;
  const cutoff = new Date(now.getTime() - GIVING_RECEIPT_EMAIL_DAYS * DAY_MS);
  return guarded(async () => {
    let deleted = 0;
    for (;;) {
      const result = await db.execute(sql`
        UPDATE giving_gifts
           SET receipt_email_sealed = NULL, receipt_email_hint = NULL, receipt_link_sealed = NULL
         WHERE id IN (
           SELECT id FROM giving_gifts
            WHERE share_contact = false
              AND created_at < ${cutoff.toISOString()}::timestamptz
              AND (receipt_email_sealed IS NOT NULL OR receipt_email_hint IS NOT NULL
                   OR receipt_link_sealed IS NOT NULL)
            ORDER BY id
            LIMIT ${batchSize})
        RETURNING id`);
      const count = result.rows.length;
      deleted += count;
      if (count < batchSize) return { deleted };
    }
  });
}

/**
 * Task 18: a failed gift keeps its sealed receipt link so a late payment can still be receipted, for
 * GIVING_RECEIPT_LINK_DAYS; after that the link goes, whatever `share_contact` says (the link is a
 * bearer token, not contact data). Success clears its own link once the receipt is queued, and a
 * pending gift is reconciled within 30 minutes, so only failed gifts are swept. Safe to repeat.
 */
export function deleteStaleReceiptLinks(
  db: Database,
  now: Date,
  options: { batchSize?: number } = {},
): Promise<{ cleared: number }> {
  const batchSize = options.batchSize ?? GIVING_RETENTION_BATCH;
  const cutoff = new Date(now.getTime() - GIVING_RECEIPT_LINK_DAYS * DAY_MS);
  return guarded(async () => {
    let cleared = 0;
    for (;;) {
      const result = await db.execute(sql`
        UPDATE giving_gifts
           SET receipt_link_sealed = NULL
         WHERE id IN (
           SELECT id FROM giving_gifts
            WHERE status = 'failed'
              AND created_at < ${cutoff.toISOString()}::timestamptz
              AND receipt_link_sealed IS NOT NULL
            ORDER BY id
            LIMIT ${batchSize})
        RETURNING id`);
      const count = result.rows.length;
      cleared += count;
      if (count < batchSize) return { cleared };
    }
  });
}

/**
 * Final review A, M6: empties the payload of gift events received more than
 * GIVING_GIFT_EVENT_PAYLOAD_DAYS ago (`'{}'`), 1,000 at a time. The row stays: its provider event id
 * still deduplicates a resent event, and its type, time and gift remain for staff. Pretend payloads
 * hold no personal data. A real partner's gift event (You collect, Giving phase 2 Task 8) is stored as
 * the adapter's normalised event (ids, status, amounts), never the raw body, so it carries no payer
 * details either. Safe to repeat.
 */
export function clearOldGiftEventPayloads(
  db: Database,
  now: Date,
  options: { batchSize?: number } = {},
): Promise<{ cleared: number }> {
  const batchSize = options.batchSize ?? GIVING_RETENTION_BATCH;
  const cutoff = new Date(
    now.getTime() - GIVING_GIFT_EVENT_PAYLOAD_DAYS * DAY_MS,
  );
  return guarded(async () => {
    let cleared = 0;
    for (;;) {
      const result = await db.execute(sql`
        UPDATE giving_gift_events
           SET payload = '{}'::jsonb
         WHERE id IN (
           SELECT id FROM giving_gift_events
            WHERE received_at < ${cutoff.toISOString()}::timestamptz
              AND payload <> '{}'::jsonb
            ORDER BY id
            LIMIT ${batchSize})
        RETURNING id`);
      const count = result.rows.length;
      cleared += count;
      if (count < batchSize) return { cleared };
    }
  });
}
