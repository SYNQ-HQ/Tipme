import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import {
  createApiKey,
  developerLimits,
  developerPlanOf,
  findApiKeyByHash,
  hashApiKey,
  OperationError,
  ownPageOf,
  pageHandleExists,
  purgeApiRequestLog,
  recordApiRequest,
  revokeApiKey,
  touchApiKey,
} from '../../dist/index.js';
import { parseApiKey } from '@tipme/contracts';
import { ADA, useDatabase } from './helpers.mjs';

// Public developer API, step 1 (spec 2026-12-16-public-api-design, "Keys", "Limits by plan"): keys
// are kept only as a SHA-256 hash; the plan and limits read for a key's owner.

const rows = async (pool, text, values = []) =>
  (await pool.query(text, values)).rows;

const userOf = async (pool, profileId) =>
  (
    await rows(pool, 'SELECT user_id FROM profiles WHERE id = $1', [profileId])
  )[0].user_id;

const secret = (userId, extra = {}) => ({
  userId,
  name: 'Server',
  mode: 'live',
  kind: 'secret',
  scopes: ['pages:read'],
  ...extra,
});

test('a key is kept only as its hash, and the hash finds it', async (t) => {
  const database = await useDatabase(t);
  await database.fresh();
  const userId = await userOf(database.pool, ADA);
  const { key, id } = await createApiKey(database.db, secret(userId));
  assert.deepEqual(parseApiKey(key), {
    mode: 'live',
    kind: 'secret',
    last4: key.slice(-4),
  });
  assert.match(id, /^key_[0-9A-Za-z]{24}$/);
  const stored = await rows(database.pool, 'SELECT * FROM api_keys');
  assert.equal(stored.length, 1);
  assert.ok(!JSON.stringify(stored).includes(key.slice(11, 40)), 'no key text');
  assert.equal(stored[0].last4, key.slice(-4));

  const found = await findApiKeyByHash(database.db, hashApiKey(key));
  assert.equal(found.publicId, id);
  assert.equal(found.userId, userId);
  assert.equal(found.mode, 'live');
  assert.equal(found.kind, 'secret');
  assert.deepEqual(found.scopes, ['pages:read']);
  assert.equal(found.revokedAt, null);
  assert.equal(found.ownerActive, true);
  assert.equal(
    await findApiKeyByHash(database.db, hashApiKey(`${key}x`)),
    null,
  );
});

test('a revoked key and a deleted owner are reported', async (t) => {
  const database = await useDatabase(t);
  await database.fresh();
  const userId = await userOf(database.pool, ADA);
  const { key, id } = await createApiKey(database.db, secret(userId));
  assert.equal(await revokeApiKey(database.db, id, randomUUID()), false);
  assert.equal(await revokeApiKey(database.db, id, userId), true);
  assert.ok((await findApiKeyByHash(database.db, hashApiKey(key))).revokedAt);

  const other = await createApiKey(database.db, secret(userId));
  await database.pool.query(
    `UPDATE users SET deleted_at = now() WHERE id = $1`,
    [userId],
  );
  const found = await findApiKeyByHash(database.db, hashApiKey(other.key));
  assert.equal(found.ownerActive, false);
});

test('a publishable key may only read pages and make checkouts', async (t) => {
  const database = await useDatabase(t);
  await database.fresh();
  const userId = await userOf(database.pool, ADA);
  await assert.rejects(
    createApiKey(
      database.db,
      secret(userId, { kind: 'publishable', scopes: ['tips:read'] }),
    ),
    (error) =>
      error instanceof OperationError && error.code === 'INVALID_INPUT',
  );
  const { key } = await createApiKey(
    database.db,
    secret(userId, {
      kind: 'publishable',
      mode: 'test',
      allowedOrigins: ['https://example.com'],
    }),
  );
  assert.match(key, /^tm_test_pk_/);
  const found = await findApiKeyByHash(database.db, hashApiKey(key));
  assert.deepEqual(found.allowedOrigins, ['https://example.com']);
});

test('last use is written at most once a minute', async (t) => {
  const database = await useDatabase(t);
  await database.fresh();
  const userId = await userOf(database.pool, ADA);
  const { key } = await createApiKey(database.db, secret(userId));
  const { uuid } = await findApiKeyByHash(database.db, hashApiKey(key));
  const at = new Date('2026-12-16T10:00:00Z');
  await touchApiKey(database.db, uuid, at);
  await touchApiKey(database.db, uuid, new Date(at.getTime() + 30_000));
  const [{ last_used_at: first }] = await rows(
    database.pool,
    'SELECT last_used_at FROM api_keys',
  );
  assert.equal(first.toISOString(), at.toISOString());
  await touchApiKey(database.db, uuid, new Date(at.getTime() + 61_000));
  const [{ last_used_at: second }] = await rows(
    database.pool,
    'SELECT last_used_at FROM api_keys',
  );
  assert.equal(second.getTime(), at.getTime() + 61_000);
});

