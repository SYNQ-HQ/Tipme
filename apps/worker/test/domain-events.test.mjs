import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ISSUE_EVENT_NAMES } from '@tipme/database';
import { DOMAIN_EVENT_NAMES } from '../dist/handlers/domain-events.js';

test('fix: every event that opens an issue reaches the worker', () => {
  for (const name of ISSUE_EVENT_NAMES)
    assert.ok(DOMAIN_EVENT_NAMES.has(name), `${name} is routed`);
});

test('a rejected payout bank reaches the worker, so its email is queued (partner event gaps)', () => {
  assert.ok(DOMAIN_EVENT_NAMES.has('payout_destination.rejected'));
});

test('an organisation payout’s payout.paid records no analytics event for a person (Giving slice 3b)', async () => {
  const { handleDomainEvent } =
    await import('../dist/handlers/domain-events.js');
  const inserts = [];
  // A stand-in database: every query answers no rows, and inserts are counted.
  const fake = new Proxy(
    {},
    {
      get: (_target, key) => {
        if (key === 'then') return (resolve) => resolve([]);
        if (key === 'insert') return () => (inserts.push(key), fake);
        return () => fake;
      },
    },
  );
  const logger = { info() {}, warn() {}, error() {} };
  const outcome = await handleDomainEvent(
    'payout.paid',
    {
      payoutId: '00000000-0000-7000-8000-0000000000a1',
      organisationId: '00000000-0000-7000-8000-0000000000b1',
    },
    {
      db: fake,
      logger,
      analyticsEnabled: true,
      sealing: {},
      pretendPayment: true,
    },
  );
  assert.equal(outcome, 'logged');
  assert.deepEqual(inserts, []);
});
