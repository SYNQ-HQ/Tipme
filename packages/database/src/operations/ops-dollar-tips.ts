import type {
  OpsDollarTips,
  OpsDollarTipsRow,
  OpsDollarTipView,
} from '@tipme/contracts';
import { sql } from 'drizzle-orm';
import type { Database } from '../client.js';
import { dollarChargeView } from './dollar-charge.js';
import { latestDollarRate } from './dollar-rate.js';
import {
  dollarTipHistory,
  dollarTipSettingsInForce,
  waitingDollarTipsRequest,
  type DollarTipSettingsRow,
} from './dollar-tip-settings.js';
import { guarded } from './errors.js';
import { featureOn } from './feature-switches.js';

/* Tips from abroad (ADR-0018), what staff read: the settings and the last rate, and one tip's dollars. */

const HISTORY = 50;

const rowView = (row: DollarTipSettingsRow): OpsDollarTipsRow => ({
  id: row.id,
  cardRateBps: row.cardRateBps,
  cardFixedMinor: row.cardFixedMinor.toString(),
  minMinor: row.minMinor.toString(),
  cushionBps: row.cushionBps,
  effectiveFrom: row.effectiveFrom.toISOString(),
  setBy: row.setBy,
  approvedBy: row.approvedBy,
  reason: row.reason,
  createdAt: row.createdAt.toISOString(),
});

export function opsDollarTips(db: Database): Promise<OpsDollarTips> {
  return guarded(async () => {
    const [current, history, waitingRequestId, switchOn, rate] =
      await Promise.all([
        dollarTipSettingsInForce(db),
        dollarTipHistory(db, HISTORY),
        waitingDollarTipsRequest(db),
        featureOn(db, 'dollar_tips'),
        latestDollarRate(db),
      ]);
    return {
      current: current && rowView(current),
      history: history.map(rowView),
      waitingRequestId,
      switchOn,
      latestRate: rate && {
        rateMinor: rate.rateMinor.toString(),
        readAt: rate.readAt.toISOString(),
        used: rate.used,
      },
    };
  });
}

/** Null for no such tip; `dollars` null for a naira tip. */
export function opsDollarTip(
  db: Database,
  tipId: string,
): Promise<{ dollars: OpsDollarTipView | null } | null> {
  return guarded(async () => {
    const { rows } = await db.execute<{
      tip: string | null;
      card_fee: string;
      total: string;
      rate: string;
      reading: string;
      exchanged_ms: string | null;
      reference: string | null;
      returned: string;
    }>(sql`
      SELECT c.tip_minor::text AS tip, c.card_fee_minor::text AS card_fee, c.total_minor::text AS total,
             c.rate_minor::text AS rate, r.rate_minor::text AS reading,
             (extract(epoch FROM x.exchanged_at) * 1000)::bigint::text AS exchanged_ms, x.reference,
             -- Cents: what paid refunds gave back and lost disputes took, as they were booked.
             (SELECT COALESCE(SUM(e.amount_minor), 0) FROM ledger_transactions l
               JOIN ledger_entries e ON e.transaction_id = l.id AND e.side = 'credit'
               JOIN ledger_accounts a ON a.id = e.account_id AND a.code = 'platform_clearing'
              WHERE l.tip_id = t.id AND l.operation_type = 'dollar_reversal')::text AS returned
        FROM tips t
        JOIN payment_intents i ON i.id = t.intent_id
        LEFT JOIN tip_dollar_charges c ON c.quote_id = i.quote_id
        LEFT JOIN dollar_rate_readings r ON r.id = c.reading_id
        LEFT JOIN dollar_exchange_tips xt ON xt.tip_id = t.id
        LEFT JOIN dollar_exchanges x ON x.id = xt.exchange_id
       WHERE t.id = ${tipId}`);
    const row = rows[0];
    if (!row) return null;
    if (row.tip === null) return { dollars: null };
    return {
      dollars: {
        charge: dollarChargeView({
          currency: 'USD',
          tipMinor: BigInt(row.tip),
          cardFeeMinor: BigInt(row.card_fee),
          totalMinor: BigInt(row.total),
        }),
        rateMinor: row.rate,
        readingMinor: row.reading,
        exchangedAt: row.exchanged_ms
          ? new Date(Number(row.exchanged_ms)).toISOString()
          : null,
        exchangeReference: row.reference,
        returnedMinor: row.returned,
      },
    };
  });
}
