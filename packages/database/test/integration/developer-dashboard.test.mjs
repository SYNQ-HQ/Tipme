import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  apiRequestSummary,
  createApiCheckout,
  createApiKey,
  createTestCheckout,
  decideTestCheckout,
  developerOverview,
  developerUsageCounts,
  findApiKeyByHash,
  hashApiKey,
  listApiRequests,
  recordApiRequest,
  requestLogWindowStart,
  revokeApiKey,
  testCheckoutPage,
  touchApiKey,
} from '../../dist/index.js';
import { ADA, TOBI, useDatabase } from './helpers.mjs';

// Public API step 6a: the developer dashboard's reads (boards D1, D4, D5).

const DAY = 86_400_000;
const OPEN = { test: true, live: false };

const userOf = async (pool, profileId) =>
  (await pool.query('SELECT user_id FROM profiles WHERE id = $1', [profileId]))
    .rows[0].user_id;

async function keyFor(db, userId, extra = {}) {
  const { key, id } = await createApiKey(db, {
    userId,
    name: 'Server',
    mode: 'test',
    kind: 'secret',
    scopes: ['pages:read', 'checkouts:write'],
    ...extra,
  });
  return { ...(await findApiKeyByHash(db, hashApiKey(key))), id };
}

const call = (key, at, extra = {}) => ({
  at,
  keyId: key.uuid,
  userId: key.userId,
  mode: key.mode,
  method: 'GET',
  route: '/v1/me',
  status: 200,
  requestId: `req_${String(at.getTime()).padStart(24, '0')}`,
  durationMs: 12,
  ...extra,
});

test('the getting-started steps tick themselves from real data', async (t) => {
  const database = await useDatabase(t);
  await database.fresh();
  const { db, pool } = database;
  const userId = await userOf(pool, ADA);
  const none = await developerOverview(db, userId, OPEN);
  assert.deepEqual(none, {
    modes: OPEN,
    steps: {
      testKey: false,
      testCall: false,
      testCheckoutPaid: false,
      testEndpoint: false,
      liveKey: false,
    },
  });
  const key = await keyFor(db, userId);
  assert.equal((await developerOverview(db, userId, OPEN)).steps.testKey, true);
  await touchApiKey(db, key.uuid, new Date());
  const page = await testCheckoutPage(db, userId, 'ada');
  const made = await createTestCheckout(db, {
    userId,
    keyUuid: key.uuid,
    profileId: page.profileId,
    amountMinor: 500_000n,
    supporterName: null,
    message: null,
    returnUrl: null,
    metadata: {},
    now: new Date(),
  });
  await decideTestCheckout(db, made.publicId, 'pay');
  await pool.query(
    `INSERT INTO webhook_endpoints (id, public_id, user_id, mode, url, events, secret_sealed)
     VALUES (gen_random_uuid(), 'we_aaaaaaaaaaaaaaaaaaaaaaaa', $1, 'test', 'https://93.184.215.14/x', '{*}', 'sealed')`,
    [userId],
  );
  const live = await keyFor(db, userId, { mode: 'live' });
  assert.deepEqual((await developerOverview(db, userId, OPEN)).steps, {
    testKey: true,
    testCall: true,
    testCheckoutPaid: true,
    testEndpoint: true,
    liveKey: true,
  });
  await revokeApiKey(db, live.id, userId);
  assert.equal(
    (await developerOverview(db, userId, OPEN)).steps.liveKey,
    false,
  );
  // Another account's data ticks nothing here.
  const tobi = await userOf(pool, TOBI);
  assert.equal((await developerOverview(db, tobi, OPEN)).steps.testKey, false);
});

test('today starts at midnight Lagos time (UTC+1)', () => {
  assert.equal(
    requestLogWindowStart(
      'today',
      new Date('2026-12-18T10:00:00Z'),
    ).toISOString(),
    '2026-12-17T23:00:00.000Z',
  );
  assert.equal(
    requestLogWindowStart(
      'today',
      new Date('2026-12-18T23:30:00Z'),
    ).toISOString(),
    '2026-12-18T23:00:00.000Z',
  );
  const now = new Date('2026-12-18T10:00:00Z');
  assert.equal(
    requestLogWindowStart('7d', now).getTime(),
    now.getTime() - 7 * DAY,
  );
});

