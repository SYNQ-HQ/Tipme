import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { openTestDatabase } from '../../packages/database/dist/test-support.js';
import {
  createApiKey,
  createTestCheckout,
  DEMO_PROFILES,
  expireTestCheckouts,
  fanOutWebhookEvents,
  findApiKeyByHash,
  hashApiKey,
  seedDemoProfiles,
  testCheckoutPage,
} from '../../packages/database/dist/index.js';
import {
  browserHeaders,
  Redis,
  REDIS_URL,
  setSwitch,
  signIn,
  startStack,
  WEB,
} from './helpers.mjs';

// Developer webhooks (public API step 5): the dashboard's routes for webhook endpoints, signed in.
// The worker's delivery is off here (WEBHOOK_DELIVERY_INTERVAL_MS=0), so nothing is ever sent; URLs
// are public IP literals, so registration needs no DNS. No internet.

const [ADA, TOBI] = DEMO_PROFILES;
const BASE = '/v1/me/developer/webhook-endpoints';
const PUBLIC_URL = 'https://93.184.215.14/tipme';
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/;

let database;
let stack;
let ada;
let tobi;

before(async () => {
  database = await openTestDatabase();
  await database.reset();
  await seedDemoProfiles(database.db);
  // The emailed code for live endpoints goes to a proven address.
  await database.pool.query(
    `UPDATE users SET email = 'ada@webhooks.example', email_verified_at = now() WHERE id = $1`,
    [ADA.userId],
  );
  await setSwitch(database.pool, 'developer_api', true);
  await setSwitch(database.pool, 'developer_test_mode', true);
  stack = await startStack({
    databaseUrl: database.url,
    apiEnv: { WEB_ORIGIN: WEB, RATE_LIMIT_AUTH_PER_HOUR: '1000' },
    workerEnv: { WEBHOOK_DELIVERY_INTERVAL_MS: '0' },
  });
  ada = await signIn(stack.api, ADA.phone);
  tobi = await signIn(stack.api, TOBI.phone);
});
after(async () => {
  await stack?.stop();
  await database?.close();
});
beforeEach(async () => {
  await setSwitch(database.pool, 'developer_api', true);
  await setSwitch(database.pool, 'developer_test_mode', true);
  await database.pool.query('DELETE FROM webhook_deliveries');
  await database.pool.query('DELETE FROM webhook_endpoints');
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

/** A fresh live key code for Ada, read from the sent email. */
const sentCodes = new Set();
async function liveCode() {
  // Each test's codes stand alone: three an hour is this person's allowance.
  await database.pool.query('DELETE FROM email_codes');
  assert.equal(
    (await call('POST', '/v1/me/developer/keys/code', { body: {} })).status,
    202,
  );
  for (let i = 0; i < 100; i++) {
    const { data } = await (await fetch(`${stack.api}/v1/dev/inbox`)).json();
    const mail = data.find(
      (m) =>
        m.subject === 'Confirm your live key or webhook' &&
        !sentCodes.has(m.id),
    );
    if (mail) {
      sentCodes.add(mail.id);
      return /\b(\d{6})\b/.exec(mail.body)[1];
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error('no live key code arrived');
}
async function told(words) {
  for (let i = 0; i < 100; i++) {
    const { data } = await (await fetch(`${stack.api}/v1/dev/inbox`)).json();
    if (
      data.some(
        (m) =>
          m.subject === 'A live webhook changed on your account' &&
          m.body.includes(words),
      )
    )
      return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`no notice saying "${words}" arrived`);
}

const create = (body, cookie) =>
  call('POST', BASE, {
    cookie,
    body: { mode: 'test', url: PUBLIC_URL, ...body },
  });

test('with both developer switches off every route is an unknown path', async () => {
  await setSwitch(database.pool, 'developer_api', false);
  await setSwitch(database.pool, 'developer_test_mode', false);
  await refused(await call('GET', `${BASE}?mode=test`), 404, 'NOT_FOUND');
  await refused(await create({}), 404, 'NOT_FOUND');
});

test('signed out → 401; a write without the browser headers → refused', async () => {
  const out = await fetch(`${stack.api}${BASE}?mode=test`);
  assert.equal(out.status, 401);
  const noCsrf = await call('POST', BASE, {
    headers: { cookie: ada.cookie, 'content-type': 'application/json' },
    body: { mode: 'test', url: PUBLIC_URL },
  });
  assert.equal(noCsrf.status, 403);
});

test('create answers a we_ id and the tm_whsec_ secret once; the list never shows it', async () => {
  const response = await create({ events: ['checkout.expired', 'tip.paid'] });
  assert.equal(response.status, 201);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const text = await response.text();
  assert.doesNotMatch(text, UUID);
  const { data } = JSON.parse(text);
  assert.match(data.id, /^we_[0-9A-Za-z]{24}$/);
  assert.match(data.secret, /^tm_whsec_[0-9A-Za-z]{43}$/);
  assert.equal(data.mode, 'test');
  assert.equal(data.url, PUBLIC_URL);
  assert.deepEqual(data.events, ['checkout.expired', 'tip.paid']);
  assert.equal(data.enabled, true);
  const list = await call('GET', `${BASE}?mode=test`);
  assert.equal(list.status, 200);
  const listed = await list.text();
  assert.doesNotMatch(listed, /tm_whsec_|"secret"/);
  assert.equal(JSON.parse(listed).data[0].id, data.id);
  assert.deepEqual(
    (await (await call('GET', `${BASE}?mode=live`)).json()).data,
    [],
  );
});

test('the dashboard reads the secret’s last 4 and when it was turned off (review of #545)', async () => {
  const { data: made } = await (await create({})).json();
  assert.equal(made.secretLast4, made.secret.slice(-4));
  assert.equal(made.disabledAt, null);
  const path = `${BASE}/${made.id}`;
  const { data: off } = await (
    await call('PATCH', path, { body: { enabled: false } })
  ).json();
  assert.ok(off.disabledAt);
  assert.ok(Math.abs(Date.parse(off.disabledAt) - Date.now()) < 60_000);
  // An endpoint from before migration 0172: the list opens its sealed secret for its last 4.
  await database.pool.query(
    'UPDATE webhook_endpoints SET secret_last4 = NULL, disabled_at = NULL',
  );
  const listed = await (await call('GET', `${BASE}?mode=test`)).text();
  assert.doesNotMatch(listed, /tm_whsec_|"secret"/);
  const [view] = JSON.parse(listed).data;
  assert.equal(view.secretLast4, made.secret.slice(-4));
  assert.equal(view.disabledAt, null);
  const { data: rolled } = await (
    await call('POST', `${path}/roll-secret`)
  ).json();
  assert.equal(rolled.secretLast4, rolled.secret.slice(-4));
});

test('a URL that is not https is a validation error; a local, private or metadata host is refused', async () => {
  // Not https, or https on a port other than 443: refused by shape.
  for (const url of [
    'http://93.184.215.14/tipme',
    'https://93.184.215.14:8443/tipme',
    'https://hooks.example.com:22/tipme',
  ])
    await refused(await create({ url }), 400, 'VALIDATION_FAILED');
  for (const [url, reason] of [
    ['https://localhost/hook', 'host'],
    ['https://printer.local/hook', 'host'],
    ['https://10.0.0.1/hook', 'address'],
    ['https://127.0.0.1/hook', 'address'],
    ['https://[::1]/hook', 'address'],
    ['https://169.254.169.254/latest/meta-data', 'address'],
    ['https://2130706433/hook', 'address'],
  ]) {
    const error = await refused(
      await create({ url }),
      422,
      'WEBHOOK_URL_REFUSED',
    );
    assert.equal(error.reason, reason, url);
  }
  assert.equal(
    (
      await database.pool.query(
        'SELECT count(*)::int AS n FROM webhook_endpoints',
      )
    ).rows[0].n,
    0,
  );
});

test('live endpoints follow the plan (Free: 1); a mode whose switch is off is unknown', async () => {
  assert.equal(
    (await create({ mode: 'live', emailCode: await liveCode() })).status,
    201,
  );
  // A full account keeps its code: it still works once there is room.
  const emailCode = await liveCode();
  await refused(
    await create({ mode: 'live', emailCode }),
    409,
    'WEBHOOK_ENDPOINT_LIMIT',
  );
  await database.pool.query('DELETE FROM webhook_endpoints');
  assert.equal((await create({ mode: 'live', emailCode })).status, 201);
  await setSwitch(database.pool, 'developer_api', false);
  await refused(await call('GET', `${BASE}?mode=live`), 404, 'NOT_FOUND');
  await refused(await create({ mode: 'live' }), 404, 'NOT_FOUND');
  assert.equal((await create({ mode: 'test' })).status, 201);
});

test('a live endpoint is added, moved or given a new secret with the emailed code, and a notice goes out', async () => {
  const other = 'https://93.184.215.15/tipme';
  await refused(await create({ mode: 'live' }), 400, 'CODE_INVALID');
  await refused(
    await create({ mode: 'live', emailCode: '000000' }),
    400,
    'CODE_INVALID',
  );
  const made = await create({ mode: 'live', emailCode: await liveCode() });
  assert.equal(made.status, 201);
  const { data: hook } = await made.json();
  const path = `${BASE}/${hook.id}`;
  const listed = async () =>
    (await (await call('GET', `${BASE}?mode=live`)).json()).data[0];

  // Moving it needs one; the same address with other changes, and turning it off or on, don't.
  await refused(
    await call('PATCH', path, { body: { url: other } }),
    400,
    'CODE_INVALID',
  );
  assert.equal((await listed()).url, PUBLIC_URL);
  for (const body of [
    { url: PUBLIC_URL, events: ['tip.paid'] },
    { enabled: false },
    { enabled: true },
  ])
    assert.equal((await call('PATCH', path, { body })).status, 200);
  assert.equal(
    (
      await call('PATCH', path, {
        body: { url: other, emailCode: await liveCode() },
      })
    ).status,
    200,
  );
  assert.equal((await listed()).url, other);

  await refused(
    await call('POST', `${path}/roll-secret`, { body: {} }),
    400,
    'CODE_INVALID',
  );
  assert.equal((await listed()).secretLast4, hook.secretLast4);
  const rolled = await call('POST', `${path}/roll-secret`, {
    body: { emailCode: await liveCode() },
  });
  assert.equal(rolled.status, 200);
  const { data: fresh } = await rolled.json();
  assert.notEqual(fresh.secret, hook.secret);

  await told('93.184.215.14 was added');
  await told('changed to 93.184.215.15');
  await told(`new secret ends ${fresh.secretLast4}`);

  // Held for 72 hours after the sign-in email changes, and it says until when; deleting never is.
  const emailCode = await liveCode();
  await database.pool.query(
    'UPDATE users SET email_changed_at = now() WHERE id = $1',
    [ADA.userId],
  );
  const held = await refused(
    await call('POST', `${path}/roll-secret`, { body: { emailCode } }),
    409,
    'LIVE_KEY_HELD',
  );
  assert.ok(new Date(held.availableFrom) > new Date(Date.now() + 71 * 3.6e6));
  assert.equal((await call('DELETE', path)).status, 204);
  await database.pool.query(
    'UPDATE users SET email_changed_at = NULL WHERE id = $1',
    [ADA.userId],
  );
});

test('update, roll, log and delete are the owner’s only', async () => {
  const { data: made } = await (await create({})).json();
  const path = `${BASE}/${made.id}`;
  await refused(
    await call('PATCH', path, {
      cookie: tobi.cookie,
      body: { enabled: false },
    }),
    404,
    'WEBHOOK_ENDPOINT_NOT_FOUND',
  );
  await refused(
    await call('DELETE', path, { cookie: tobi.cookie }),
    404,
    'WEBHOOK_ENDPOINT_NOT_FOUND',
  );
  await refused(
    await call('PATCH', `${BASE}/not-an-id`, { body: { enabled: false } }),
    404,
    'WEBHOOK_ENDPOINT_NOT_FOUND',
  );
  const patched = await call('PATCH', path, {
    body: { events: ['checkout.expired'], description: 'Orders server' },
  });
  assert.equal(patched.status, 200);
  const { data: updated } = await patched.json();
  assert.deepEqual(updated.events, ['checkout.expired']);
  assert.equal(updated.description, 'Orders server');
  await refused(
    await call('PATCH', path, { body: { url: 'https://192.168.0.10/x' } }),
    422,
    'WEBHOOK_URL_REFUSED',
  );
  await refused(
    await call('PATCH', path, { body: {} }),
    400,
    'VALIDATION_FAILED',
  );

  const rolled = await call('POST', `${path}/roll-secret`);
  assert.equal(rolled.status, 200);
  const { data: withSecret } = await rolled.json();
  assert.match(withSecret.secret, /^tm_whsec_/);
  assert.notEqual(withSecret.secret, made.secret);
  assert.ok(withSecret.previousSecretUntil);
  await refused(
    await call('POST', `${path}/roll-secret`, { cookie: tobi.cookie }),
    404,
    'WEBHOOK_ENDPOINT_NOT_FOUND',
  );

  const log = await call('GET', `${path}/deliveries`);
  assert.equal(log.status, 200);
  assert.deepEqual((await log.json()).data, []);

  const gone = await call('DELETE', path);
  assert.equal(gone.status, 204);
  assert.deepEqual(
    (await (await call('GET', `${BASE}?mode=test`)).json()).data,
    [],
  );
  await refused(
    await call('GET', `${path}/deliveries`),
    404,
    'WEBHOOK_ENDPOINT_NOT_FOUND',
  );
});

test('the log lists a delivery and Resend puts it back in the queue; not for an endpoint that is off', async () => {
  const { data: made } = await (await create({})).json();
  // A test event, fanned out here (the worker's delivery is off).
  const { key } = await createApiKey(database.db, {
    userId: ADA.userId,
    name: 'test server',
    mode: 'test',
    kind: 'secret',
    scopes: ['checkouts:write'],
  });
  const apiKey = await findApiKeyByHash(database.db, hashApiKey(key));
  const page = await testCheckoutPage(database.db, ADA.userId, 'ada');
  const now = new Date();
  const checkout = await createTestCheckout(database.db, {
    userId: ADA.userId,
    keyUuid: apiKey.uuid,
    profileId: page.profileId,
    amountMinor: 500_000n,
    supporterName: null,
    message: null,
    returnUrl: null,
    metadata: {},
    now: new Date(now.getTime() - 2 * 3_600_000),
  });
  await expireTestCheckouts(database.db, new Date(now.getTime() + 1_000), {
    publicId: checkout.publicId,
  });
  await fanOutWebhookEvents(database.db, { webOrigin: WEB, modes: ['test'] });
  await database.pool.query(
    `UPDATE webhook_deliveries SET status = 'failed', next_attempt_at = NULL, attempts = 9, last_error = 'timeout'`,
  );
  const path = `${BASE}/${made.id}`;
  const log = await (await call('GET', `${path}/deliveries`)).json();
  assert.equal(log.data.length, 1);
  const [delivery] = log.data;
  assert.match(delivery.id, /^whd_[0-9A-Za-z]{24}$/);
  assert.equal(delivery.eventType, 'checkout.expired');
  assert.equal(delivery.status, 'failed');
  assert.doesNotMatch(JSON.stringify(log), UUID);

  await refused(
    await call('POST', `${path}/deliveries/${delivery.id}/resend`, {
      cookie: tobi.cookie,
    }),
    404,
    'WEBHOOK_ENDPOINT_NOT_FOUND',
  );
  const resent = await call('POST', `${path}/deliveries/${delivery.id}/resend`);
  assert.equal(resent.status, 200);
  const { data: again } = await resent.json();
  assert.equal(again.status, 'pending');
  assert.equal(again.attempts, 0);
  assert.ok(again.nextAttemptAt);

  await call('PATCH', path, { body: { enabled: false } });
  await refused(
    await call('POST', `${path}/deliveries/${delivery.id}/resend`),
    409,
    'WEBHOOK_ENDPOINT_DISABLED',
  );
});

test('send a test event: one ping to that test endpoint, in its log; live endpoints refuse (step 6a)', async () => {
  const { data: chosen } = await (
    await create({ events: ['tip.paid'] })
  ).json();
  const { data: other } = await (await create({})).json();
  const sent = await call('POST', `${BASE}/${chosen.id}/test-event`);
  assert.equal(sent.status, 201);
  const { data } = await sent.json();
  assert.equal(data.eventType, 'ping');
  assert.equal(data.status, 'pending');
  const log = (
    await (await call('GET', `${BASE}/${chosen.id}/deliveries`)).json()
  ).data;
  assert.deepEqual(
    log.map((d) => d.id),
    [data.id],
  );
  assert.deepEqual(
    (await (await call('GET', `${BASE}/${other.id}/deliveries`)).json()).data,
    [],
  );
  const { data: live } = await (
    await create({ mode: 'live', emailCode: await liveCode() })
  ).json();
  await refused(
    await call('POST', `${BASE}/${live.id}/test-event`),
    409,
    'WEBHOOK_TEST_ONLY',
  );
  await call('PATCH', `${BASE}/${other.id}`, { body: { enabled: false } });
  await refused(
    await call('POST', `${BASE}/${other.id}/test-event`),
    409,
    'WEBHOOK_ENDPOINT_DISABLED',
  );
  await refused(
    await call('POST', `${BASE}/${chosen.id}/test-event`, {
      cookie: tobi.cookie,
    }),
    404,
    'WEBHOOK_ENDPOINT_NOT_FOUND',
  );
});

test('resend shares the developer bucket: 10 a minute with test events, then 429', async () => {
  const redis = new Redis(REDIS_URL);
  try {
    const keys = await redis.keys(`rl:${stack.prefix}:developer_test_events:*`);
    if (keys.length) await redis.del(...keys);
  } finally {
    redis.disconnect();
  }
  const { data: endpoint } = await (await create({})).json();
  const { data: ping } = await (
    await call('POST', `${BASE}/${endpoint.id}/test-event`)
  ).json();
  const resend = () =>
    call('POST', `${BASE}/${endpoint.id}/deliveries/${ping.id}/resend`);
  for (let i = 0; i < 9; i++) assert.equal((await resend()).status, 200);
  await refused(await resend(), 429, 'RATE_LIMITED');
});