test('limits: a stored row wins, otherwise the plan default', async (t) => {
  const database = await useDatabase(t);
  await database.fresh();
  assert.deepEqual(await developerLimits(database.db, 'free'), {
    requests_per_minute: 60,
    requests_per_day: 5_000,
    open_checkouts: 100,
    checkouts_per_hour: 60,
    failed_payments_per_hour: 10,
    live_secret_keys: 2,
    webhook_endpoints: 1,
  });
  await database.pool.query(
    `INSERT INTO developer_limits (plan, name, value, reason)
     VALUES ('pro', 'requests_per_minute', 450, 'Test')`,
  );
  assert.deepEqual(await developerLimits(database.db, 'pro'), {
    requests_per_minute: 450,
    requests_per_day: 50_000,
    open_checkouts: 1_000,
    checkouts_per_hour: 600,
    failed_payments_per_hour: 25,
    live_secret_keys: 10,
    webhook_endpoints: 5,
  });
});

test('the plan is Business Pro for a Business Pro owner, else the page’s plan', async (t) => {
  const database = await useDatabase(t);
  await database.fresh();
  const userId = await userOf(database.pool, ADA);
  await database.pool.query(`UPDATE profiles SET plan = 'free' WHERE id = $1`, [
    ADA,
  ]);
  assert.equal(await developerPlanOf(database.db, userId), 'free');
  await database.pool.query(`UPDATE profiles SET plan = 'pro' WHERE id = $1`, [
    ADA,
  ]);
  assert.equal(await developerPlanOf(database.db, userId), 'pro');
  const business = randomUUID();
  await database.pool.query(
    `INSERT INTO businesses (id, slug, name, status, contact_name, contact_email, created_by, plan, verified_at)
     VALUES ($1, $2, 'Test Bar', 'verified', 'Ada', 'ada@example.com', $3, 'pro', now())`,
    [business, `bar-${business.slice(0, 8)}`, userId],
  );
  await database.pool.query(
    `INSERT INTO business_managers (id, business_id, user_id, role)
     VALUES ($1, $2, $3, 'owner')`,
    [randomUUID(), business, userId],
  );
  assert.equal(await developerPlanOf(database.db, userId), 'business_pro');
  const page = await ownPageOf(database.db, userId);
  assert.ok(page.handleLower.length > 0);
  assert.equal(await ownPageOf(database.db, randomUUID()), null);
});

test('the request log keeps 30 days: purge removes only older rows', async (t) => {
  const database = await useDatabase(t);
  await database.fresh();
  const userId = await userOf(database.pool, ADA);
  const { key } = await createApiKey(database.db, secret(userId));
  const { uuid } = await findApiKeyByHash(database.db, hashApiKey(key));
  const now = new Date();
  for (const at of [new Date(now.getTime() - 31 * 86_400_000), now])
    await recordApiRequest(database.db, {
      at,
      keyId: uuid,
      userId,
      mode: 'live',
      method: 'GET',
      route: '/v1/me',
      status: 200,
      requestId: 'req_test',
      durationMs: 3,
    });
  assert.equal(
    await purgeApiRequestLog(
      database.db,
      new Date(now.getTime() - 30 * 86_400_000),
    ),
    1,
  );
  assert.equal(await database.count('api_request_log'), 1);
});

// --- Review of #519 ---

test('a suspended page’s owner is not active', async (t) => {
  const database = await useDatabase(t);
  await database.fresh();
  const userId = await userOf(database.pool, ADA);
  const { key } = await createApiKey(database.db, secret(userId));
  await database.pool.query(
    `UPDATE profiles SET status = 'suspended', suspended_reason = 'Test' WHERE id = $1`,
    [ADA],
  );
  const found = await findApiKeyByHash(database.db, hashApiKey(key));
  assert.equal(found.ownerActive, false);
});

test('a suspended business gives no Business Pro limits', async (t) => {
  const database = await useDatabase(t);
  await database.fresh();
  const userId = await userOf(database.pool, ADA);
  await database.pool.query(`UPDATE profiles SET plan = 'free' WHERE id = $1`, [
    ADA,
  ]);
  const business = randomUUID();
  await database.pool.query(
    `INSERT INTO businesses (id, slug, name, status, contact_name, contact_email, created_by, plan,
                             verified_at, suspended_at, suspended_reason)
     VALUES ($1, $2, 'Test Bar', 'suspended', 'Ada', 'ada@example.com', $3, 'pro', now(), now(), 'Test')`,
    [business, `bar-${business.slice(0, 8)}`, userId],
  );
  await database.pool.query(
    `INSERT INTO business_managers (id, business_id, user_id, role)
     VALUES ($1, $2, $3, 'owner')`,
    [randomUUID(), business, userId],
  );
  assert.equal(await developerPlanOf(database.db, userId), 'free');
});

