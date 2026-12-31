import { and, eq, inArray, sql } from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import {
  dollarExchangeRequests,
  dollarExchangeRequestTips,
  tips,
} from '../schema.js';
import {
  nextDollarExchange,
  recordDollarExchange,
  type DollarExchangeBatch,
} from './dollar-books.js';
import { recordDollarRate } from './dollar-rate.js';
import {
  dollarsOwedToRefunds,
  exchangeableDollarTips,
} from './dollar-state.js';
import { dollarTipSettingsInForce } from './dollar-tip-settings.js';
import { guarded, OperationError } from './errors.js';
import { newId } from './ids.js';
import { openIssue } from './issues.js';

/*
 * Tips from abroad (ADR-0018), the exchange: TipMe turns the dollars its paid tips hold into naira at the
 * partner, always whole tips and their exact dollars. What it asks for is written down first, and one
 * exchange is open at a time. An answer that never came is looked up at the partner and never asked for
 * again: only when the partner's whole list has none, an hour on, are its tips free for another.
 */

type Environment = 'sandbox' | 'live';
interface Asked {
  quoteReference: string;
  dollarsMinor: bigint;
}
interface Answer {
  exchangeReference: string;
  status: 'pending' | 'completed' | 'failed';
  nairaMinor: bigint;
  exchangedAt: Date;
}

/** The part of the payment adapter this needs. */
export interface DollarExchangeProvider {
  environment: Environment;
  platformBalances(): Promise<{ currency: string; availableMinor: bigint }[]>;
  quoteExchange(input: { dollarsMinor: bigint }): Promise<{
    quoteReference: string;
    dollarsMinor: bigint;
    nairaMinor: bigint;
  }>;
  /** Throws an `ExchangeRefusedError` only when nothing was exchanged. */
  makeExchange(input: Asked & { idempotencyKey: string }): Promise<Answer>;
  /** Null only when the partner's whole list was read and has none. */
  findExchange(
    input: Asked & { askedAt: Date; exchangeReference: string | null },
  ): Promise<Answer | null>;
}

export type DollarExchangeOutcome =
  /** No tip holds dollars that can be exchanged. */
  | 'none'
  /** The partner has not made enough of them available yet. */
  | 'waiting_dollars'
  /** The rate is over 10% off the last good one: nothing asked, staff told. */
  | 'rate_jumped'
  | 'exchanged'
  | 'pending'
  /** Asked, and the outcome isn't known yet. */
  | 'unknown'
  /** Nothing was exchanged; its tips go in the next one. */
  | 'refused';

type RequestRow = typeof dollarExchangeRequests.$inferSelect;
interface Run {
  provider: DollarExchangeProvider;
  providerName: string;
  now: Date;
}

/** Long past any quote's life, so an exchange the partner doesn't list by now was never made. */
const NEVER_MADE_MS = 3_600_000;
const STUCK_MS = 24 * 3_600_000;

const openRequest = (i: Run) =>
  and(
    eq(dollarExchangeRequests.provider, i.providerName),
    eq(dollarExchangeRequests.environment, i.provider.environment),
    eq(dollarExchangeRequests.status, 'asked'),
  );

const refused = (error: unknown) =>
  error instanceof Error && error.name === 'ExchangeRefusedError';

/** Only an open request is closed, so a slower second look changes nothing. */
async function close(
  db: Database,
  request: RequestRow,
  i: { status: 'done' | 'refused'; reference: string | null; now: Date },
): Promise<void> {
  await db
    .update(dollarExchangeRequests)
    .set({
      status: i.status,
      exchangeReference: i.reference,
      finishedAt: i.now,
    })
    .where(
      and(
        eq(dollarExchangeRequests.id, request.id),
        eq(dollarExchangeRequests.status, 'asked'),
      ),
    );
}

