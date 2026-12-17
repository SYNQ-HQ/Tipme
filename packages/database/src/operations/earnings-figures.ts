import type { EarningsFigures, EarningsSource } from '@tipme/contracts';
import {
  DEFAULT_PLAN_FEE_RATES,
  proSavingsOfTip,
  proSavingsTotal,
  type FeePlan,
} from '@tipme/domain';
import { sql } from 'drizzle-orm';
import type { Database } from '../client.js';
import { lagosDay, trendSpan } from './earnings.js';
import { guarded } from './errors.js';
import { planFeeRatesInForce } from './plan-fee-rates.js';

// The figures under the poster Earnings chart (Pro). The same confirmed tips the chart counts, over
// the chart's own span, read from each tip's quote: what was given (tip_minor), the fees (TipMe's
// share plus processing) and what was kept. Kobo, as bigint sums.

const ZONE = 'Africa/Lagos';

/** The Pro figure counts the tips the savings read counts (proSavings in the Pro branch), over any span. */
async function proKept(
  db: Database,
  input: {
    profileId: string;
    basis: FeePlan;
    from: string;
    to: string;
    now: Date;
  },
): Promise<EarningsFigures['proKept']> {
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
       AND t.completed_at >= (${input.from}::date::timestamp AT TIME ZONE ${ZONE})
       AND t.completed_at < ((${input.to}::date + 1)::timestamp AT TIME ZONE ${ZONE})
       -- Refunded or charged back: the person kept nothing of it.
       AND NOT EXISTS (SELECT 1 FROM ledger_transactions rv
                        WHERE rv.tip_id = t.id AND rv.operation_type = 'reversal')`);
  const total = proSavingsTotal(
    rows.rows.map((row) => {
      // A tip whose own gross differs from its quote's says two things; one shared with a business
      // took a share of any saving too: left out rather than worked out.
      if (row.tip_gross !== row.quoted || row.shared)
        return { kind: 'left_out' as const };
      const stored = row.free_bps !== null && row.pro_bps !== null;
      return proSavingsOfTip({
        basis: input.basis,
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
  if (total.counted === 0) return null;
  return {
    basis: input.basis,
    amountMinor: total.savedMinor.toString(),
    counted: total.counted,
    leftOut: total.leftOut,
    freeBps: Number(current.freeBps),
    proBps: Number(current.proBps),
  };
}

/** Rounded half up to the kobo; null over no tips. */
function averageOf(total: bigint, tips: number): string | null {
  if (tips <= 0) return null;
  const count = BigInt(tips);
  return ((total * 2n + count) / (count * 2n)).toString();
}

/**
 * The figures over the trend's span (12 weeks, 12 months, or the years that have tips).
 *
 * Sources are only what TipMe records: a campaign (tip_campaigns), a tip made through a business
 * (business_location_id), a tip added to a celebration (celebration_moment_id), or the page itself.
 * The page's link, QR code and search are not recorded apart, so they are one source, never split.
 */
export function earningsFigures(
  db: Database,
  profileId: string,
  input: {
    unit: 'week' | 'month' | 'year' | 'all';
    /** The page's plan now: Pro reads what Pro kept, Free what Pro would have kept. */
    basis: FeePlan;
    now: Date;
  },
): Promise<EarningsFigures> {
  const today = lagosDay(input.now);
  return guarded(async () => {
    const { from, to } = await trendSpan(db, profileId, input.unit, today);
    const totals = await db.execute<{
      tips: number;
      gross: string;
      fees: string;
      net: string;
    }>(sql`
      SELECT COUNT(*)::int AS tips,
             COALESCE(SUM(q.tip_minor), 0)::text AS gross,
             COALESCE(SUM(q.platform_fee_minor + q.provider_fee_minor), 0)::text AS fees,
             COALESCE(SUM(q.recipient_net_minor), 0)::text AS net
        FROM tips t
        JOIN payment_intents i ON i.id = t.intent_id
        JOIN tip_quotes q ON q.id = i.quote_id
       WHERE t.profile_id = ${profileId} AND t.status = 'SUCCEEDED' AND t.completed_at IS NOT NULL
         AND t.completed_at >= (${from}::date::timestamp AT TIME ZONE ${ZONE})
         AND t.completed_at < ((${to}::date + 1)::timestamp AT TIME ZONE ${ZONE})`);
    const row = totals.rows[0];
    const tips = row?.tips ?? 0;
    const gross = BigInt(row?.gross ?? '0');
    const sourceRows = await db.execute<{
      kind: EarningsSource['kind'];
      name: string | null;
      net: string;
      tips: number;
    }>(sql`
      SELECT CASE WHEN c.id IS NOT NULL THEN 'campaign'
                  WHEN t.business_location_id IS NOT NULL THEN 'business'
                  WHEN t.celebration_moment_id IS NOT NULL THEN 'celebration'
                  ELSE 'page' END AS kind,
             c.name AS name, SUM(q.recipient_net_minor)::text AS net, COUNT(*)::int AS tips
        FROM tips t
        JOIN payment_intents i ON i.id = t.intent_id
        JOIN tip_quotes q ON q.id = i.quote_id
        LEFT JOIN tip_campaigns tc ON tc.tip_id = t.id
        LEFT JOIN campaigns c ON c.id = tc.campaign_id
       WHERE t.profile_id = ${profileId} AND t.status = 'SUCCEEDED' AND t.completed_at IS NOT NULL
         AND t.completed_at >= (${from}::date::timestamp AT TIME ZONE ${ZONE})
         AND t.completed_at < ((${to}::date + 1)::timestamp AT TIME ZONE ${ZONE})
       GROUP BY 1, c.id, c.name`);
    const sources: EarningsSource[] = sourceRows.rows
      .map((source) => ({
        kind: source.kind,
        name: source.name,
        netMinor: source.net,
        tips: source.tips,
      }))
      .sort((a, b) => {
        const diff = BigInt(b.netMinor) - BigInt(a.netMinor);
        return diff > 0n
          ? 1
          : diff < 0n
            ? -1
            : (a.name ?? '').localeCompare(b.name ?? '');
      });
    // The best month, for all time only: a Free page has no chart to name it.
    let best: EarningsFigures['best'] = null;
    if (input.unit === 'all') {
      const months = await db.execute<{
        start: string;
        net: string;
        tips: number;
      }>(sql`
        SELECT to_char(date_trunc('month', t.completed_at AT TIME ZONE ${ZONE}), 'YYYY-MM-DD') AS start,
               SUM(q.recipient_net_minor)::text AS net, COUNT(*)::int AS tips
          FROM tips t
          JOIN payment_intents i ON i.id = t.intent_id
          JOIN tip_quotes q ON q.id = i.quote_id
         WHERE t.profile_id = ${profileId} AND t.status = 'SUCCEEDED' AND t.completed_at IS NOT NULL
         GROUP BY 1 ORDER BY SUM(q.recipient_net_minor) DESC, 1 DESC LIMIT 1`);
      const top = months.rows[0];
      if (top) best = { from: top.start, netMinor: top.net, tips: top.tips };
    }
    return {
      currency: 'NGN',
      unit: input.unit,
      best,
      from,
      to,
      tips,
      netMinor: row?.net ?? '0',
      grossMinor: gross.toString(),
      feesMinor: row?.fees ?? '0',
      averageGrossMinor: averageOf(gross, tips),
      sources,
      proKept: await proKept(db, {
        profileId,
        basis: input.basis,
        from,
        to,
        now: input.now,
      }),
    };
  });
}
