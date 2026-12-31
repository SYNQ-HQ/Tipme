import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SCHEDULED_RUN_RETENTION } from '../dist/ensure-schedule.js';
import {
  dollarExchangeProvider,
  ensureDollarExchangeSchedule,
  runDollarExchanges,
} from '../dist/handlers/dollar-exchange.js';

// Tips from abroad (ADR-0018): the hourly exchange, with the lock and the database operation replaced, so
// nothing here reads a partner, a database or Redis.

const freeLock = {
  set: async () => 'OK',
  eval: async () => 1,
};
const run = (outcomes, over = {}) => {
  const calls = [];
  const logs = [];
  return runDollarExchanges(freeLock, 'k', {
    db: {},
    provider: { environment: 'sandbox' },
    providerName: 'bachs',
    log: (entry) => logs.push(entry),
    exchange: async (_db, input) => {
      calls.push(input);
      const outcome = outcomes[calls.length - 1];
      if (outcome instanceof Error) throw outcome;
      return { outcome, tips: 1 };
    },
    ...over,
  }).then((result) => ({ result, calls, logs }));
};

test('it is asked once an hour, and a run leaves nothing behind', async () => {
  const upserts = [];
  const schedule = ensureDollarExchangeSchedule({
    queue: {
      upsertJobScheduler: async (id, repeat, template) => {
        upserts.push({ id, repeat, template });
      },
    },
    logger: { warn: () => undefined },
  });
  await schedule.ready;
  await schedule.stop();
  assert.deepEqual(upserts, [
    {
      id: 'dollars.exchange',
      repeat: { every: 3_600_000 },
      template: { name: 'dollars.exchange', opts: SCHEDULED_RUN_RETENTION },
    },
  ]);
});

test('after an exchange is booked the next is made, and it stops at anything else', async () => {
  const { result, calls, logs } = await run([
    'exchanged',
    'exchanged',
    'waiting_dollars',
    'exchanged',
  ]);
  assert.deepEqual(result, { ran: true, value: 'waiting_dollars' });
  assert.equal(calls.length, 3);
  assert.equal(calls[0].providerName, 'bachs');
  assert.deepEqual(
    logs.map((entry) => entry.outcome),
    ['exchanged', 'exchanged', 'waiting_dollars'],
  );
  // A refusal is not asked again until the next hour, and a quiet hour says nothing.
  assert.equal((await run(['refused', 'exchanged'])).calls.length, 1);
  assert.deepEqual((await run(['none'])).logs, []);
});

test('a run has an end, however many tips there are', async () => {
  const { calls } = await run(Array.from({ length: 100 }, () => 'exchanged'));
  assert.equal(calls.length, 5);
});

test('a failure is logged by its name only and never thrown', async () => {
  const { result, logs } = await run([new TypeError('a secret in here')]);
  assert.deepEqual(result, { ran: true, value: 'failed' });
  assert.deepEqual(logs, [
    { event: 'dollar_exchange.failed', error: 'TypeError' },
  ]);
});

test('a run still going makes the next one skip', async () => {
  const calls = [];
  const result = await runDollarExchanges(
    { ...freeLock, set: async () => null },
    'k',
    { db: {}, log: () => undefined, exchange: async () => calls.push(1) },
  );
  assert.deepEqual(result, { ran: false });
  assert.deepEqual(calls, []);
});

test('only a partner that can quote, make and look up an exchange is used', () => {
  const full = {
    environment: 'sandbox',
    platformBalances: async () => [],
    quoteExchange: async () => null,
    makeExchange: async () => null,
    findExchange: async () => null,
  };
  assert.ok(dollarExchangeProvider(full));
  for (const call of [
    'platformBalances',
    'quoteExchange',
    'makeExchange',
    'findExchange',
  ])
    assert.equal(dollarExchangeProvider({ ...full, [call]: undefined }), null);
});
