import { and, desc, eq, lte, sql } from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import { approvalRequests, dollarTipSettings } from '../schema.js';
import { capWords } from './app-fee-settings.js';
import { recordAudit } from './audit.js';
import { dollarsText } from './dollar-charge.js';
import { OperationError } from './errors.js';
import { newId } from './ids.js';
import { withAuditChange } from './staff.js';

/*
 * Tips from abroad (ADR-0018): what the partner takes from a dollar card, the smallest dollar tip and
 * the cushion taken off its exchange rate, append-only as the app fee cap (app-fee-settings.ts). NO
 * coded default and NO seed row: with none stored no page offers dollars and `dollar_tips` can't turn
 * on. The rate is never here: it is read from the partner (dollar-rate.ts).
 */

export const DOLLAR_TIPS_CHANGE_ACTION = 'dollar_tips.change';

/** `cardFixedMinor` and `minMinor` are cents. */
export interface DollarTipSettings {
  cardRateBps: number;
  cardFixedMinor: bigint;
  minMinor: bigint;
  cushionBps: number;
}

export type DollarTipSettingsRow = typeof dollarTipSettings.$inferSelect;

/**
 * The settings in force at `at`: the latest row with `effective_from` ≤ `at`; null when none. Rows are
 * stamped by the database's clock, so leave `at` out to read one just stored.
 */
export async function dollarTipSettingsInForce(
  db: Database | Tx,
  at?: Date,
): Promise<DollarTipSettingsRow | null> {
  const [row] = await db
    .select()
    .from(dollarTipSettings)
    .where(lte(dollarTipSettings.effectiveFrom, at ?? sql`now()`))
    .orderBy(
      desc(dollarTipSettings.effectiveFrom),
      desc(dollarTipSettings.createdAt),
    )
    .limit(1);
  return row ?? null;
}

/** Every stored set of settings, newest first, for staff. */
export function dollarTipHistory(
  db: Database | Tx,
  limit: number,
): Promise<DollarTipSettingsRow[]> {
  return db
    .select()
    .from(dollarTipSettings)
    .orderBy(
      desc(dollarTipSettings.effectiveFrom),
      desc(dollarTipSettings.createdAt),
    )
    .limit(limit);
}

/** A change waiting for a second person, so the screen says so. */
export async function waitingDollarTipsRequest(
  db: Database | Tx,
): Promise<string | null> {
  const [row] = await db
    .select({ id: approvalRequests.id })
    .from(approvalRequests)
    .where(
      and(
        eq(approvalRequests.action, DOLLAR_TIPS_CHANGE_ACTION),
        eq(approvalRequests.status, 'pending'),
      ),
    )
    .orderBy(desc(approvalRequests.createdAt))
    .limit(1);
  return row?.id ?? null;
}

const whole = (value: unknown, max: number): value is number =>
  typeof value === 'number' &&
  Number.isInteger(value) &&
  value >= 0 &&
  value <= max;
const cents = (value: unknown): bigint | null =>
  typeof value === 'string' && /^(0|[1-9][0-9]{0,7})$/.test(value)
    ? BigInt(value)
    : null;

/** The request's payload, checked as the table would. */
export function checkedDollarTipsPayload(payload: {
  cardRateBps: unknown;
  cardFixedMinor: unknown;
  minMinor: unknown;
  cushionBps: unknown;
}): DollarTipSettings {
  const { cardRateBps, cushionBps } = payload;
  const cardFixedMinor = cents(payload.cardFixedMinor);
  const minMinor = cents(payload.minMinor);
  if (
    !whole(cardRateBps, 3000) ||
    !whole(cushionBps, 500) ||
    cardFixedMinor === null ||
    minMinor === null ||
    minMinor === 0n
  )
    throw new OperationError('INVALID_INPUT');
  return { cardRateBps, cardFixedMinor, minMinor, cushionBps };
}

const words = (s: DollarTipSettings) =>
  `card cost ${capWords(s.cardRateBps)} + ${dollarsText(s.cardFixedMinor)}, smallest tip ${dollarsText(s.minMinor)}, ${capWords(s.cushionBps)} off the rate`;

/** The approval's summary: from what to what. */
export async function describeDollarTipsChange(
  tx: Tx,
  payload: Parameters<typeof checkedDollarTipsPayload>[0],
): Promise<string> {
  const to = checkedDollarTipsPayload(payload);
  const from = await dollarTipSettingsInForce(tx, new Date());
  return `Set tips in dollars from ${from ? words(from) : 'not set'} to ${words(to)}, for new tips only`;
}

const auditOf = (s: DollarTipSettings) => ({
  cardRateBps: String(s.cardRateBps),
  cardFixedMinor: s.cardFixedMinor.toString(),
  minMinor: s.minMinor.toString(),
  cushionBps: String(s.cushionBps),
});

/**
 * Stores new settings, in force from the database clock (as `setAppFeeCap`), inside the serious
 * action. The same settings again are kept too: a rate read before the settings in force is never
 * compared with a new one, so storing them again is how staff accept a rate that really jumped.
 */
export async function setDollarTips(
  tx: Tx,
  input: Parameters<typeof checkedDollarTipsPayload>[0] & {
    actorId: string;
    approvedBy: string | null;
    reason: string;
  },
): Promise<{ effectiveFrom: Date }> {
  const to = checkedDollarTipsPayload(input);
  const found = await tx.execute<{ now: Date | string }>(
    sql`SELECT now() AS now`,
  );
  const previous = await dollarTipSettingsInForce(
    tx,
    new Date(found.rows[0]!.now),
  );
  const id = newId();
  const [stored] = await tx
    .insert(dollarTipSettings)
    .values({
      id,
      ...to,
      effectiveFrom: sql`date_trunc('milliseconds', clock_timestamp())`,
      setBy: input.actorId,
      approvedBy: input.approvedBy,
      reason: input.reason,
    })
    .returning({ effectiveFrom: dollarTipSettings.effectiveFrom });
  const effectiveFrom = stored!.effectiveFrom;
  await recordAudit(tx, {
    staffUserId: input.actorId,
    action: 'dollar_tips.changed',
    permission: 'fees.manage',
    subjectType: 'dollar_tip_settings',
    subjectId: id,
    reason: withAuditChange(input.reason, {
      from: previous ? auditOf(previous) : null,
      to: auditOf(to),
      approvedBy: input.approvedBy,
    }),
    now: effectiveFrom,
  });
  return { effectiveFrom };
}
