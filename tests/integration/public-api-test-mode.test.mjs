import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, afterEach, before, beforeEach, test } from 'node:test';
import { openTestDatabase } from '../../packages/database/dist/test-support.js';
import {
  createApiKey,
  DEMO_PROFILES,
  seedDemoProfiles,
} from '../../packages/database/dist/index.js';
import {
  Redis,
  REDIS_URL,
  revokeAllApiKeys,
  setSwitch,
  startPublicStack,
  WEB,
} from './helpers.mjs';

// Public developer API step 2 (spec 2026-12-16-public-api-design, "Test and live isolation",
// "Checkouts: hosted pending checkout"): test keys make and read test checkouts on test tables only,
// behind their own switch; live keys never read them. Made-up pages only; no payment partner.

const [ADA] = DEMO_PROFILES;
const SITE = 'https://shop.example.com';
const RETURN = `${SITE}/done`;
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/;

let database;
let stack;
before(async () => {
  database = await openTestDatabase();
  await database.reset();
  await seedDemoProfiles(database.db);
  stack = await startPublicStack({
    databaseUrl: database.url,
    apiEnv: { WEB_ORIGIN: WEB },
  });
});
after(async () => {
  await stack.stop();
  await database.close();
});
beforeEach(async () => {
  await revokeAllApiKeys(database.pool);
  await setSwitch(database.pool, 'developer_api', true);
  await setSwitch(database.pool, 'developer_test_mode', true);
  await setSwitch(database.pool, 'live_payments', true);
});
afterEach(() => database.pool.query('DELETE FROM developer_limits'));

const keyFor = (profile, extra = {}) =>
  createApiKey(database.db, {
    userId: profile.userId,
    name: 'Test server',
    mode: 'test',
    kind: 'secret',
    scopes: ['pages:read', 'checkouts:write'],
    returnUrls: [RETURN],
    ...extra,
  });

async function freshUserWithKey(extra = {}) {
  const id = randomUUID();
  await database.pool.query(
    'INSERT INTO users (id, email, email_verified_at) VALUES ($1, $2, now())',
    [id, `dev.${id.slice(0, 8)}@example.com`],
  );
  return keyFor({ userId: id }, extra);
}

const get = (path, key, headers = {}) =>
  fetch(`${stack.api}${path}`, {
    headers: { authorization: `Bearer ${key}`, ...headers },
  });

