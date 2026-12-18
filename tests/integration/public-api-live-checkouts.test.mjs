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
  revokeAllApiKeys,
  setSwitch,
  startPublicStack,
  WEB,
} from './helpers.mjs';

// Public developer API step 3 (spec 2026-12-16-public-api-design, "Checkouts: hosted pending
// checkout"): live keys make and read live pending checkouts. Making one holds no quote, intent or
// money; the supporter's Pay on TipMe's page does that (hosted-checkout.test.mjs). No payment partner.

const [ADA] = DEMO_PROFILES;
const RETURN = 'https://shop.example.com/done';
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
  // A new live key inherits the account's running card-testing pause (re-review 2 of #542): each
  // test starts with none.
  await database.pool.query('UPDATE api_keys SET paused_until = NULL');
  await setSwitch(database.pool, 'developer_api', true);
  await setSwitch(database.pool, 'developer_test_mode', true);
  await setSwitch(database.pool, 'live_payments', true);
});
afterEach(() => database.pool.query('DELETE FROM developer_limits'));

const keyFor = (profile, extra = {}) =>
  createApiKey(database.db, {
    userId: profile.userId,
    name: 'Live server',
    mode: 'live',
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
  'payment_intents',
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

test('POST /v1/checkouts with a live key makes a hosted pending checkout and touches no money', async () => {
  const { key } = await keyFor(ADA);
  const before = await moneyCounts();
  const started = Date.now();
  const response = await post(
    '/v1/checkouts',
    key,
    checkoutBody({
      supporter_name: 'Bola',
      message: 'For the stream',
      return_url: RETURN,
      metadata: { order: 'A-1' },
    }),
  );
  assert.equal(response.status, 201);
  const text = await response.text();
  assert.doesNotMatch(text, UUID);
  assert.doesNotMatch(text, /email|phone/);
  const { data } = JSON.parse(text);
  assert.match(data.id, /^chk_[0-9A-Za-z]{24}$/);
  assert.equal(data.mode, 'live');
  assert.equal(data.status, 'pending');
  assert.equal(data.page, 'ada');
  assert.equal(data.amount, '500000');
  assert.equal(data.supporter_name, 'Bola');
  assert.equal(data.message, 'For the stream');
  assert.equal(data.return_url, RETURN);
  assert.deepEqual(data.metadata, { order: 'A-1' });
  assert.equal(data.url, `${WEB}/checkout/${data.id}`);
  assert.equal(data.tip, null);
  const ttl = new Date(data.expires_at).getTime() - started;
  assert.ok(ttl > 3_590_000 && ttl <= 3_600_000 + 5_000, String(ttl));
  assert.deepEqual(await moneyCounts(), before);
  // Never in a test table.
  const testRows = await database.pool.query(
    'SELECT count(*)::int AS n FROM dev_test_checkouts WHERE public_id = $1',
    [data.id],
  );
  assert.equal(testRows.rows[0].n, 0);

  const read = await get(`/v1/checkouts/${data.id}`, key);
  assert.equal(read.status, 200);
  assert.deepEqual((await read.json()).data, data);
});

test('the live side has its own switch', async () => {
  const { key } = await keyFor(ADA);
  await setSwitch(database.pool, 'developer_api', false);
  await refused(
    await post('/v1/checkouts', key, checkoutBody()),
    503,
    'API_CLOSED',
  );
});

test('idempotency per key: replayed, and a conflict on another body', async () => {
  const { key } = await keyFor(ADA);
  await refused(
    await post('/v1/checkouts', key, checkoutBody(), { idem: null }),
    400,
    'IDEMPOTENCY_KEY_REQUIRED',
  );
  const idem = randomUUID();
  const first = await post('/v1/checkouts', key, checkoutBody(), { idem });
  const again = await post('/v1/checkouts', key, checkoutBody(), { idem });
  assert.equal(first.status, 201);
  assert.equal(again.status, 201);
  assert.equal(again.headers.get('idempotent-replayed'), 'true');
  assert.equal((await first.json()).data.id, (await again.json()).data.id);
  await refused(
    await post('/v1/checkouts', key, checkoutBody({ amount: '600000' }), {
      idem,
    }),
    409,
    'IDEMPOTENCY_CONFLICT',
  );
});

test('refusals: another page, too little, a return URL not on the key', async () => {
  const { key } = await keyFor(ADA);
  await refused(
    await post('/v1/checkouts', key, checkoutBody({ page: 'tobi' })),
    403,
    'PAGE_NOT_YOURS',
  );
  await refused(
    await post('/v1/checkouts', key, checkoutBody({ amount: '1' })),
    400,
    'AMOUNT_BELOW_MINIMUM',
  );
  await refused(
    await post(
      '/v1/checkouts',
      key,
      checkoutBody({ return_url: `${RETURN}/` }),
    ),
    400,
    'RETURN_URL_NOT_ALLOWED',
  );
  // http://localhost is for test keys only: it can't be registered on a live key at all.
  await assert.rejects(
    keyFor(ADA, { returnUrls: ['http://localhost:3000/back'] }),
  );
});

test('isolation: test keys never read live checkouts, other accounts never read them', async () => {
  const { key } = await keyFor(ADA);
  const { data } = await (
    await post('/v1/checkouts', key, checkoutBody())
  ).json();
  const test = await keyFor(ADA, { mode: 'test' });
  await refused(
    await get(`/v1/checkouts/${data.id}`, test.key),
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

test('each key may hold only its plan’s open checkouts', async () => {
  await database.pool.query(
    `INSERT INTO developer_limits (plan, name, value, reason) VALUES ('free', 'open_checkouts', 2, 'Test')`,
  );
  await database.pool.query(`UPDATE profiles SET plan = 'free' WHERE id = $1`, [
    ADA.id,
  ]);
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
  await database.pool.query(
    `UPDATE api_checkouts SET expires_at = now() - interval '1 second' WHERE public_id = $1`,
    [second.data.id],
  );
  assert.equal((await post('/v1/checkouts', key, checkoutBody())).status, 201);
});

test('an account may make only its plan’s checkouts an hour, whichever of its keys makes them', async () => {
  // The spec's "Checkouts created per hour (live)" row is per account (step 6a, review of #542):
  // earlier tests' checkouts this hour count too, so the limit is set two above them.
  const [{ n }] = (
    await database.pool.query(
      `SELECT count(*)::int AS n FROM api_checkouts
        WHERE user_id = $1 AND created_at >= now() - interval '1 hour'`,
      [ADA.userId],
    )
  ).rows;
  await database.pool.query(
    `INSERT INTO developer_limits (plan, name, value, reason) VALUES ('free', 'checkouts_per_hour', $1, 'Test'),
       ('pro', 'checkouts_per_hour', $1, 'Test')`,
    [n + 2],
  );
  const { key } = await keyFor(ADA);
  const { key: other } = await keyFor(ADA);
  assert.equal((await post('/v1/checkouts', key, checkoutBody())).status, 201);
  assert.equal(
    (await post('/v1/checkouts', other, checkoutBody())).status,
    201,
  );
  for (const each of [key, other]) {
    const response = await post('/v1/checkouts', each, checkoutBody());
    await refused(response, 429, 'RATE_LIMITED');
    const wait = Number(response.headers.get('retry-after'));
    assert.ok(wait > 0 && wait <= 3_600, String(wait));
  }
});

test('a key paused for card testing makes no checkouts but still reads', async () => {
  const { key } = await keyFor(ADA);
  const { data } = await (
    await post('/v1/checkouts', key, checkoutBody())
  ).json();
  await database.pool.query(
    `UPDATE api_keys SET paused_until = now() + interval '1 hour' WHERE user_id = $1 AND mode = 'live'`,
    [ADA.userId],
  );
  await refused(
    await post('/v1/checkouts', key, checkoutBody()),
    403,
    'KEY_PAUSED',
  );
  assert.equal((await get(`/v1/checkouts/${data.id}`, key)).status, 200);
});

test('a live checkout past its expiry reads expired; the sweep records it with nobody reading', async () => {
  const { key } = await keyFor(ADA);
  const made = async () =>
    (await (await post('/v1/checkouts', key, checkoutBody())).json()).data;
  const read = await made();
  const swept = await made();
  await database.pool.query(
    `UPDATE api_checkouts SET expires_at = now() - interval '1 second' WHERE public_id = ANY($1)`,
    [[read.id, swept.id]],
  );
  assert.equal(
    (await (await get(`/v1/checkouts/${read.id}`, key)).json()).data.status,
    'expired',
  );
  const { TestModeSweepService } =
    await import('../../apps/api/dist/public/test-mode-sweep.service.js');
  assert.equal(await stack.app.get(TestModeSweepService).run(new Date()), true);
  const rows = await database.pool.query(
    `SELECT c.public_id, c.status, e.type FROM api_checkouts c
       LEFT JOIN api_events e ON e.checkout_id = c.id
      WHERE c.public_id = ANY($1) ORDER BY c.public_id`,
    [[read.id, swept.id]],
  );
  assert.deepEqual(
    rows.rows.map((r) => [r.status, r.type]),
    [
      ['expired', 'checkout.expired'],
      ['expired', 'checkout.expired'],
    ],
  );
});

test('a publishable live key makes checkouts from its origin', async () => {
  const SITE = 'https://shop.example.com';
  const { key } = await keyFor(ADA, {
    kind: 'publishable',
    scopes: ['checkouts:write'],
    allowedOrigins: [SITE],
  });
  const response = await post('/v1/checkouts', key, checkoutBody(), {
    headers: { origin: SITE },
  });
  assert.equal(response.status, 201);
  const { data } = await response.json();
  await refused(
    await get(`/v1/checkouts/${data.id}`, key, { origin: SITE }),
    403,
    'KEY_KIND_NOT_ALLOWED',
  );
});
