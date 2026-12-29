import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { openTestDatabase } from '../../packages/database/dist/test-support.js';
import {
  apiCheckoutPage,
  createApiCheckout,
  DEMO_PROFILES,
  findApiKeyByHash,
  hashApiKey,
  seedDemoProfiles,
} from '../../packages/database/dist/index.js';
import {
  browserHeaders,
  Redis,
  REDIS_URL,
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
  await database.pool.query('UPDATE users SET email_changed_at = NULL');
  // Each test makes several keys: the 30 an hour per person would otherwise run out mid-file.
  const redis = new Redis(REDIS_URL);
  try {
    const keys = await redis.keys(`rl:${stack.prefix}:developer_keys:*`);
    if (keys.length) await redis.del(...keys);
  } finally {
    redis.disconnect();
  }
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
      (mail) => mail.subject === 'Confirm your live key or webhook',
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
  // Connect with TipMe (step 8): the Apps tab shows only while oauth_apps is on.
  assert.equal(overview.data.oauthApps, false);
  await setSwitch(database.pool, 'oauth_apps', true);
  const withApps = await (await call('GET', `${BASE}/overview`)).json();
  assert.equal(withApps.data.oauthApps, true);
  await setSwitch(database.pool, 'oauth_apps', false);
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
  assert.equal(data.livePublishableKeys, 0);
  assert.equal(data.checkoutsThisHour, 0);
  assert.equal(data.plans.free.live_publishable_keys, 2);
  assert.match(data.todayResetsAt, /T00:00:00\.000Z$/);
  const test = (await (await call('GET', `${BASE}/usage?mode=test`)).json())
    .data;
  assert.equal(test.today, null);
  assert.equal(test.testRequestsPerMinute, 60);
  assert.equal(test.testWebhookEndpoints, 5);
});

const works = (key) =>
  fetch(`${open.api}/v1/me`, {
    headers: { authorization: `Bearer ${key}` },
  }).then((r) => r.status);

test('a rolled-out key answers 401 on the public host once its 24 hours end, and its checkouts take no Pay', async () => {
  const { data: old } = await (
    await make({ mode: 'live', emailCode: await liveCode() })
  ).json();
  const { data: rolled } = await (
    await call('POST', `${BASE}/keys/${old.id}/roll`, {
      body: { emailCode: await liveCode() },
    })
  ).json();
  const oldKey = await findApiKeyByHash(database.db, hashApiKey(old.key));
  const page = await apiCheckoutPage(database.db, ADA.userId, 'ada');
  const checkout = await createApiCheckout(database.db, {
    userId: ADA.userId,
    keyUuid: oldKey.uuid,
    profileId: page.profileId,
    amountMinor: 500_000n,
    supporterName: null,
    message: null,
    returnUrl: null,
    metadata: {},
    now: new Date(),
  });
  assert.equal(await works(old.key), 200, 'within its 24 hours');
  // Its 24 hours pass.
  await database.pool.query(
    `UPDATE api_keys SET expires_at = now() - interval '1 second' WHERE id = $1`,
    [oldKey.uuid],
  );
  assert.equal(await works(old.key), 401);
  assert.equal(await works(rolled.key), 200);
  const pay = await fetch(
    `${stack.api}/v1/hosted-checkouts/${checkout.publicId}/pay`,
    { method: 'POST', headers: { origin: WEB } },
  );
  await refused(pay, 409, 'TIPPING_NOT_OPEN');
  // Someone else can't roll the new key.
  await refused(
    await call('POST', `${BASE}/keys/${rolled.id}/roll`, {
      cookie: tobi.cookie,
      body: { old: 'stop_now' },
    }),
    404,
    'API_KEY_NOT_FOUND',
  );
});