test('only a live, active page counts as taken by someone', async (t) => {
  const database = await useDatabase(t);
  await database.fresh();
  const [{ handle_lower: handle }] = await rows(
    database.pool,
    `UPDATE profiles SET page_state = 'live', status = 'active' WHERE id = $1 RETURNING handle_lower`,
    [ADA],
  );
  assert.equal(await pageHandleExists(database.db, handle), true);
  for (const set of [
    `page_state = 'not_live'`,
    `page_state = 'deleted'`,
    `page_state = 'live', status = 'suspended', suspended_reason = 'Test'`,
  ]) {
    await database.pool.query(`UPDATE profiles SET ${set} WHERE id = $1`, [
      ADA,
    ]);
    assert.equal(await pageHandleExists(database.db, handle), false, set);
  }
});

test('the purge keeps deleting in batches until the old rows are gone, within its time', async (t) => {
  const database = await useDatabase(t);
  await database.fresh();
  const userId = await userOf(database.pool, ADA);
  const { key } = await createApiKey(database.db, secret(userId));
  const { uuid } = await findApiKeyByHash(database.db, hashApiKey(key));
  const old = new Date(Date.now() - 31 * 86_400_000);
  const insert = (count) =>
    database.pool.query(
      `INSERT INTO api_request_log (at, key_id, user_id, mode, method, route, status, request_id, duration_ms)
       SELECT $1, $2, $3, 'live', 'GET', '/v1/me', 200, 'req_test', 1 FROM generate_series(1, $4)`,
      [old, uuid, userId, count],
    );
  const before = new Date(Date.now() - 30 * 86_400_000);
  await insert(12);
  assert.equal(await purgeApiRequestLog(database.db, before, { batch: 5 }), 12);
  assert.equal(await database.count('api_request_log'), 0);
  // Out of time: one batch, and the rest next run.
  await insert(12);
  assert.equal(
    await purgeApiRequestLog(database.db, before, { batch: 5, maxMs: 0 }),
    5,
  );
  assert.equal(await database.count('api_request_log'), 7);
});

test('live secret keys are capped by plan (Free 2); revoked, test and publishable keys don’t count', async (t) => {
  const database = await useDatabase(t);
  await database.fresh();
  const userId = await userOf(database.pool, ADA);
  const first = await createApiKey(database.db, secret(userId));
  await createApiKey(database.db, secret(userId));
  // Test and publishable keys are not live secret keys.
  await createApiKey(database.db, secret(userId, { mode: 'test' }));
  await createApiKey(
    database.db,
    secret(userId, {
      kind: 'publishable',
      allowedOrigins: ['https://shop.example.com'],
    }),
  );
  await assert.rejects(createApiKey(database.db, secret(userId)), (error) => {
    assert.ok(error instanceof OperationError);
    assert.equal(error.code, 'KEY_LIMIT_REACHED');
    return true;
  });
  // Revoking one frees its slot.
  assert.equal(await revokeApiKey(database.db, first.id, userId), true);
  await createApiKey(database.db, secret(userId));
  await assert.rejects(createApiKey(database.db, secret(userId)), {
    code: 'KEY_LIMIT_REACHED',
  });
  // Admin-settable: a stored limit wins.
  await database.pool.query(
    `INSERT INTO developer_limits (plan, name, value, reason) VALUES ('free', 'live_secret_keys', 3, 'Test')`,
  );
  await createApiKey(database.db, secret(userId));
  const live = await rows(
    database.pool,
    `SELECT count(*)::int AS n FROM api_keys WHERE user_id = $1 AND mode = 'live' AND kind = 'secret' AND revoked_at IS NULL`,
    [userId],
  );
  assert.equal(live[0].n, 3);
});

test('two live secret keys made at once can’t both take the last slot', async (t) => {
  const database = await useDatabase(t);
  await database.fresh();
  const userId = await userOf(database.pool, ADA);
  await createApiKey(database.db, secret(userId));
  const results = await Promise.allSettled([
    createApiKey(database.db, secret(userId)),
    createApiKey(database.db, secret(userId)),
  ]);
  assert.deepEqual(results.map((r) => r.status).sort(), [
    'fulfilled',
    'rejected',
  ]);
  assert.equal(
    results.find((r) => r.status === 'rejected').reason.code,
    'KEY_LIMIT_REACHED',
  );
});
