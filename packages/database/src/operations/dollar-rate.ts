import { and, desc, eq, gt, gte, lte, sql } from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import { dollarRateReadings, issues } from '../schema.js';
import { openSpellIssue } from './collect-reserve.js';
import type { DollarTipSettingsRow } from './dollar-tip-settings.js';
import { guarded } from './errors.js';
import { newId } from './ids.js';
import { markResolved } from './issues.js';

/*
 * The dollar rate (ADR-0018): the payment partner's own, read as someone tips and never typed in. Every
 * reading is kept. The caller asks the partner outside any transaction, between `dollarRateNow` and
 * `recordDollarRate`.
 */

/** A reading is used again for this long, so many supporters at once don't each ask. */
export const DOLLAR_RATE_FRESH_MS = 5 * 60 * 1000;
/** A new reading is compared with the last good one of this long ago or less. */
export const DOLLAR_RATE_COMPARE_MS = 24 * 60 * 60 * 1000;

export type DollarRateReading = typeof dollarRateReadings.$inferSelect;

/** Whose rate: the partner as payment rows record it, and its environment. */
export interface DollarRateSource {
  provider: string;
  environment: 'sandbox' | 'live';
}

type InForce = Pick<DollarTipSettingsRow, 'effectiveFrom'>;

const from = ({ provider, environment }: DollarRateSource) =>
  and(
    eq(dollarRateReadings.provider, provider),
    eq(dollarRateReadings.environment, environment),
  );

/** The newest reading of all, for staff. */
export async function latestDollarRate(
  db: Database | Tx,
): Promise<DollarRateReading | null> {
  const [row] = await db
    .select()
    .from(dollarRateReadings)
    .orderBy(
      desc(dollarRateReadings.readAt),
      desc(dollarRateReadings.createdAt),
    )
    .limit(1);
  return row ?? null;
}

/**
 * The rate to quote at now: a good reading under five minutes old; `closed` when the newest one that
 * young had jumped and staff haven't accepted it since; `ask` otherwise.
 */
export function dollarRateNow(
  db: Database,
  input: DollarRateSource & { settings: InForce; now: Date },
): Promise<DollarRateReading | 'closed' | 'ask'> {
  return guarded(async () => {
    const [row] = await db
      .select()
      .from(dollarRateReadings)
      .where(
        and(
          from(input),
          gt(
            dollarRateReadings.readAt,
            new Date(input.now.getTime() - DOLLAR_RATE_FRESH_MS),
          ),
          lte(dollarRateReadings.readAt, input.now),
        ),
      )
      .orderBy(
        desc(dollarRateReadings.readAt),
        desc(dollarRateReadings.createdAt),
      )
      .limit(1);
    if (!row) return 'ask';
    if (row.used) return row;
    return row.readAt >= input.settings.effectiveFrom ? 'closed' : 'ask';
  });
}

/** More than 10% away from the last good rate, either way. */
const jumped = (rate: bigint, last: bigint) => {
  const gap = rate > last ? rate - last : last - rate;
  return gap * 10n > last;
};

/** "₦1,485.00": a rate in kobo for one dollar, as staff read it. */
const naira = (minor: bigint) =>
  `₦${(minor / 100n).toString().replace(/\B(?=(\d{3})+$)/g, ',')}.${String(minor % 100n).padStart(2, '0')}`;

/**
 * Keeps what the partner answered. A rate that jumped from the last good one of the past 24 hours is
 * kept but never used: null, with one open money issue however many quotes meet it. Readings from before
 * the settings in force are not compared, so storing the settings again accepts a real jump. A good
 * reading settles an open jump.
 */
export function recordDollarRate(
  db: Database,
  input: DollarRateSource & {
    rateMinor: bigint;
    /** When the partner was asked. */
    readAt: Date;
    settings: InForce;
  },
): Promise<DollarRateReading | null> {
  return guarded(() =>
    db.transaction(async (tx) => {
      const { provider, environment, rateMinor, readAt } = input;
      const scope = `${provider}.${environment}`;
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtextextended(${`dollar_rate:${scope}`}, 0))`,
      );
      const compareFrom = new Date(
        Math.max(
          readAt.getTime() - DOLLAR_RATE_COMPARE_MS,
          input.settings.effectiveFrom.getTime(),
        ),
      );
      const [last] = await tx
        .select()
        .from(dollarRateReadings)
        .where(
          and(
            from(input),
            eq(dollarRateReadings.used, true),
            gte(dollarRateReadings.readAt, compareFrom),
          ),
        )
        .orderBy(
          desc(dollarRateReadings.readAt),
          desc(dollarRateReadings.createdAt),
        )
        .limit(1);
      const wild = last !== undefined && jumped(rateMinor, last.rateMinor);
      const [row] = await tx
        .insert(dollarRateReadings)
        .values({
          id: newId(),
          provider,
          environment,
          rateMinor,
          used: !wild,
          readAt,
        })
        .returning();
      if (!row) throw new Error('a rate reading was not kept');
      if (wild) {
        await openSpellIssue(tx, {
          kind: 'dollar_rate_jump',
          scope,
          note: `One dollar went from ${naira(last.rateMinor)} to ${naira(rateMinor)}, more than 10% in a day. Dollar tips are closed until it is back in range, or until the dollar settings are stored again to accept it.`,
          now: readAt,
        });
        return null;
      }
      const open = await tx
        .select({ id: issues.id })
        .from(issues)
        .where(
          and(
            eq(issues.kind, 'dollar_rate_jump'),
            eq(issues.status, 'open'),
            sql`${issues.dedupeKey} LIKE ${`dollar_rate_jump.${scope}.%`}`,
          ),
        );
      for (const { id } of open)
        await markResolved(tx, {
          issueId: id,
          resolvedBy: 'system',
          staffUserId: null,
          reason: 'A dollar rate in range was read again.',
          now: readAt,
        });
      return row;
    }),
  );
}
