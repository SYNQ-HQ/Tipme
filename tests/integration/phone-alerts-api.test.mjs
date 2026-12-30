import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { seedDemoProfiles } from '../../packages/database/dist/index.js';
import { openTestDatabase } from '../../packages/database/dist/test-support.js';
import {
  WEB,
  browserHeaders,
  signIn,
  startStack,
  setSwitch,
} from './helpers.mjs';

// Notifications on the phone, through the API (ADR-0020). Nothing is sent: that is the worker's.
const TOKEN = 'phone-token-of-tobi';
let database;
let stack;
let tobi;
let ada;
before(async () => {
  database = await openTestDatabase();
  await database.reset();
  await seedDemoProfiles(database.db);
  stack = await startStack({
    databaseUrl: database.url,
    apiEnv: { WEB_ORIGIN: WEB, RATE_LIMIT_AUTH_PER_HOUR: '1000' },
  });
  tobi = (await signIn(stack.api, '+2348000000002')).cookie;
  ada = (await signIn(stack.api, '+2348000000001')).cookie;
});
after(async () => {
  await stack.stop();
  await database.close();
});

const ask = async (method, cookie, body, headers = browserHeaders(cookie)) => {
  const response = await fetch(`${stack.api}/v1/me/phone-alerts`, {
    method,
    headers,
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
};
const phone = { platform: 'ios', token: TOKEN };

test('switched off, the app is told not to offer it, and a phone can’t be added', async () => {
  assert.deepEqual((await ask('GET', tobi)).body, {
    data: { available: false, phone: null },
  });
  assert.equal((await ask('PUT', tobi, phone)).status, 404);
  await setSwitch(database.pool, 'phone_alerts', true);
  assert.equal((await ask('GET', tobi)).body.data.available, true);
});

test('it needs a session, the CSRF header and a known shape', async () => {
  assert.equal((await ask('GET')).status, 401);
  assert.equal((await ask('PUT', undefined, phone)).status, 401);
  assert.equal(
    (
      await ask('PUT', tobi, phone, {
        origin: WEB,
        'content-type': 'application/json',
        cookie: tobi,
      })
    ).status,
    403,
  );
  for (const wrong of [
    { ...phone, platform: 'web' },
    { ...phone, token: 'short' },
    { ...phone, token: 'has spaces in it, so no' },
    { ...phone, userId: 'someone-else' },
    { ...phone, tips: 'yes' },
  ])
    assert.equal((await ask('PUT', tobi, wrong)).status, 400);
});

test('a phone’s choices are its own, and turning it off forgets it, even with the switch off', async () => {
  const saved = await ask('PUT', tobi, { ...phone, tips: false });
  assert.equal(saved.status, 200);
  assert.deepEqual(saved.body.data, {
    available: true,
    phone: { tips: false, withdrawals: true, account: true, details: false },
  });
  assert.deepEqual((await ask('GET', tobi)).body, saved.body);
  assert.equal((await ask('GET', ada)).body.data.phone, null);
  await ask('DELETE', ada);
  assert.deepEqual((await ask('GET', tobi)).body, saved.body);
  await setSwitch(database.pool, 'phone_alerts', false);
  assert.equal((await ask('DELETE', tobi)).status, 204);
  await setSwitch(database.pool, 'phone_alerts', true);
  assert.equal((await ask('GET', tobi)).body.data.phone, null);
});

test('one person can only change it thirty times a minute', async () => {
  const statuses = [];
  for (let i = 0; i < 31; i += 1)
    statuses.push(
      (await ask('PUT', ada, { ...phone, token: 'phone-token-of-ada' })).status,
    );
  assert.deepEqual(statuses, [...Array(30).fill(200), 429]);
});

test('no phone’s address is logged', () => {
  const logs = JSON.stringify(stack.logs);
  for (const secret of [TOKEN, 'phone-token-of-ada'])
    assert.ok(!logs.includes(secret), secret);
});
