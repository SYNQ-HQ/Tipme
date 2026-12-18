import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { openTestDatabase } from '../../packages/database/dist/test-support.js';
import {
  DEMO_PROFILES,
  findApiKeyByHash,
  hashApiKey,
  seedDemoProfiles,
} from '../../packages/database/dist/index.js';
import {
  browserHeaders,
  revokeAllApiKeys,
  setSwitch,
  signIn,
  startPublicStack,
  startStack,
  WEB,
} from './helpers.mjs';

// Public API step 6a: the developer dashboard's own routes (keys, the getting-started steps, the
// request log, usage), signed in, with the public app beside it on the same Redis prefix so its call
// counts are what the usage route reads. No internet; the worker's webhook delivery is off.

const [ADA, TOBI] = DEMO_PROFILES;
const BASE = '/v1/me/developer';
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/;

let database;
let stack;
let open;
let ada;
let tobi;

before(async () => {
  database = await openTestDatabase();
  await database.reset();
  await seedDemoProfiles(database.db);
  await setSwitch(database.pool, 'developer_api', true);
  await setSwitch(database.pool, 'developer_test_mode', true);
  stack = await startStack({
    databaseUrl: database.url,
    apiEnv: { WEB_ORIGIN: WEB, RATE_LIMIT_AUTH_PER_HOUR: '1000' },
    workerEnv: { WEBHOOK_DELIVERY_INTERVAL_MS: '0' },
  });
  open = await startPublicStack({
    databaseUrl: database.url,
    prefix: stack.prefix,
    apiEnv: { WEB_ORIGIN: WEB },
  });
  ada = await signIn(stack.api, ADA.phone);
  tobi = await signIn(stack.api, TOBI.phone);
  await database.pool.query(
    `UPDATE users SET email = 'ada.dev@example.com', email_verified_at = now() WHERE id = $1`,
    [ADA.userId],
  );
});
after(async () => {
  await open?.stop();
  await stack?.stop();
  await database?.close();
});
beforeEach(async () => {
  await setSwitch(database.pool, 'developer_api', true);
  await setSwitch(database.pool, 'developer_test_mode', true);
  await revokeAllApiKeys(database.pool);
  await database.pool.query('DELETE FROM email_codes');
  await database.pool.query('DELETE FROM developer_limits');
});