const post = (path, key, body, { idem = randomUUID(), headers = {} } = {}) =>
  fetch(`${stack.api}${path}`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${key}`,
      'content-type': 'application/json',
      ...(idem === null ? {} : { 'idempotency-key': idem }),
      ...headers,
    },
    body: JSON.stringify(body),
  });

const checkoutBody = (extra = {}) => ({
  page: 'ada',
  amount: '500000',
  currency: 'NGN',
  ...extra,
});

async function refused(response, status, code) {
  assert.equal(response.status, status, code);
  const { error } = await response.json();
  assert.equal(error.code, code);
  assert.match(error.request_id, /^req_[0-9A-Za-z]{24}$/);
  return error;
}

const MONEY_TABLES = [
  'tips',
  'tip_quotes',
  'payment_attempts',
  'ledger_entries',
  'ledger_transactions',
  'outbox_events',
  'payouts',
];
async function moneyCounts() {
  const out = {};
  for (const table of MONEY_TABLES)
    out[table] = Number(
      (await database.pool.query(`SELECT count(*) AS n FROM ${table}`)).rows[0]
        .n,
    );
  return out;
}

test('each mode has its own switch', async () => {
  const test = await keyFor(ADA);
  const live = await keyFor(ADA, { mode: 'live', returnUrls: [] });
  await setSwitch(database.pool, 'developer_test_mode', false);
  await refused(await get('/v1/me', test.key), 503, 'API_CLOSED');
  assert.equal((await get('/v1/me', live.key)).status, 200);

  await setSwitch(database.pool, 'developer_test_mode', true);
  await setSwitch(database.pool, 'developer_api', false);
  assert.equal((await get('/v1/me', test.key)).status, 200);
  await refused(await get('/v1/me', live.key), 503, 'API_CLOSED');
  // No usable key: 401 while either side is open.
  await refused(await get('/v1/me', 'nonsense'), 401, 'UNAUTHENTICATED');
});

test('POST /v1/checkouts makes a test checkout and touches no money', async () => {
  const { key } = await keyFor(ADA);
  const before = await moneyCounts();
  const started = Date.now();
  const response = await post(
    '/v1/checkouts',
    key,
    checkoutBody({
      supporter_name: 'Bola',
      message: 'Thank you',
      return_url: RETURN,
      metadata: { order: 'A-1' },
    }),
  );
  assert.equal(response.status, 201);
  const { data } = await response.json();
  assert.match(data.id, /^chk_[0-9A-Za-z]{24}$/);
  assert.equal(data.object, 'checkout');
  assert.equal(data.mode, 'test');
  assert.equal(data.status, 'pending');
  assert.equal(data.page, 'ada');
  assert.equal(data.amount, '500000');
  assert.equal(data.currency, 'NGN');
  assert.equal(data.supporter_name, 'Bola');
  assert.equal(data.message, 'Thank you');
  assert.equal(data.return_url, RETURN);
  assert.deepEqual(data.metadata, { order: 'A-1' });
  assert.equal(data.url, `${WEB}/test-checkout/${data.id}`);
  assert.equal(data.tip, null);
  const ttl = Date.parse(data.expires_at) - started;
  assert.ok(ttl > 3_590_000 && ttl < 3_610_000, String(ttl));
  assert.doesNotMatch(JSON.stringify(data), UUID);
  assert.deepEqual(await moneyCounts(), before);

  const read = await get(`/v1/checkouts/${data.id}`, key);
  assert.equal(read.status, 200);
  assert.deepEqual((await read.json()).data, data);
});

test('idempotency: required, replayed, and a conflict on another body', async () => {
  const { key } = await keyFor(ADA);
  await refused(
    await post('/v1/checkouts', key, checkoutBody(), { idem: null }),
    400,
    'IDEMPOTENCY_KEY_REQUIRED',
  );
  await refused(
    await post('/v1/checkouts', key, checkoutBody(), { idem: 'x'.repeat(256) }),
    400,
    'IDEMPOTENCY_KEY_REQUIRED',
  );
  const idem = randomUUID();
  const first = await post('/v1/checkouts', key, checkoutBody(), { idem });
  const again = await post('/v1/checkouts', key, checkoutBody(), { idem });
  assert.equal(first.status, 201);
  assert.equal(again.status, 201);
  assert.equal((await first.json()).data.id, (await again.json()).data.id);
  await refused(
    await post('/v1/checkouts', key, checkoutBody({ amount: '600000' }), {
      idem,
    }),
    409,
    'IDEMPOTENCY_CONFLICT',
  );
  // Two at once: one checkout.
  const idem2 = randomUUID();
  const [a, b] = await Promise.all([
    post('/v1/checkouts', key, checkoutBody(), { idem: idem2 }),
    post('/v1/checkouts', key, checkoutBody(), { idem: idem2 }),
  ]);
  assert.equal((await a.json()).data.id, (await b.json()).data.id);
});

test('refusals: another page, too little, a return URL not on the key, unknown fields', async () => {
  const { key } = await keyFor(ADA);
  await refused(
    await post('/v1/checkouts', key, checkoutBody({ page: 'tobi' })),
    403,
    'PAGE_NOT_YOURS',
  );
  await refused(
    await post('/v1/checkouts', key, checkoutBody({ page: 'nobody_here' })),
    404,
    'NOT_FOUND',
  );
  await refused(
    await post('/v1/checkouts', key, checkoutBody({ amount: '100' })),
    400,
    'AMOUNT_BELOW_MINIMUM',
  );
  for (const url of [`${RETURN}/`, `${SITE}/DONE`, 'https://evil.example/done'])
    await refused(
      await post('/v1/checkouts', key, checkoutBody({ return_url: url })),
      400,
      'RETURN_URL_NOT_ALLOWED',
    );
  const error = await refused(
    await post('/v1/checkouts', key, checkoutBody({ app_fee: '10' })),
    400,
    'VALIDATION_FAILED',
  );
  assert.ok(error.fields.length > 0);
  // A refused request stores nothing: the same key works once fixed.
  const idem = randomUUID();
  await post('/v1/checkouts', key, checkoutBody({ amount: '100' }), { idem });
  assert.equal(
    (await post('/v1/checkouts', key, checkoutBody(), { idem })).status,
    201,
  );
});

test('a publishable key makes checkouts from its origin and can’t read them', async () => {
  const { key } = await keyFor(ADA, {
    kind: 'publishable',
    allowedOrigins: [SITE],
  });
  const made = await post('/v1/checkouts', key, checkoutBody(), {
    headers: { origin: SITE },
  });
  assert.equal(made.status, 201);
  const { data } = await made.json();
  await refused(
    await get(`/v1/checkouts/${data.id}`, key, { origin: SITE }),
    403,
    'KEY_KIND_NOT_ALLOWED',
  );
  // The account's secret test key reads it.
  const secret = await keyFor(ADA);
  assert.equal((await get(`/v1/checkouts/${data.id}`, secret.key)).status, 200);
});

test('isolation: a live key or another account never reads a test checkout', async () => {
  const { key } = await keyFor(ADA);
  const { data } = await (
    await post('/v1/checkouts', key, checkoutBody())
  ).json();
  const live = await keyFor(ADA, { mode: 'live', returnUrls: [] });
  await refused(
    await get(`/v1/checkouts/${data.id}`, live.key),
    404,
    'NOT_FOUND',
  );
  // Step 3: a live key makes a live checkout, which the test key can't read either.
  const made = await post('/v1/checkouts', live.key, checkoutBody());
  assert.equal(made.status, 201);
  const liveCheckout = (await made.json()).data;
  assert.equal(liveCheckout.mode, 'live');
  await refused(
    await get(`/v1/checkouts/${liveCheckout.id}`, key),
    404,
    'NOT_FOUND',
  );
  const other = await freshUserWithKey();
  await refused(
    await get(`/v1/checkouts/${data.id}`, other.key),
    404,
    'NOT_FOUND',
  );
  await refused(await get('/v1/checkouts/chk_nope', key), 404, 'NOT_FOUND');
});

test('a checkout past its expiry reads expired', async () => {
  const { key } = await keyFor(ADA);
  const { data } = await (
    await post('/v1/checkouts', key, checkoutBody())
  ).json();
  await database.pool.query(
    `UPDATE dev_test_checkouts SET expires_at = now() - interval '1 second' WHERE public_id = $1`,
    [data.id],
  );
  const read = await (await get(`/v1/checkouts/${data.id}`, key)).json();
  assert.equal(read.data.status, 'expired');
  const events = await database.pool.query(
    'SELECT type FROM dev_test_events WHERE object_id = $1',
    [data.id],
  );
  assert.deepEqual(events.rows, [{ type: 'checkout.expired' }]);
});

test('GET /v1/pages in test mode: public details, open whatever the live state', async () => {
  const { key } = await keyFor(ADA);
  await setSwitch(database.pool, 'live_payments', false);
  const response = await get('/v1/pages/ada', key);
  assert.equal(response.status, 200);
  const { data } = await response.json();
  assert.equal(data.handle, 'ada');
  assert.equal(data.tipping_open, true);
  assert.ok(!('email' in data) && !('phone' in data));
  const live = await keyFor(ADA, { mode: 'live', returnUrls: [] });
  const liveData = (await (await get('/v1/pages/ada', live.key)).json()).data;
  assert.equal(liveData.tipping_open, false);
});

test('the sweep records checkout.expired with nobody reading', async () => {
  const { key } = await keyFor(ADA);
  const { data } = await (
    await post('/v1/checkouts', key, checkoutBody())
  ).json();
  await database.pool.query(
    `UPDATE dev_test_checkouts SET expires_at = now() - interval '1 second' WHERE public_id = $1`,
    [data.id],
  );
  const { TestModeSweepService } =
    await import('../../apps/api/dist/public/test-mode-sweep.service.js');
  await stack.app.get(TestModeSweepService).run(new Date());
  const row = await database.pool.query(
    'SELECT status FROM dev_test_checkouts WHERE public_id = $1',
    [data.id],
  );
  assert.equal(row.rows[0].status, 'expired');
});

test('each key may hold only its plan’s open checkouts', async () => {
  await database.pool.query(
    `INSERT INTO developer_limits (plan, name, value, reason) VALUES ('free', 'open_checkouts', 2, 'Test')`,
  );
  const { key } = await keyFor(ADA);
  assert.equal((await post('/v1/checkouts', key, checkoutBody())).status, 201);
  const second = await (
    await post('/v1/checkouts', key, checkoutBody())
  ).json();
  await refused(
    await post('/v1/checkouts', key, checkoutBody()),
    429,
    'TOO_MANY_OPEN_CHECKOUTS',
  );
  // Expired ones no longer count; another key has its own allowance.
  await database.pool.query(
    `UPDATE dev_test_checkouts SET expires_at = now() - interval '1 second' WHERE public_id = $1`,
    [second.data.id],
  );
  assert.equal((await post('/v1/checkouts', key, checkoutBody())).status, 201);
  const other = await keyFor(ADA);
  assert.equal(
    (await post('/v1/checkouts', other.key, checkoutBody())).status,
    201,
  );
});

test('a publishable key can’t claim a secret key’s Idempotency-Key', async () => {
  const publishable = await keyFor(ADA, {
    kind: 'publishable',
    allowedOrigins: [SITE],
  });
  const secret = await keyFor(ADA);
  const idem = randomUUID();
  const fromBrowser = await post(
    '/v1/checkouts',
    publishable.key,
    checkoutBody(),
    {
      idem,
      headers: { origin: SITE },
    },
  );
  const fromServer = await post(
    '/v1/checkouts',
    secret.key,
    checkoutBody({ amount: '600000' }),
    { idem },
  );
  assert.equal(fromBrowser.status, 201);
  assert.equal(fromServer.status, 201);
  assert.notEqual(
    (await fromBrowser.json()).data.id,
    (await fromServer.json()).data.id,
  );
});

test('the sweep never overlaps itself, nor another copy holding its lock', async () => {
  const { TestModeSweepService } =
    await import('../../apps/api/dist/public/test-mode-sweep.service.js');
  const sweep = stack.app.get(TestModeSweepService);
  const [a, b] = await Promise.all([
    sweep.run(new Date()),
    sweep.run(new Date()),
  ]);
  assert.deepEqual([a, b].sort(), [false, true]);
  const redis = new Redis(REDIS_URL);
  try {
    const lock = `${stack.prefix}:public:test-mode-sweep`;
    await redis.set(lock, 'another-copy', 'PX', 60_000);
    assert.equal(await sweep.run(new Date()), false);
    assert.equal(await redis.get(lock), 'another-copy');
    await redis.del(lock);
    assert.equal(await sweep.run(new Date()), true);
    assert.equal(await redis.get(lock), null);
  } finally {
    redis.disconnect();
  }
});