test('the request log is the account’s own mode, newest first, paged and filtered', async (t) => {
  const database = await useDatabase(t);
  await database.fresh();
  const { db, pool } = database;
  const userId = await userOf(pool, ADA);
  const key = await keyFor(db, userId);
  const other = await keyFor(db, userId, {
    kind: 'publishable',
    name: 'Button',
    allowedOrigins: ['https://shop.example.com'],
  });
  const live = await keyFor(db, userId, { mode: 'live' });
  const tobiKey = await keyFor(db, await userOf(pool, TOBI));
  const now = new Date();
  const ago = (ms) => new Date(now.getTime() - ms);
  // Written oldest first, as the public app writes each row when its answer is sent.
  await recordApiRequest(db, call(key, ago(10 * DAY)));
  await recordApiRequest(db, call(key, ago(3000), { status: 500 }));
  await recordApiRequest(
    db,
    call(other, ago(2000), { route: '/v1/pages/:handle', status: 403 }),
  );
  await recordApiRequest(db, call(key, ago(1000)));
  await recordApiRequest(db, call(live, ago(1000)));
  await recordApiRequest(db, call(tobiKey, ago(1000)));
  const base = { mode: 'test', window: '7d', limit: 2 };
  const first = await listApiRequests(db, userId, base, now);
  assert.equal(first.requests.length, 2);
  assert.deepEqual(
    first.requests.map((r) => r.status),
    [200, 403],
  );
  assert.deepEqual(first.requests[1].key, {
    id: other.id,
    name: 'Button',
    kind: 'publishable',
    last4: other.last4,
  });
  assert.ok(first.nextCursor);
  const second = await listApiRequests(
    db,
    userId,
    { ...base, cursor: first.nextCursor },
    now,
  );
  assert.deepEqual(
    second.requests.map((r) => r.status),
    [500],
  );
  assert.equal(second.nextCursor, null);
  const pick = (filters) =>
    listApiRequests(db, userId, { ...base, limit: 50, ...filters }, now).then(
      (page) => page.requests.length,
    );
  assert.equal(await pick({ window: '30d' }), 4);
  assert.equal(await pick({ status: '4xx' }), 1);
  assert.equal(await pick({ status: '5xx' }), 1);
  assert.equal(await pick({ key: other.id }), 1);
  assert.equal(await pick({ key: tobiKey.id }), 0, 'another account’s key');
  assert.equal(await pick({ route: '/v1/pages/:handle' }), 1);
  assert.equal(await pick({ requestId: call(key, ago(1000)).requestId }), 1);
  assert.equal(await pick({ mode: 'live' }), 1);
  assert.deepEqual(await apiRequestSummary(db, userId, 'test', now), {
    calls: 4,
    refused: 1,
    errors: 1,
  });
  const text = JSON.stringify(first);
  assert.doesNotMatch(
    text,
    /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/,
  );
});

test('usage counts: live secret keys, endpoints, the busiest key’s hour, this month', async (t) => {
  const database = await useDatabase(t);
  await database.fresh();
  const { db, pool } = database;
  const userId = await userOf(pool, ADA);
  const a = await keyFor(db, userId, { mode: 'live' });
  const b = await keyFor(db, userId, { mode: 'live' });
  const page = (
    await pool.query('SELECT id FROM profiles WHERE id = $1', [ADA])
  ).rows[0];
  const now = new Date();
  for (const [key, n] of [
    [a, 3],
    [b, 1],
  ])
    for (let i = 0; i < n; i++)
      await createApiCheckout(db, {
        userId,
        keyUuid: key.uuid,
        profileId: page.id,
        amountMinor: 500_000n,
        supporterName: null,
        message: null,
        returnUrl: null,
        metadata: {},
        now,
      });
  await recordApiRequest(db, call(a, now));
  await recordApiRequest(db, call(a, now, { status: 429 }));
  const counts = await developerUsageCounts(db, userId, 'live', now);
  assert.deepEqual(counts, {
    liveSecretKeys: 2,
    webhookEndpoints: 0,
    busiestKeyCheckoutsThisHour: 3,
    monthCalls: 2,
  });
  const test = await developerUsageCounts(db, userId, 'test', now);
  assert.equal(test.busiestKeyCheckoutsThisHour, 0);
  assert.equal(test.monthCalls, 0);
});