const call = (method, path, { cookie = ada.cookie, body, headers } = {}) =>
  fetch(`${stack.api}${path}`, {
    method,
    headers:
      headers ?? (method === 'GET' ? { cookie } : browserHeaders(cookie)),
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

async function refused(response, status, code) {
  assert.equal(response.status, status, code);
  const { error } = await response.json();
  assert.equal(error.code, code);
  return error;
}

const make = (body, cookie) =>
  call('POST', `${BASE}/keys`, {
    cookie,
    body: {
      name: 'Shop server',
      mode: 'test',
      kind: 'secret',
      scopes: ['pages:read', 'checkouts:write'],
      ...body,
    },
  });

/** Asks for a live key code and reads it from the pretend inbox. */
async function liveCode() {
  await database.pool.query('DELETE FROM email_codes');
  const inbox = async () =>
    (await (await fetch(`${stack.api}/v1/dev/inbox`)).json()).data.filter(
      (mail) => mail.subject === 'Confirm your new live API key',
    );
  const seen = new Set((await inbox()).map((mail) => mail.body));
  const sent = await call('POST', `${BASE}/keys/code`);
  assert.equal(sent.status, 202);
  for (let i = 0; i < 100; i++) {
    const mail = (await inbox()).find(
      (m) => !seen.has(m.body) && /\b\d{6}\b/.test(m.body),
    );
    if (mail) return /\b(\d{6})\b/.exec(mail.body)[1];
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error('no code arrived');
}

test('with both developer switches off every new route is an unknown path', async () => {
  await setSwitch(database.pool, 'developer_api', false);
  await setSwitch(database.pool, 'developer_test_mode', false);
  for (const [method, path] of [
    ['GET', `${BASE}/overview`],
    ['GET', `${BASE}/keys?mode=test`],
    ['POST', `${BASE}/keys`],
    ['POST', `${BASE}/keys/code`],
    ['GET', `${BASE}/requests?mode=test`],
    ['GET', `${BASE}/requests/summary?mode=test`],
    ['GET', `${BASE}/usage?mode=test`],
  ])
    await refused(
      await call(method, path, method === 'GET' ? {} : { body: {} }),
      404,
      'NOT_FOUND',
    );
});

test('the live side answers only while developer_api is on; the overview says which modes are open', async () => {
  await setSwitch(database.pool, 'developer_api', false);
  const overview = await (await call('GET', `${BASE}/overview`)).json();
  assert.deepEqual(overview.data.modes, { test: true, live: false });
  for (const path of [
    `${BASE}/keys?mode=live`,
    `${BASE}/requests?mode=live`,
    `${BASE}/usage?mode=live`,
  ])
    await refused(await call('GET', path), 404, 'NOT_FOUND');
  await refused(await call('POST', `${BASE}/keys/code`), 404, 'NOT_FOUND');
  assert.equal((await call('GET', `${BASE}/keys?mode=test`)).status, 200);
});

test('signed out → 401; a write without the browser headers → 403', async () => {
  assert.equal((await fetch(`${stack.api}${BASE}/overview`)).status, 401);
  const noCsrf = await call('POST', `${BASE}/keys`, {
    headers: { cookie: ada.cookie, 'content-type': 'application/json' },
    body: { name: 'x', mode: 'test', kind: 'secret', scopes: ['pages:read'] },
  });
  assert.equal(noCsrf.status, 403);
});

test('a test key is answered once; the list never holds it, and it works on the public host', async () => {
  const response = await make({});
  assert.equal(response.status, 201);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const text = await response.text();
  assert.doesNotMatch(text, UUID);
  const { data } = JSON.parse(text);
  assert.match(data.key, /^tm_test_sk_/);
  assert.match(data.id, /^key_[0-9A-Za-z]{24}$/);
  assert.equal(data.status, 'active');
  assert.equal(data.prefix, 'tm_test_sk_');
  const listed = await (await call('GET', `${BASE}/keys?mode=test`)).text();
  assert.ok(!listed.includes(data.key.slice(11)));
  assert.equal(JSON.parse(listed).data[0].id, data.id);
  assert.equal(
    (
      await fetch(`${open.api}/v1/me`, {
        headers: { authorization: `Bearer ${data.key}` },
      })
    ).status,
    200,
  );
  // Another person sees none of it, and can't revoke it.
  assert.deepEqual(
    (
      await (
        await call('GET', `${BASE}/keys?mode=test`, { cookie: tobi.cookie })
      ).json()
    ).data,
    [],
  );
  await refused(
    await call('DELETE', `${BASE}/keys/${data.id}`, { cookie: tobi.cookie }),
    404,
    'API_KEY_NOT_FOUND',
  );
});

test('a live key needs the emailed code; a wrong one is refused; a bad field costs no code', async () => {
  await refused(await make({ mode: 'live' }), 400, 'VALIDATION_FAILED');
  await refused(
    await make({ mode: 'live', emailCode: '000000' }),
    400,
    'CODE_INVALID',
  );
  const code = await liveCode();
  await refused(
    await make({
      mode: 'live',
      kind: 'publishable',
      scopes: ['pages:read'],
      allowedOrigins: ['https://shop.example.com/checkout'],
      emailCode: code,
    }),
    400,
    'VALIDATION_FAILED',
  );
  const made = await make({ mode: 'live', emailCode: code });
  assert.equal(made.status, 201);
  assert.match((await made.json()).data.key, /^tm_live_sk_/);
  await refused(
    await make({ mode: 'live', emailCode: code }),
    400,
    'CODE_INVALID',
  );
});

test('at the plan’s live secret key limit the code is not spent', async () => {
  for (let i = 0; i < 2; i++)
    assert.equal(
      (await make({ mode: 'live', emailCode: await liveCode() })).status,
      201,
    );
  const code = await liveCode();
  await refused(
    await make({ mode: 'live', emailCode: code }),
    409,
    'API_KEY_LIMIT',
  );
  const [row] = (
    await database.pool.query('SELECT consumed_at FROM email_codes')
  ).rows;
  assert.equal(row?.consumed_at ?? null, null, 'the code is still unused');
});

test('a roll answers a new key once; the old one keeps working, or stops now; live needs the code', async () => {
  const { data: old } = await (await make({})).json();
  const rolled = await call('POST', `${BASE}/keys/${old.id}/roll`, {
    body: {},
  });
  assert.equal(rolled.status, 200);
  const { data } = await rolled.json();
  assert.match(data.key, /^tm_test_sk_/);
  assert.equal(data.previous.id, old.id);
  assert.equal(data.previous.status, 'expiring');
  const works = (key) =>
    fetch(`${open.api}/v1/me`, {
      headers: { authorization: `Bearer ${key}` },
    }).then((r) => r.status);
  assert.equal(await works(old.key), 200);
  assert.equal(await works(data.key), 200);
  await refused(
    await call('POST', `${BASE}/keys/${old.id}/roll`, { body: {} }),
    404,
    'API_KEY_NOT_FOUND',
  );
  const stop = await call('POST', `${BASE}/keys/${data.id}/roll`, {
    body: { old: 'stop_now' },
  });
  assert.equal((await stop.json()).data.previous.status, 'revoked');
  assert.equal(await works(data.key), 401);
  // Revoke the expiring one now.
  assert.equal((await call('DELETE', `${BASE}/keys/${old.id}`)).status, 204);
  assert.equal(await works(old.key), 401);

  const { data: live } = await (
    await make({ mode: 'live', emailCode: await liveCode() })
  ).json();
  await refused(
    await call('POST', `${BASE}/keys/${live.id}/roll`, { body: {} }),
    400,
    'CODE_INVALID',
  );
  const liveRoll = await call('POST', `${BASE}/keys/${live.id}/roll`, {
    body: { emailCode: await liveCode() },
  });
  assert.equal(liveRoll.status, 200);
});

test('the overview ticks steps; the request log and summary read the public app’s calls', async () => {
  // Tobi has made nothing yet.
  const before = (
    await (
      await call('GET', `${BASE}/overview`, { cookie: tobi.cookie })
    ).json()
  ).data;
  assert.deepEqual(before.steps, {
    testKey: false,
    testCall: false,
    testCheckoutPaid: false,
    testEndpoint: false,
    liveKey: false,
  });
  const summary = async () =>
    (await (await call('GET', `${BASE}/requests/summary?mode=test`)).json())
      .data;
  const was = await summary();
  const { data: made } = await (await make({})).json();
  const hit = (path) =>
    fetch(`${open.api}${path}`, {
      headers: { authorization: `Bearer ${made.key}` },
    });
  assert.equal((await hit('/v1/me')).status, 200);
  assert.equal((await hit('/v1/tips')).status, 403);
  const key = await findApiKeyByHash(database.db, hashApiKey(made.key));
  let page;
  for (let i = 0; i < 50; i++) {
    page = (
      await (
        await call('GET', `${BASE}/requests?mode=test&key=${made.id}`)
      ).json()
    ).data;
    if (page.requests.length === 2) break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.deepEqual(
    page.requests.map((r) => [r.route, r.status]),
    [
      ['/v1/tips', 403],
      ['/v1/me', 200],
    ],
  );
  assert.deepEqual(page.requests[0].key, {
    id: made.id,
    name: 'Shop server',
    kind: 'secret',
    last4: key.last4,
  });
  const only = (
    await (
      await call('GET', `${BASE}/requests?mode=test&status=4xx&key=${made.id}`)
    ).json()
  ).data.requests;
  assert.equal(only.length, 1);
  await refused(
    await call('GET', `${BASE}/requests?mode=test&route=/v1/nope`),
    400,
    'VALIDATION_FAILED',
  );
  assert.deepEqual(await summary(), {
    calls: was.calls + 2,
    refused: was.refused + 1,
    errors: was.errors,
  });
  const after = (await (await call('GET', `${BASE}/overview`)).json()).data;
  assert.equal(after.steps.testKey, true);
  assert.equal(after.steps.testCall, true);
  // Tobi's log is empty.
  assert.deepEqual(
    (
      await (
        await call('GET', `${BASE}/requests?mode=test`, { cookie: tobi.cookie })
      ).json()
    ).data.requests,
    [],
  );
});

test('usage reads the plan, every plan’s limits and the public app’s counts', async () => {
  const { data: made } = await (
    await make({ mode: 'live', emailCode: await liveCode() })
  ).json();
  for (let i = 0; i < 3; i++)
    assert.equal(
      (
        await fetch(`${open.api}/v1/me`, {
          headers: { authorization: `Bearer ${made.key}` },
        })
      ).status,
      200,
    );
  const { data } = await (await call('GET', `${BASE}/usage?mode=live`)).json();
  assert.equal(data.plan, 'free');
  assert.equal(data.plans.free.requests_per_day, 5000);
  assert.equal(data.plans.pro.live_secret_keys, 10);
  assert.equal(data.today.secret, 3);
  assert.equal(data.today.publishable, 0);
  assert.ok(data.thisMinute.secret >= 1);
  assert.equal(data.liveSecretKeys, 1);
  assert.match(data.todayResetsAt, /T00:00:00\.000Z$/);
  const test = (await (await call('GET', `${BASE}/usage?mode=test`)).json())
    .data;
  assert.equal(test.today, null);
  assert.equal(test.testRequestsPerMinute, 60);
  assert.equal(test.testWebhookEndpoints, 5);
});