/** What the partner says of a request, acted on. */
async function settle(
  db: Database,
  i: Run,
  request: RequestRow,
  answer: Answer,
): Promise<DollarExchangeOutcome> {
  const reference = answer.exchangeReference;
  if (answer.status === 'failed') {
    await close(db, request, { status: 'refused', reference, now: i.now });
    return 'refused';
  }
  if (answer.status === 'pending') {
    if (request.exchangeReference !== reference)
      await db
        .update(dollarExchangeRequests)
        .set({ exchangeReference: reference })
        .where(
          and(
            eq(dollarExchangeRequests.id, request.id),
            eq(dollarExchangeRequests.status, 'asked'),
          ),
        );
    await tellIfStuck(db, i, request);
    return 'pending';
  }
  const held = await db
    .select({
      tipId: dollarExchangeRequestTips.tipId,
      dollarsMinor: dollarExchangeRequestTips.dollarsMinor,
    })
    .from(dollarExchangeRequestTips)
    .where(eq(dollarExchangeRequestTips.requestId, request.id));
  try {
    await recordDollarExchange(db, {
      provider: i.providerName,
      environment: i.provider.environment,
      reference,
      tips: held,
      dollarsMinor: request.dollarsMinor,
      nairaMinor: answer.nairaMinor,
      // The partner's clock may be a little ahead.
      exchangedAt: answer.exchangedAt > i.now ? i.now : answer.exchangedAt,
      now: i.now,
    });
  } catch (error) {
    if (!(error instanceof OperationError)) throw error;
    // Made, but not for what these tips hold now: a person looks, and nothing else is exchanged.
    await openIssue(db, {
      dedupeKey: `dollar_exchange.${request.id}.booking`,
      kind: 'collect_recon_mismatch',
      subject: {},
      note: `Our payment partner (Bachs) made the dollar exchange ${reference}, but it can't be booked for its tips: ${error.message}. The dollars are naira now, no share was sent on, and no other exchange is made until this one is settled.`,
      now: i.now,
    });
    return 'unknown';
  }
  await close(db, request, { status: 'done', reference, now: i.now });
  return 'exchanged';
}

/** After a day without an outcome staff hear of it, once. */
async function tellIfStuck(
  db: Database,
  i: Run,
  request: RequestRow,
): Promise<void> {
  if (i.now.getTime() - request.askedAt.getTime() <= STUCK_MS) return;
  await openIssue(db, {
    dedupeKey: `dollar_exchange.${request.id}`,
    kind: 'collect_recon_mismatch',
    subject: {},
    note: `A dollar exchange asked of our payment partner (Bachs) over a day ago has no outcome yet (quote ${request.quoteReference}). It is never asked for twice, so no other exchange is made and its tips' shares wait. Look for it in the partner's list of conversions.`,
    now: i.now,
  });
}

/** An open request is looked up, never asked again. */
async function lookUp(
  db: Database,
  i: Run,
  request: RequestRow,
): Promise<DollarExchangeOutcome> {
  let answer: Answer | null;
  try {
    answer = await i.provider.findExchange({
      quoteReference: request.quoteReference,
      dollarsMinor: request.dollarsMinor,
      askedAt: request.askedAt,
      exchangeReference: request.exchangeReference,
    });
  } catch {
    await tellIfStuck(db, i, request);
    return 'unknown';
  }
  if (answer) return settle(db, i, request, answer);
  if (i.now.getTime() - request.askedAt.getTime() <= NEVER_MADE_MS)
    return 'unknown';
  await close(db, request, { status: 'refused', reference: null, now: i.now });
  return 'refused';
}

/** The oldest whole tips that fit in the dollars there are. */
function thatFit(
  batch: DollarExchangeBatch,
  available: bigint,
): { tips: DollarExchangeBatch['tips']; dollarsMinor: bigint } {
  const fit: DollarExchangeBatch['tips'] = [];
  let dollarsMinor = 0n;
  for (const tip of batch.tips) {
    if (dollarsMinor + tip.dollarsMinor > available) break;
    fit.push(tip);
    dollarsMinor += tip.dollarsMinor;
  }
  return { tips: fit, dollarsMinor };
}

/**
 * Writes the request down, under the lock every exchange is recorded under and the tips' own. Null when
 * anything moved since the tips were read: another request, or a refund or dispute on one of them.
 */
