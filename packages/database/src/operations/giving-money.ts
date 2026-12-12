import { buildGiftCollectPosting, type GivingRoute } from '@tipme/domain';
import { sql } from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import { bookDirectGift } from './giving-direct-money.js';
import { scheduleGiftTransfer } from './giving-collect-transfers.js';
import { guarded } from './errors.js';
import { postLedgerTransaction } from './ledger.js';

// Giving phase 2, slice 1 (plan Task 5; C1, C2, C3): a gift's money in TipMe's ledger. Organisations
// are a third owner beside people and businesses: what TipMe holds for one is an organisation owner
// on `held_for_recipients` (so the reserve check counts it unchanged), and what it owes one is its
// own `organisation_payable`.

/**
 * Books a confirmed gift on its own route (§5.3: the gift's, never the organisation's), once: the
 * operation key `gift_payment.<giftId>` makes a repeat a no-op. A collect gift is posted from its
 * price snapshot and the partner's actual fee from the read-back (`buildGiftCollectPosting`).
 * `booked` says the gift's posting exists (made now or before); a direct gift answers false.
 * `paidIn` is the environment the payment was confirmed in, which the gift's transfer is sent in.
 */
export async function bookGiftPayment(
  tx: Tx,
  gift: {
    id: string;
    organisationId: string;
    route: GivingRoute;
    amountMinor: bigint;
    currency: string;
    feeMinor: bigint | null;
    organisationMinor: bigint | null;
  },
  actualProviderFeeMinor: bigint,
  paidIn?: 'sandbox' | 'live',
): Promise<{ booked: boolean }> {
  if (gift.route === 'direct') {
    return bookDirectGift(tx, gift, actualProviderFeeMinor);
  }
  if (gift.route !== 'collect')
    throw new Error(`gift ${gift.id} has an unknown route`);
  if (gift.feeMinor === null || gift.organisationMinor === null)
    throw new Error(`collect gift ${gift.id} has no price snapshot to book`);
  await postLedgerTransaction(tx, {
    operationType: 'gift_payment',
    operationKey: `gift_payment.${gift.id}`,
    currency: gift.currency,
    giftId: gift.id,
    lines: buildGiftCollectPosting({
      amountMinor: gift.amountMinor,
      feeMinor: gift.feeMinor,
      organisationMinor: gift.organisationMinor,
      actualProviderFeeMinor,
      organisationId: gift.organisationId,
    }),
    traceId: null,
  });
  await scheduleGiftTransfer(tx, {
    id: gift.id,
    organisationId: gift.organisationId,
    organisationMinor: gift.organisationMinor,
    currency: gift.currency,
    paidIn,
  });
  return { booked: true };
}

/** Σ `held_for_recipients` for an organisation (debits less credits): what TipMe holds for it. */
export function organisationHeld(
  db: Database | Tx,
  organisationId: string,
): Promise<bigint> {
  return guarded(async () => {
    const result = await db.execute<{ held: string }>(sql`
      SELECT coalesce(SUM(CASE WHEN e.side = 'debit' THEN e.amount_minor ELSE -e.amount_minor END), 0)::text AS held
        FROM ledger_entries e JOIN ledger_accounts a ON a.id = e.account_id
       WHERE a.code = 'held_for_recipients' AND a.organisation_id = ${organisationId}`);
    return BigInt(result.rows[0]?.held ?? '0');
  });
}
