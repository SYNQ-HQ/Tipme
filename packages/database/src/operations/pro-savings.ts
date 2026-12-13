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
import { guarded, OperationError } from './errors.js';
import { planFeeRatesInForce } from './plan-fee-rates.js';

const ZONE = 'Africa/Lagos';

export interface ProSavingsResult {
  /** The page's plan now: Pro reads what Pro kept, Free what Pro would have kept. */
  basis: FeePlan;
  savedMinor: bigint;
  /** Tips the number is made of. */
  counted: number;
  /** Confirmed tips of the plan that couldn't be worked out from what was stored (left out). */
  leftOut: number;
  /** The Lagos dates counted (the earnings trend's 12 weeks). */
  from: string;
  to: string;
}

/**
 * What Pro kept, or would have kept, for one page in the last 12 weeks (owner, 13 Dec 2026).
 * Confirmed tips of the page itself (a team tip names a location, not the page), on the Lagos day
 * they were confirmed, from each quote's recorded fee: never an estimate (proSavingsOfTip). The Free
 * rate a Pro tip is compared with is the stored rate row in force when the tip was quoted, or the
 * coded defaults when none was stored then (exactly what the quote itself used).
 */
export function proSavings(
  db: Database,
  input: { profileId: string; now: Date },
): Promise<ProSavingsResult> {
  const window = lastTwelveWeeks(lagosDay(input.now));
  if (!window) throw new RangeError('bad date');
  return guarded(async () => {
    const plan = await db.execute<{ plan: string }>(
      sql`SELECT plan FROM profiles WHERE id = ${input.profileId}`,
    );
    const page = plan.rows[0];
    if (!page) throw new OperationError('PROFILE_NOT_FOUND');
    const basis: FeePlan = page.plan === 'pro' ? 'pro' : 'free';
    const current = await planFeeRatesInForce(db, input.now);
    const rows = await db.execute<{
      tip_gross: string;
      quoted: string;
      taken: string;
      version: string;
      free_bps: number | null;
      pro_bps: number | null;
    }>(sql`
      SELECT t.gross_minor::text AS tip_gross, q.tip_minor::text AS quoted,
             (q.platform_fee_minor + q.provider_fee_minor)::text AS taken,
             q.fee_policy_version AS version, r.free_bps, r.pro_bps
        FROM tips t
        JOIN payment_intents i ON i.id = t.intent_id
        JOIN tip_quotes q ON q.id = i.quote_id
        LEFT JOIN LATERAL (
          SELECT free_bps, pro_bps FROM plan_fee_rates
           WHERE effective_from <= q.created_at
           ORDER BY effective_from DESC, created_at DESC LIMIT 1
        ) r ON true
       WHERE t.profile_id = ${input.profileId} AND t.status = 'SUCCEEDED'
         AND t.completed_at IS NOT NULL AND t.currency = 'NGN'
         AND t.completed_at >= (${window.from}::date::timestamp AT TIME ZONE ${ZONE})
         AND t.completed_at < ((${window.to}::date + 1)::timestamp AT TIME ZONE ${ZONE})`);
    const total = proSavingsTotal(
      rows.rows.map((row) => {
        // A tip whose own gross differs from its quote's says two things: left out.
        if (row.tip_gross !== row.quoted) return { kind: 'left_out' as const };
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
    return { basis, ...total, from: window.from, to: window.to };
  });
}
