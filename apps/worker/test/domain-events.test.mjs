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

/* Referrals, instant stages (owner, 18 Dec 2026) */

const TIP = '00000000-0000-7000-8000-0000000000c1';
const quietFake = () => {
  const fake = new Proxy(
    {},
    {
      get: (_target, key) => {
        if (key === 'then') return (resolve) => resolve([]);
        return () => fake;
      },
    },
  );
  return fake;
};
const recordingLogger = () => {
  const lines = [];
  return {
    lines,
    info: (entry) => lines.push(entry),
    warn: (entry) => lines.push(entry),
    error: (entry) => lines.push(entry),
  };
};

test('a referral check reaches the worker', () => {
  assert.ok(DOMAIN_EVENT_NAMES.has('referral.check'));
});

test('a referral check moves that one referral, telling only while the switch is on', async () => {
  const { handleDomainEvent } =
    await import('../dist/handlers/domain-events.js');
  for (const on of [true, false]) {
    const calls = [];
    const outcome = await handleDomainEvent(
      'referral.check',
      { businessId: TIP, _trace: {} },
      {
        db: quietFake(),
        logger: recordingLogger(),
        sealing: {},
        pretendPayment: true,
        referrals: {
          on: async () => on,
          advance: async (_db, scope, input) => {
            calls.push({ scope, notices: input.notices });
            return {};
          },
        },
      },
    );
    assert.equal(outcome, 'logged');
    assert.deepEqual(calls, [{ scope: { businessId: TIP }, notices: on }]);
  }
});

test('a referral check with no usable id moves nothing', async () => {
  const { handleDomainEvent } =
    await import('../dist/handlers/domain-events.js');
  const calls = [];
  for (const data of [{}, { tipId: 'nope' }, null, { profileId: 7 }])
    await handleDomainEvent('referral.check', data, {
      db: quietFake(),
      logger: recordingLogger(),
      sealing: {},
      pretendPayment: true,
      referrals: {
        on: async () => true,
        advance: async () => calls.push(1),
      },
    });
  assert.equal(calls.length, 0);
});

test('a failed referral move never fails the event, and logs no ids', async () => {
  const { handleDomainEvent } =
    await import('../dist/handlers/domain-events.js');
  const logger = recordingLogger();
  const outcome = await handleDomainEvent(
    'referral.check',
    { tipId: TIP },
    {
      db: quietFake(),
      logger,
      sealing: {},
      pretendPayment: true,
      referrals: {
        on: async () => true,
        advance: async () => {
          throw new Error(`boom for ${TIP}`);
        },
      },
    },
  );
  assert.equal(outcome, 'logged');
  const failed = logger.lines.find(
    (l) => l.event === 'referral.instant_failed',
  );
  assert.ok(failed, 'the failure is logged');
  assert.doesNotMatch(JSON.stringify(failed), new RegExp(TIP));
});

test('a tip completing moves the referrals it belongs to straight away', async () => {
  const { handleDomainEvent } =
    await import('../dist/handlers/domain-events.js');
  const calls = [];
  // The stand-in database finds no tip, so the rest of the handler has nothing to do; it may
  // still throw on the stand-in afterwards, which is not what this test is about.
  await handleDomainEvent(
    'tip.succeeded',
    { tipId: TIP, profileId: '00000000-0000-7000-8000-0000000000d1' },
    {
      db: quietFake(),
      logger: recordingLogger(),
      sealing: {},
      pretendPayment: true,
      analyticsEnabled: false,
      referrals: {
        on: async () => true,
        advance: async (_db, scope, input) => {
          calls.push({ scope, notices: input.notices });
          return {};
        },
      },
    },
  ).catch(() => undefined);
  assert.deepEqual(calls, [{ scope: { tipId: TIP }, notices: true }]);
});