async function writeRequest(
  tx: Tx,
  i: Run,
  asked: Asked & { tips: DollarExchangeBatch['tips'] },
): Promise<RequestRow | null> {
  await tx.execute(
    sql`SELECT pg_advisory_xact_lock(hashtextextended(${`dollar_exchange:${i.providerName}`}, 0))`,
  );
  const [open] = await tx
    .select({ id: dollarExchangeRequests.id })
    .from(dollarExchangeRequests)
    .where(openRequest(i));
  if (open) return null;
  const ids = asked.tips.map((tip) => tip.tipId);
  await tx
    .select({ id: tips.id })
    .from(tips)
    .where(inArray(tips.id, ids))
    .orderBy(tips.id)
    .for('update');
  const now = new Map(
    (
      await exchangeableDollarTips(tx, {
        provider: i.providerName,
        environment: i.provider.environment,
        limit: ids.length,
        tipIds: ids,
      })
    ).map((tip) => [tip.tipId, tip.dollarsMinor]),
  );
  if (asked.tips.some((tip) => now.get(tip.tipId) !== tip.dollarsMinor))
    return null;
  const [request] = await tx
    .insert(dollarExchangeRequests)
    .values({
      id: newId(),
      provider: i.providerName,
      environment: i.provider.environment,
      quoteReference: asked.quoteReference,
      dollarsMinor: asked.dollarsMinor,
      status: 'asked',
      askedAt: i.now,
    })
    .returning();
  if (!request) throw new Error('an exchange request was not kept');
  await tx.insert(dollarExchangeRequestTips).values(
    asked.tips.map((tip) => ({
      requestId: request.id,
      tipId: tip.tipId,
      dollarsMinor: tip.dollarsMinor,
    })),
  );
  return request;
}

/** One step: settles the open exchange if there is one, or else makes the next. */
export function runDollarExchange(
  db: Database,
  i: Run,
): Promise<{ outcome: DollarExchangeOutcome; tips: number }> {
  return guarded(async () => {
    const { provider, providerName, now } = i;
    const [open] = await db
      .select()
      .from(dollarExchangeRequests)
      .where(openRequest(i));
    if (open) return { outcome: await lookUp(db, i, open), tips: 0 };

    const batch = await nextDollarExchange(db, {
      provider: providerName,
      environment: provider.environment,
    });
    if (!batch) return { outcome: 'none', tips: 0 };
    const dollars = (await provider.platformBalances()).find(
      (balance) => balance.currency === 'USD',
    );
    const { tips: fit, dollarsMinor } = thatFit(
      batch,
      (dollars?.availableMinor ?? 0n) - (await dollarsOwedToRefunds(db)),
    );
    if (fit.length === 0) return { outcome: 'waiting_dollars', tips: 0 };

    const settings = await dollarTipSettingsInForce(db);
    if (!settings) throw new OperationError('INVALID_INPUT', 'no_settings');
    const quote = await provider.quoteExchange({ dollarsMinor });
    const rate = await recordDollarRate(db, {
      provider: providerName,
      environment: provider.environment,
      rateMinor: (quote.nairaMinor * 100n) / dollarsMinor,
      readAt: now,
      settings,
    });
    if (!rate) return { outcome: 'rate_jumped', tips: 0 };

    const asked = { quoteReference: quote.quoteReference, dollarsMinor };
    const request = await db.transaction((tx) =>
      writeRequest(tx, i, { ...asked, tips: fit }),
    );
    if (!request) return { outcome: 'unknown', tips: 0 };
    let answer: Answer;
    try {
      answer = await provider.makeExchange({
        ...asked,
        idempotencyKey: `tipme-exchange-${request.id}`,
      });
    } catch (error) {
      if (!refused(error)) return { outcome: 'unknown', tips: fit.length };
      await close(db, request, { status: 'refused', reference: null, now });
      return { outcome: 'refused', tips: fit.length };
    }
    return { outcome: await settle(db, i, request, answer), tips: fit.length };
  });
}
