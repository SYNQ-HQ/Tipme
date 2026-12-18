import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  RATE_LIMIT_ROUTE,
  RateLimitGuard,
} from '../dist/checkout/rate-limit.guard.js';
import { CollectBankController } from '../dist/profiles/collect-bank.controller.js';
import { PayoutDestinationController } from '../dist/profiles/payout-destination.controller.js';
import { loadApiConfig } from '../dist/config.js';

// Brief F (18 Dec 2026): the bank list is served from a cache, so it gets its own per-person
// allowance and no longer uses up the reads that can reach the payment partner (bank_read).

/** The guard on a fake Redis shared across routes, counting per key, or broken. */
function guardOn({ broken = false } = {}) {
  const counts = new Map();
  const redis = {
    multi() {
      let key;
      const chain = {
        incr: (k) => ((key = k), chain),
        expire: () => chain,
        exec: async () => {
          if (broken) throw new Error('redis down');
          counts.set(key, (counts.get(key) ?? 0) + 1);
          return [
            [null, counts.get(key)],
            [null, 1],
          ];
        },
      };
      return chain;
    },
  };
  let route;
  const guard = new RateLimitGuard(
    { get: () => route },
    redis,
    {
      QUEUE_PREFIX: 'bank-list-test',
      RATE_LIMIT_BANK_READ_PER_MIN: 30,
      RATE_LIMIT_BANK_LIST_PER_MIN: 60,
    },
    { warn() {}, info() {}, error() {} },
  );
  const call = (as, userId = 'tobi', ip = '10.0.0.1') => {
    route = as;
    return guard.canActivate({
      getHandler: () => undefined,
      switchToHttp: () => ({
        getRequest: () => ({ ip, auth: { userId } }),
      }),
    });
  };
  return { call, counts };
}

test('the bank list config defaults to 60 a minute, and bank reads stay at 30', () => {
  const config = loadApiConfig({
    DATABASE_URL: 'postgres://u:p@127.0.0.1:5432/db',
    REDIS_URL: 'redis://127.0.0.1:6379',
    MOCK_PROVIDER_WEBHOOK_SECRET: 'x'.repeat(32),
    STATUS_TOKEN_SECRET: 's'.repeat(32),
    AUTH_CODE_SECRET: 'a'.repeat(32),
    WEB_REVALIDATE_SECRET: 'r'.repeat(32),
    OPS_TOTP_KEY: Buffer.alloc(32, 1).toString('base64'),
    MAIL_SEAL_KEY: Buffer.alloc(32, 2).toString('base64'),
    NODE_ENV: 'test',
  });
  assert.equal(config.RATE_LIMIT_BANK_LIST_PER_MIN, 60);
  assert.equal(config.RATE_LIMIT_BANK_READ_PER_MIN, 30);
});

test('GET /v1/payout-banks uses bank_list; the other two bank reads stay on bank_read', () => {
  const routeOf = (proto, name) =>
    Reflect.getMetadata(RATE_LIMIT_ROUTE, proto[name]);
  assert.equal(
    routeOf(PayoutDestinationController.prototype, 'banks'),
    'bank_list',
  );
  const reads = [
    ...Object.getOwnPropertyNames(PayoutDestinationController.prototype).map(
      (name) => routeOf(PayoutDestinationController.prototype, name),
    ),
    ...Object.getOwnPropertyNames(CollectBankController.prototype).map((name) =>
      routeOf(CollectBankController.prototype, name),
    ),
  ];
  assert.equal(reads.filter((route) => route === 'bank_read').length, 2);
  assert.equal(reads.filter((route) => route === 'bank_list').length, 1);
});

test('the bank list refuses the 61st request in a minute, per person', async () => {
  const { call } = guardOn();
  for (let i = 0; i < 60; i += 1)
    assert.equal(await call('bank_list', 'tobi', `10.0.0.${i % 7}`), true);
  await assert.rejects(call('bank_list'), (error) => {
    assert.equal(error.getStatus(), 429);
    assert.ok(error.retryAfterSeconds >= 1 && error.retryAfterSeconds <= 60);
    return true;
  });
  assert.equal(await call('bank_list', 'someone-else'), true);
});

test('the bank list does not use up bank reads, and bank reads do not use up the list', async () => {
  const { call, counts } = guardOn();
  for (let i = 0; i < 60; i += 1) await call('bank_list');
  // The list is spent; all 30 bank reads are still there.
  for (let i = 0; i < 30; i += 1) assert.equal(await call('bank_read'), true);
  await assert.rejects(call('bank_read'), { status: 429 });

  const fresh = guardOn();
  for (let i = 0; i < 30; i += 1) await fresh.call('bank_read');
  await assert.rejects(fresh.call('bank_read'), { status: 429 });
  for (let i = 0; i < 60; i += 1)
    assert.equal(await fresh.call('bank_list'), true);
  assert.ok(
    [...counts.keys()].some((key) => key.includes(':bank_list:user:tobi:')),
  );
});

test('if Redis errors, the bank list stays open', async () => {
  const { call } = guardOn({ broken: true });
  assert.equal(await call('bank_list'), true);
});
