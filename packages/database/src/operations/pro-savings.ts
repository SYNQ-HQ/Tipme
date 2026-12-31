import {
  DEFAULT_PLAN_FEE_RATES,
  lastTwelveWeeks,
  proSavingsOfTip,
  proSavingsTotal,
  type FeePlan,
} from '@tipme/domain';
import { sql } from 'drizzle-orm';
import type { Database } from '../client.js';
import { lagosDay } from './earnings.js';
import { guarded } from './errors.js';
import { planFeeRatesInForce } from './plan-fee-rates.js';

const ZONE = 'Africa/Lagos';

export interface ProSavingsResult {
  /** The page's plan now: Pro reads what Pro kept, Free what Pro would have kept. */
  basis: FeePlan;
  savedMinor: bigint;
  /** Tips the number is made of. */
  counted: number;
  /** Confirmed tips of the plan left out: a deal, reward or waiver, a business share, or a mismatch. */
  leftOut: number;
  /** The Lagos dates counted (the earnings trend's 12 weeks). */
  from: string;
  to: string;
}

/**
 * What Pro kept, or would have kept, for one page in the last 12 weeks (owner, 13 Dec 2026).
 * Confirmed tips of the page itself (a team tip names a location, not the page), on the Lagos day
 * they were confirmed, from each quote's recorded fee: never an estimate (proSavingsOfTip).
 * Refunded or charged-back tips are not counted; tips shared with a business are left out. The Free
 * rate a Pro tip is compared with is the stored rate row in force when the tip was quoted, or the
 * coded defaults when none was stored then (exactly what the quote itself used).
 */
export function proSavings(
  db: Database,
  input: {
    profileId: string;
    /** The plan the caller already read (GET /v1/me/pro's), so the words and the number agree. */
    basis: FeePlan;
    now: Date;
  },
): Promise<ProSavingsResult> {
  const window = lastTwelveWeeks(lagosDay(input.now));
  if (!window) throw new RangeError('bad date');
  return proSavingsBetween(db, { ...input, window }).then(
    ({ basis, savedMinor, counted, leftOut, from, to }) => ({
      basis,
      savedMinor,
      counted,
      leftOut,
      from,
      to,
    }),
  );
}

/**
 * The same over any Lagos dates, both counted, with what those tips came to before any fee (the ones
 * left out of the saving are still tips).
 */
export function proSavingsBetween(
  db: Database,
  input: {
    profileId: string;
    basis: FeePlan;
    now: Date;
    window: { from: string; to: string };
  },
): Promise<ProSavingsResult & { grossMinor: bigint }> {
  const { basis, window } = input;
  return guarded(async () => {
    const current = await planFeeRatesInForce(db, input.now);
    const rows = await db.execute<{
      tip_gross: string;
      quoted: string;
      taken: string;
      version: string;
      free_bps: number | null;
      pro_bps: number | null;
      shared: boolean;
    }>(sql`
      SELECT t.gross_minor::text AS tip_gross, q.tip_minor::text AS quoted,
             (q.platform_fee_minor + q.provider_fee_minor)::text AS taken,
             q.fee_policy_version AS version, r.free_bps, r.pro_bps,
             (s.tip_id IS NOT NULL) AS shared
        FROM tips t
        JOIN payment_intents i ON i.id = t.intent_id
        JOIN tip_quotes q ON q.id = i.quote_id
        LEFT JOIN LATERAL (
          SELECT free_bps, pro_bps FROM plan_fee_rates
           WHERE effective_from <= q.created_at
           ORDER BY effective_from DESC, created_at DESC LIMIT 1
        ) r ON true
        LEFT JOIN tip_business_shares s ON s.tip_id = t.id
       WHERE t.profile_id = ${input.profileId} AND t.status = 'SUCCEEDED'
         AND t.completed_at IS NOT NULL AND t.currency = 'NGN'
         AND t.completed_at >= (${window.from}::date::timestamp AT TIME ZONE ${ZONE})
         AND t.completed_at < ((${window.to}::date + 1)::timestamp AT TIME ZONE ${ZONE})
         -- Refunded or charged back: the person kept nothing of it (the repo's reversal check).
         AND NOT EXISTS (SELECT 1 FROM ledger_transactions rv
                          WHERE rv.tip_id = t.id AND rv.operation_type = 'reversal')`);
    const total = proSavingsTotal(
      rows.rows.map((row) => {
        // A tip whose own gross differs from its quote's says two things: left out.
        if (row.tip_gross !== row.quoted) return { kind: 'left_out' as const };
        // Shared with a business: it took its share of what the person received, so of any saving
        // too. Left out rather than worked out (owner's ruling, 13 Dec 2026).
        if (row.shared) return { kind: 'left_out' as const };
        const stored = row.free_bps !== null && row.pro_bps !== null;
        return proSavingsOfTip({
          basis,
          version: row.version,
          grossMinor: BigInt(row.quoted),
          takenMinor: BigInt(row.taken),
          freeBpsThen: stored
            ? BigInt(row.free_bps!)
            : DEFAULT_PLAN_FEE_RATES.freeBps,
          proBpsThen: stored
            ? BigInt(row.pro_bps!)
            : DEFAULT_PLAN_FEE_RATES.proBps,
          currentProBps: current.proBps,
        });
      }),
    );
    const grossMinor = rows.rows.reduce(
      (sum, row) => sum + BigInt(row.tip_gross),
      0n,
    );
    return { basis, ...total, grossMinor, from: window.from, to: window.to };
  });
}
