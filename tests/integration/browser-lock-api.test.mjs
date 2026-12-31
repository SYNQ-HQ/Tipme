import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { after, before, beforeEach, test } from 'node:test';
import { FEATURE_SWITCHES } from '../../packages/contracts/dist/index.js';
import {
  DEMO_PROFILES,
  invalidateFeatureSwitches,
  seedDemoProfiles,
} from '../../packages/database/dist/index.js';
import { openTestDatabase } from '../../packages/database/dist/test-support.js';
import {
  AUTH_CODE_SECRET,
  WEB,
  browserHeaders,
  phoneCodeFrom,
  setSwitch,
  signIn,
  startStack,
} from './helpers.mjs';

// The website's lock (owner, 31 Dec 2026; ADR-0026): /v1/me/browser-lock, and what a locked browser
// can still reach.

const TOBI = DEMO_PROFILES[1];
const EMAIL = 'tobi-lock@example.com';
const PIN = '4826';
const LOCK = '/v1/me/browser-lock';

let database;
let stack;
let tobi;

before(async () => {
  database = await openTestDatabase();
  await database.reset();
  await seedDemoProfiles(database.db);
  stack = await startStack({
    databaseUrl: database.url,
    apiEnv: {
      WEB_ORIGIN: WEB,
      RATE_LIMIT_AUTH_PER_HOUR: '1000',
      RATE_LIMIT_SIGN_IN_CODES_PER_HOUR: '1000',
      RATE_LIMIT_CODES_PER_NUMBER_PER_HOUR: '20',
    },
  });
});
after(async () => {
  await stack?.stop();
  await database?.close();
});
beforeEach(async () => {
  await setSwitch(database.pool, 'browser_lock', true);
  await setSwitch(database.pool, 'withdrawal_pin', true);
  invalidateFeatureSwitches();
  await database.pool.query('DELETE FROM withdrawal_pins');
  await database.pool.query('DELETE FROM email_codes');
  await database.pool.query('DELETE FROM email_code_purpose_lockouts');
  await database.pool.query(
    `UPDATE users SET email = $2, email_verified_at = now(), email_changed_at = NULL
      WHERE id = (SELECT user_id FROM profiles WHERE id = $1)`,
    [TOBI.id, EMAIL],
  );
  tobi = await signIn(stack.api, TOBI.phone);
});