test('one key of a mode and kind in its 24 hours at a time: a second 24-hour roll is 409', async () => {
  const { data: a } = await (await make({})).json();
  const { data: b } = await (await make({ name: 'Other' })).json();
  assert.equal(
    (await call('POST', `${BASE}/keys/${a.id}/roll`, { body: {} })).status,
    200,
  );
  await refused(
    await call('POST', `${BASE}/keys/${b.id}/roll`, { body: {} }),
    409,
    'API_KEY_ROLL_RUNNING',
  );
  assert.equal(
    (
      await call('POST', `${BASE}/keys/${b.id}/roll`, {
        body: { old: 'stop_now' },
      })
    ).status,
    200,
  );
});

test('72 hours after an email change no live key code, make or roll; revoke still works', async () => {
  const { data: live } = await (
    await make({ mode: 'live', emailCode: await liveCode() })
  ).json();
  await database.pool.query(
    `UPDATE users SET email_changed_at = now() - interval '1 hour' WHERE id = $1`,
    [ADA.userId],
  );
  const error = await refused(
    await call('POST', `${BASE}/keys/code`),
    409,
    'LIVE_KEY_HELD',
  );
  const from = new Date(error.availableFrom).getTime();
  assert.ok(Math.abs(from - (Date.now() + 71 * 3_600_000)) < 60_000);
  assert.equal(
    (
      await refused(
        await make({ mode: 'live', emailCode: '123456' }),
        409,
        'LIVE_KEY_HELD',
      )
    ).availableFrom,
    error.availableFrom,
  );
  await refused(
    await call('POST', `${BASE}/keys/${live.id}/roll`, {
      body: { emailCode: '123456' },
    }),
    409,
    'LIVE_KEY_HELD',
  );
  assert.equal((await make({})).status, 201, 'test keys carry on');
  assert.equal((await call('DELETE', `${BASE}/keys/${live.id}`)).status, 204);
});

test('every live make and roll emails a notice naming the key, never the key', async () => {
  const notices = async () =>
    (await (await fetch(`${stack.api}/v1/dev/inbox`)).json()).data.filter(
      (mail) => mail.subject === 'A new live API key was made on your account',
    );
  const { data: made } = await (
    await make({ mode: 'live', emailCode: await liveCode() })
  ).json();
  const { data: rolled } = await (
    await call('POST', `${BASE}/keys/${made.id}/roll`, {
      body: { old: 'stop_now', emailCode: await liveCode() },
    })
  ).json();
  const about = (mails, key) =>
    mails.filter((mail) =>
      new RegExp(`(ending|ends) ${key.last4}\\b`).test(mail.body),
    );
  let mails = [];
  for (let i = 0; i < 100; i++) {
    mails = await notices();
    if (about(mails, made).length && about(mails, rolled).length) break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.equal(about(mails, made).length, 1, 'the make');
  assert.match(about(mails, made)[0].body, /Shop server/);
  assert.equal(about(mails, rolled).length, 1, 'the roll');
  assert.match(about(mails, rolled)[0].body, /was rolled/);
  const text = JSON.stringify(mails);
  for (const key of [made.key, rolled.key])
    assert.ok(!text.includes(key.slice(11, 40)));
});

test('revoke works with both developer switches off, live and test keys alike', async () => {
  const { data: live } = await (
    await make({ mode: 'live', emailCode: await liveCode() })
  ).json();
  const { data: testKey } = await (await make({})).json();
  await setSwitch(database.pool, 'developer_api', false);
  await setSwitch(database.pool, 'developer_test_mode', false);
  for (const id of [live.id, testKey.id]) {
    await refused(
      await call('DELETE', `${BASE}/keys/${id}`, { cookie: tobi.cookie }),
      404,
      'API_KEY_NOT_FOUND',
    );
    assert.equal((await call('DELETE', `${BASE}/keys/${id}`)).status, 204);
  }
  await refused(
    await call('DELETE', `${BASE}/keys/${live.id}`),
    404,
    'API_KEY_NOT_FOUND',
  );
});
