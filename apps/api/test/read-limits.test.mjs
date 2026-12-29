import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  RATE_LIMIT_ROUTE,
  RateLimitGuard,
} from '../dist/checkout/rate-limit.guard.js';
import { GivingDashboardController } from '../dist/giving/giving-dashboard.controller.js';
import { GivingReportsController } from '../dist/giving/giving-reports.controller.js';
import { ShareAgreementsController } from '../dist/business/share-agreements.controller.js';

// Reports, files and redrawn photos each have their own allowance (28 Dec 2026).

function guardOn() {
  const counts = new Map();
  let route;
  const redis = {
    multi() {
      let key;
      const chain = {
        incr: (k) => ((key = k), chain),
        expire: () => chain,
        exec: async () => {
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
  const guard = new RateLimitGuard(
    { get: () => route },
    redis,
    { QUEUE_PREFIX: 'read-limits-test' },
    { warn() {}, info() {}, error() {} },
  );
  const call = (as, userId = 'tobi', ip = '10.0.0.1') => {
    route = as;
    return guard.canActivate({
      getHandler: () => undefined,
      switchToHttp: () => ({ getRequest: () => ({ ip, auth: { userId } }) }),
    });
  };
  return { guard, call };
}

const routesOf = (controller) =>
  Object.getOwnPropertyNames(controller.prototype).map((name) =>
    Reflect.getMetadata(RATE_LIMIT_ROUTE, controller.prototype[name]),
  );

test('Giving reports, the gifts file and reporting a business are each limited', () => {
  assert.ok(routesOf(GivingReportsController).includes('giving_reports'));
  assert.ok(routesOf(GivingDashboardController).includes('giving_reports'));
  assert.ok(routesOf(ShareAgreementsController).includes('business_report'));
});

for (const [route, limit] of [
  ['giving_reports', 60],
  ['business_report', 10],
])
  test(`${route}: ${limit} an hour for each person, wherever they are`, async () => {
    const { call } = guardOn();
    for (let i = 0; i < limit; i += 1)
      assert.equal(await call(route, 'tobi', `10.0.0.${i % 7}`), true);
    await assert.rejects(call(route), (error) => {
      assert.equal(error.getStatus(), 429);
      return true;
    });
    assert.equal(await call(route, 'someone-else'), true);
  });

test('photos redrawn as PNG: 600 a minute for each address', async () => {
  const { guard } = guardOn();
  for (let i = 0; i < 600; i += 1) await guard.consumePhotoPng('10.0.0.1');
  await assert.rejects(guard.consumePhotoPng('10.0.0.1'), (error) => {
    assert.equal(error.getStatus(), 429);
    return true;
  });
  await guard.consumePhotoPng('10.0.0.2');
});
