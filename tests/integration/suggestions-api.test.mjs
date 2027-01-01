import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import {
  createPaymentIntent,
  createQuote,
  markAttemptInitiated,
  recordProviderEvent,
  seedDemoProfiles,
} from '../../packages/database/dist/index.js';
import { openTestDatabase } from '../../packages/database/dist/test-support.js';
import {
  WEB,
  browserHeaders,
  setSwitch,
  signIn,
  startStack,
} from './helpers.mjs';

// One quiet suggestion at a time, through the API (approved 31 Dec 2026, board batch 42).
const DAY = 86_400_000;
let database;
let stack;
let tobi;
before(async () => {
  database = await openTestDatabase();
  await database.reset();
  await seedDemoProfiles(database.db);
  // Paid before the worker starts: it cancels unpaid tips whose quote is days old.
  for (const day of [3, 2, 1]) await tip(day);
  stack = await startStack({
    databaseUrl: database.url,
    apiEnv: {
      WEB_ORIGIN: WEB,
      RATE_LIMIT_AUTH_PER_HOUR: '1000',
      PRO_BILLING_ENABLED: 'true',
    },
  });
  tobi = (await signIn(stack.api, '+2348000000002')).cookie;
});
after(async () => {
  await stack.stop();
  await database.close();
});

const read = async (path = '', cookie = tobi) => {
  const response = await fetch(`${stack.api}/v1/me/suggestions${path}`, {
    headers: cookie ? { cookie } : {},
  });
  return { status: response.status, body: await response.json() };
};
const post = (path, body, headers = browserHeaders(tobi)) =>
  fetch(`${stack.api}/v1/me/suggestions/${path}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  }).then((response) => response.status);
const marks = async () =>
  (await database.pool.query('SELECT mark FROM suggestion_marks')).rows.map(
    (row) => row.mark,
  );

async function tip(daysAgo) {
  const at = new Date(Date.now() - daysAgo * DAY);
  const quote = await createQuote(database.db, {
    handle: 'tobi',
    tipMinor: 500_000n,
    currency: 'NGN',
    now: at,
  });
  const intent = await createPaymentIntent(database.db, {
    quoteId: quote.quoteId,
    idempotencyKey: randomUUID(),
    now: at,
  });
  const providerReference = `mock_pay_${randomUUID()}`;
  await markAttemptInitiated(database.db, {
    attemptId: intent.attemptId,
    provider: 'mock',
    providerReference,
  });
  await recordProviderEvent(database.db, {
    provider: 'mock',
    providerEventId: `evt_${randomUUID()}`,
    eventType: 'payment.succeeded',
    attemptId: intent.attemptId,
    providerReference,
    amountMinor: 500_000n,
    currency: 'NGN',
    providerFeeMinor: quote.breakdown.providerFeeMinor,
    signatureVerified: true,
    payload: {},
    now: at,
  });
}

test('switched off: nothing is said, nothing is remembered, and the Pro page is as it was', async () => {
  assert.deepEqual((await read()).body.data, {
    home: null,
    priceMinor: null,
    team: false,
  });
  assert.equal(await post('not-now', { kind: 'first_code' }), 204);
  assert.equal(await post('style-tries', { style: 'stage' }), 204);
  assert.deepEqual(await marks(), []);
  const pro = await fetch(`${stack.api}/v1/me/pro`, {
    headers: { cookie: tobi },
  }).then((response) => response.json());
  assert.equal(pro.data.worth, null);
});

test('it needs a session, the CSRF header and a known shape', async () => {
  assert.equal((await read('', null)).status, 401);
  assert.equal((await read('?pro=maybe')).status, 400);
  assert.equal(
    await post(
      'not-now',
      { kind: 'team' },
      { origin: WEB, 'content-type': 'application/json', cookie: tobi },
    ),
    403,
  );
  assert.equal(await post('not-now', { kind: 'everything' }), 400);
  assert.equal(await post('style-tries', { style: 'nonsense' }), 400);
  // A free style is nothing to suggest.
  assert.equal(await post('style-tries', { style: 'classic' }), 400);
});

test('switched on: the free code, then "Not now" for a month; and whether Pro is worth it', async () => {
  await setSwitch(database.pool, 'dashboard_redesign', true);
  await setSwitch(database.pool, 'pro_suggestions', true);
  const { data } = (await read()).body;
  assert.deepEqual(data.home, {
    kind: 'first_code',
    daysTipped: 3,
    days: 30,
  });
  assert.match(data.priceMinor, /^\d+$/);
  assert.equal(data.team, true);
  const pro = await fetch(`${stack.api}/v1/me/pro`, {
    headers: { cookie: tobi },
  }).then((response) => response.json());
  assert.deepEqual(pro.data.worth, {
    tips30Minor: '1500000',
    lastMonth: null,
  });
  assert.equal(await post('not-now', { kind: 'first_code' }), 204);
  assert.equal((await read()).body.data.home, null);
  assert.equal((await read()).body.data.team, true);
});

test('a Pro card needs Pro to be on sale where it is asked', async () => {
  await database.pool.query('DELETE FROM suggestion_marks');
  await database.pool.query(
    `INSERT INTO campaigns (id, profile_id, name, slug)
     SELECT gen_random_uuid(), id, 'Till', 'till' FROM profiles WHERE handle_lower = 'tobi'`,
  );
  assert.equal(await post('style-tries', { style: 'stage' }), 204);
  await database.pool.query('UPDATE suggestion_marks SET times = 3');
  assert.deepEqual((await read()).body.data.home, {
    kind: 'style',
    style: 'stage',
    times: 3,
  });
  assert.equal((await read('?pro=no')).body.data.home, null);
  // No store sells it on this copy.
  assert.equal((await read('?pro=phone')).body.data.home, null);
  await setSwitch(database.pool, 'pro_billing', false);
  assert.equal((await read()).body.data.home, null);
});