const call = (method, path, body, headers = {}) =>
  fetch(`${stack.api}${path}`, {
    method,
    redirect: 'manual',
    headers:
      method === 'GET'
        ? { cookie: tobi.cookie }
        : { ...browserHeaders(tobi.cookie), ...headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
async function refused(response, status, code) {
  const { error } = await response.json();
  assert.equal(error.code, code);
  assert.equal(response.status, status, code);
  return error;
}
const state = async () => (await (await call('GET', LOCK)).json()).data;
/** Turned on, and then left for longer than 15 minutes. */
const lockIt = async () => {
  assert.equal((await call('PUT', LOCK, { on: true })).status, 200);
  await database.pool.query(
    `UPDATE sessions SET open_until = now() - interval '1 second' WHERE open_until IS NOT NULL`,
  );
};
/** Asks for a code through its route, then replaces the stored hash so the test knows it. */
async function emailCode(path, purpose, code = '123456') {
  assert.equal((await call('POST', path)).status, 202);
  await database.pool.query(
    `UPDATE email_codes SET code_hmac = $1
      WHERE id = (SELECT id FROM email_codes WHERE purpose = $2 ORDER BY created_at DESC LIMIT 1)`,
    [
      createHmac('sha256', AUTH_CODE_SECRET)
        .update(`email:${EMAIL}:${purpose}:${code}`)
        .digest('hex'),
      purpose,
    ],
  );
  return code;
}
const setPin = async () =>
  assert.equal(
    (
      await call('PUT', '/v1/me/withdrawal-pin', {
        emailCode: await emailCode(
          '/v1/me/withdrawal-pin/code',
          'withdrawal_pin',
        ),
        pin: PIN,
      })
    ).status,
    200,
  );

test('the switch off: none of it is there', async () => {
  await setSwitch(database.pool, 'browser_lock', false);
  await refused(await call('GET', LOCK), 404, 'NOT_FOUND');
  await refused(await call('PUT', LOCK, { on: true }), 404, 'NOT_FOUND');
  await refused(await call('POST', `${LOCK}/code`), 404, 'NOT_FOUND');
});

test('turned on, kept open by use, turned off', async () => {
  assert.deepEqual(await state(), {
    on: false,
    locked: false,
    who: '@tobi',
    pin: 'none',
  });
  assert.deepEqual((await (await call('POST', `${LOCK}/active`)).json()).data, {
    on: false,
  });
  assert.equal((await call('PUT', LOCK, { on: true })).status, 200);
  assert.equal((await state()).on, true);
  assert.deepEqual((await (await call('POST', `${LOCK}/active`)).json()).data, {
    on: true,
  });
  assert.equal((await call('PUT', LOCK, { on: false })).status, 200);
  assert.equal((await state()).on, false);
});

test('from another site, nothing changes', async () => {
  const evil = await fetch(`${stack.api}${LOCK}`, {
    method: 'PUT',
    headers: {
      cookie: tobi.cookie,
      origin: 'https://evil.example',
      'content-type': 'application/json',
    },
    body: '{"on":true}',
  });
  assert.equal(evil.status, 403);
});

test('a locked browser reaches nothing of the account', async () => {
  await lockIt();
  // Everything that can be on is on, so a switched-off part's 404 hides nothing.
  for (const key of FEATURE_SWITCHES)
    await setSwitch(database.pool, key, true);
  invalidateFeatureSwitches();
  const { paths } = JSON.parse(readFileSync('docs/api/openapi.json', 'utf8'));
  const open = new Set([
    `GET ${LOCK}`,
    `POST ${LOCK}/code`,
    `POST ${LOCK}/open`,
  ]);
  const id = '00000000-0000-7000-8000-0000000000ff';
  const wrong = [];
  let locked = 0;
  for (const [path, methods] of Object.entries(paths)) {
    for (const method of Object.keys(methods).map((m) => m.toUpperCase())) {
      const route = `${method} ${path}`;
      // Signing out works while locked; the last test does it.
      if (open.has(route) || route === 'POST /v1/auth/sign-out') continue;
      const url = path.replace(/\{[^}]+\}/g, id);
      const body = method === 'GET' ? undefined : {};
      const response = await call(method, url, body);
      await response.body?.cancel();
      if (response.status === 423) locked += 1;
      if (!response.ok) continue;
      // Answered: only where someone signed out is answered too (a public route).
      const nobody = await fetch(`${stack.api}${url}`, {
        method,
        redirect: 'manual',
        ...(body ? { headers: browserHeaders(), body: '{}' } : {}),
      });
      await nobody.body?.cancel();
      if (!nobody.ok) wrong.push(`${route} ${response.status}`);
    }
  }
  assert.deepEqual(wrong, []);
  assert.ok(locked > 270, `only ${locked} were refused as locked`);
  await refused(await call('GET', '/v1/me/sessions'), 423, 'BROWSER_LOCKED');
  await refused(
    await call('PUT', LOCK, { on: false }),
    423,
    'BROWSER_LOCKED',
  );
  await refused(await call('POST', `${LOCK}/active`), 423, 'BROWSER_LOCKED');
  assert.equal((await state()).locked, true);
});

test('the PIN opens it, with the withdrawal PIN’s tries', async () => {
  await setPin();
  await lockIt();
  assert.deepEqual(await state(), {
    on: true,
    locked: true,
    who: '@tobi',
    pin: 'ready',
  });
  const wrong = await refused(
    await call('POST', `${LOCK}/open`, { pin: '1357' }),
    400,
    'WITHDRAWAL_PIN_WRONG',
  );
  assert.equal(wrong.triesLeft, 4);
  assert.equal((await call('GET', '/v1/me/sessions')).status, 423);
  assert.equal(
    (await call('POST', `${LOCK}/open`, { pin: PIN })).status,
    200,
  );
  assert.equal((await call('GET', '/v1/me/sessions')).status, 200);
  for (const pin of ['1357', PIN]) {
    const logs = JSON.stringify(stack.logs);
    assert.ok(!logs.includes(`"${pin}"`), 'a PIN is never logged');
  }
});

test('the emailed code opens it; neither, or both, is refused', async () => {
  await lockIt();
  const code = await emailCode(`${LOCK}/code`, 'browser_unlock');
  for (const body of [{}, { pin: PIN, emailCode: code }, { emailCode: '12' }])
    await refused(
      await call('POST', `${LOCK}/open`, body),
      400,
      'VALIDATION_FAILED',
    );
  await refused(
    await call('POST', `${LOCK}/open`, { emailCode: '000000' }),
    400,
    'CODE_INVALID',
  );
  assert.equal(
    (await call('POST', `${LOCK}/open`, { emailCode: code })).status,
    200,
  );
  assert.equal((await call('GET', '/v1/me/sessions')).status, 200);
});

test('a locked browser can sign out, and signing in there ends the locked session', async () => {
  await lockIt();
  const verify = await signInFrom(tobi.cookie);
  assert.equal((await call('GET', LOCK)).status, 401, 'the old one ended');
  tobi = verify;
  await lockIt();
  assert.equal((await call('POST', '/v1/auth/sign-out', {})).status, 204);
  assert.equal((await call('GET', LOCK)).status, 401);
});

test('other apps asking to connect see nobody signed in', async () => {
  await lockIt();
  const check = await call('GET', '/v1/oauth/authorize/check?client_id=x');
  assert.notEqual(check.status, 423);
  const text = await check.text();
  assert.ok(!text.includes('tobi'), text);
});

/** Signs Tobi in again from the browser that holds `cookie`. */
async function signInFrom(cookie) {
  await fetch(`${stack.api}/v1/auth/code`, {
    method: 'POST',
    headers: browserHeaders(cookie),
    body: JSON.stringify({ phone: TOBI.phone }),
  });
  const verify = await fetch(`${stack.api}/v1/auth/verify`, {
    method: 'POST',
    headers: browserHeaders(cookie),
    body: JSON.stringify({
      phone: TOBI.phone,
      code: await phoneCodeFrom(stack.api, TOBI.phone),
    }),
  });
  assert.equal(verify.status, 200);
  const set = verify.headers
    .getSetCookie()
    .find((c) => c.startsWith('tipme_session='));
  return { cookie: set.split(';')[0] };
}
