import {
  runDollarExchange,
  type Database,
  type DollarExchangeOutcome,
  type DollarExchangeProvider,
} from '@tipme/database';
import { ensureSchedule } from '../ensure-schedule.js';
import { runUnlessRunning, type LockClient } from '../run-lock.js';

/*
 * Tips from abroad (ADR-0018): once an hour the dollars paid tips hold are exchanged for naira at the
 * partner (`runDollarExchange`). It does not look at the `dollar_tips` switch: a tip already paid is
 * always seen through. A failure is a logged outcome, never a throw, so the queue doesn't retry it into
 * more partner calls.
 */

export const DOLLAR_EXCHANGE_JOB = 'dollars.exchange';
const HOURLY_MS = 3_600_000;
/** Over any run, and under the hour, so a run lost with its worker costs at most one turn. */
export const DOLLAR_EXCHANGE_LOCK_TTL_MS = 30 * 60_000;
/** Each is up to 200 tips. */
const MOST_PER_RUN = 5;

/** Every hour, with SCHEDULED_RUN_RETENTION (the 21 Nov 2026 rule). */
export function ensureDollarExchangeSchedule(
  deps: Pick<Parameters<typeof ensureSchedule>[0], 'queue' | 'logger'>,
): ReturnType<typeof ensureSchedule> {
  return ensureSchedule({ ...deps, id: DOLLAR_EXCHANGE_JOB, every: HOURLY_MS });
}

/** The adapter calls an exchange needs, or null when this provider lacks any of them. */
export function dollarExchangeProvider(provider: {
  environment: DollarExchangeProvider['environment'];
  platformBalances?: DollarExchangeProvider['platformBalances'];
  quoteExchange?: DollarExchangeProvider['quoteExchange'];
  makeExchange?: DollarExchangeProvider['makeExchange'];
  findExchange?: DollarExchangeProvider['findExchange'];
}): DollarExchangeProvider | null {
  const { platformBalances, quoteExchange, makeExchange, findExchange } =
    provider;
  if (!platformBalances || !quoteExchange || !makeExchange || !findExchange)
    return null;
  return {
    environment: provider.environment,
    platformBalances: () => platformBalances.call(provider),
    quoteExchange: (input) => quoteExchange.call(provider, input),
    makeExchange: (input) => makeExchange.call(provider, input),
    findExchange: (input) => findExchange.call(provider, input),
  };
}

export function runDollarExchanges(
  lock: LockClient,
  lockKey: string,
  deps: {
    db: Database;
    provider: DollarExchangeProvider;
    /** As payment rows record it. */
    providerName: string;
    log: (entry: {
      event: string;
      outcome?: string;
      tips?: number;
      error?: string;
    }) => void;
    /** Replaced in tests. */
    exchange?: typeof runDollarExchange;
  },
): Promise<
  { ran: true; value: DollarExchangeOutcome | 'failed' } | { ran: false }
> {
  return runUnlessRunning(
    lock,
    { key: lockKey, ttlMs: DOLLAR_EXCHANGE_LOCK_TTL_MS },
    async () => {
      let last: DollarExchangeOutcome = 'none';
      try {
        for (let made = 0; made < MOST_PER_RUN; made += 1) {
          const { outcome, tips } = await (deps.exchange ?? runDollarExchange)(
            deps.db,
            {
              provider: deps.provider,
              providerName: deps.providerName,
              now: new Date(),
            },
          );
          last = outcome;
          if (outcome !== 'none')
            deps.log({ event: 'dollar_exchange.step', outcome, tips });
          if (outcome !== 'exchanged') break;
        }
        return last;
      } catch (error) {
        // The error's name only: a message could carry what was sent.
        deps.log({
          event: 'dollar_exchange.failed',
          error: error instanceof Error ? error.name : 'unknown',
        });
        return 'failed';
      }
    },
  );
}
