import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import {
  createApiKey,
  developerLimits,
  developerPlanOf,
  findApiKeyByHash,
  findOwnApiKey,
  hashApiKey,
  listApiKeys,
  liveKeysHeld,
  liveSecretKeysHeld,
  mailSealing,
  OperationError,
  queueSecretKeyInBrowserMail,
  requestDeveloperLiveKeyCode,
  rollApiKey,
  apiCheckoutKeyRevoked,
  hasLiveApiKey,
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
    live_publishable_keys: 2,
    webhook_endpoints: 1,
    oauth_apps: 1,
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
    live_publishable_keys: 10,
    webhook_endpoints: 5,
    oauth_apps: 5,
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

// Step 6a: the dashboard's list, roll (24 hours or now), the live key code and the browser email.

const HOUR = 3_600_000;

test('the list is one mode’s keys, newest first, with no key text or hash', async (t) => {
  const database = await useDatabase(t);
  await database.fresh();
  const userId = await userOf(database.pool, ADA);
  const first = await createApiKey(
    database.db,
    secret(userId, { mode: 'test' }),
  );
  const second = await createApiKey(
    database.db,
    secret(userId, { mode: 'test', name: 'Second' }),
  );
  await createApiKey(database.db, secret(userId));
  await revokeApiKey(database.db, first.id, userId);
  const listed = await listApiKeys(database.db, userId, 'test');
  assert.deepEqual(
    listed.map((k) => [k.id, k.status]),
    [
      [second.id, 'active'],
      [first.id, 'revoked'],
    ],
  );
  // Every working key is listed first, however many revoked keys are newer (review of #542, M2).
  for (let i = 0; i < 4; i++) {
    const made = await createApiKey(
      database.db,
      secret(userId, { mode: 'test', name: `Gone ${i}` }),
    );
    await revokeApiKey(database.db, made.id, userId);
  }
  const capped = await listApiKeys(database.db, userId, 'test', {
    revokedLimit: 2,
  });
  // The working list has a ceiling too (500 by default; re-review m2), newest first.
  const third = await createApiKey(
    database.db,
    secret(userId, { mode: 'test', name: 'Third' }),
  );
  assert.deepEqual(
    (
      await listApiKeys(database.db, userId, 'test', {
        workingLimit: 1,
        revokedLimit: 0,
      })
    ).map((k) => k.id),
    [third.id],
  );
  assert.deepEqual(
    capped.map((k) => [k.name, k.status]),
    [
      ['Second', 'active'],
      ['Gone 3', 'revoked'],
      ['Gone 2', 'revoked'],
    ],
  );
  assert.equal(listed[0].prefix, 'tm_test_sk_');
  assert.equal(listed[0].last4, second.key.slice(-4));
  const text = JSON.stringify(listed);
  assert.ok(!text.includes(second.key.slice(11, 40)));
  assert.doesNotMatch(text, /secretHash|secret_hash|uuid/);
  assert.equal(await findOwnApiKey(database.db, randomUUID(), second.id), null);
});

test('a roll makes a new key like the old; the old works 24 hours, then answers as ended', async (t) => {
  const database = await useDatabase(t);
  await database.fresh();
  const userId = await userOf(database.pool, ADA);
  const old = await createApiKey(
    database.db,
    secret(userId, {
      mode: 'test',
      kind: 'publishable',
      scopes: ['pages:read', 'checkouts:write'],
      allowedOrigins: ['https://shop.example.com'],
      returnUrls: ['https://shop.example.com/thanks'],
    }),
  );
  const paused = new Date(Date.now() + 5 * HOUR);
  await database.pool.query(
    'UPDATE api_keys SET paused_until = $1 WHERE public_id = $2',
    [paused, old.id],
  );
  const now = new Date();
  const rolled = await rollApiKey(database.db, {
    userId,
    publicId: old.id,
    old: 'keep_24h',
    now,
  });
  assert.notEqual(rolled.created.id, old.id);
  assert.deepEqual(
    {
      name: rolled.created.name,
      kind: rolled.created.kind,
      scopes: rolled.created.scopes,
      origins: rolled.created.allowedOrigins,
      returns: rolled.created.returnUrls,
      paused: rolled.created.pausedUntil,
    },
    {
      name: 'Server',
      kind: 'publishable',
      scopes: ['pages:read', 'checkouts:write'],
      origins: ['https://shop.example.com'],
      returns: ['https://shop.example.com/thanks'],
      paused: paused.toISOString(),
    },
  );
  assert.equal(rolled.previous.status, 'expiring');
  assert.equal(
    rolled.previous.expiresAt,
    new Date(now.getTime() + 24 * HOUR).toISOString(),
  );
  const found = await findApiKeyByHash(database.db, hashApiKey(old.key));
  assert.equal(found.expiresAt.getTime(), now.getTime() + 24 * HOUR);
  assert.ok(await findApiKeyByHash(database.db, hashApiKey(rolled.key)));
  // After the 24 hours: shown as revoked at its end, and its checkouts take no Pay.
  const later = new Date(now.getTime() + 25 * HOUR);
  const [shown] = (
    await listApiKeys(database.db, userId, 'test', { now: later })
  ).filter((k) => k.id === old.id);
  assert.equal(shown.status, 'revoked');
  assert.equal(shown.revokedAt, rolled.previous.expiresAt);
  assert.equal(
    await apiCheckoutKeyRevoked(database.db, found.uuid, now),
    false,
  );
  assert.equal(
    await apiCheckoutKeyRevoked(database.db, found.uuid, later),
    true,
  );
  // An expiring key can't be rolled again, but can be revoked now.
  await assert.rejects(
    rollApiKey(database.db, { userId, publicId: old.id, old: 'keep_24h' }),
    (e) => e instanceof OperationError && e.code === 'API_KEY_NOT_FOUND',
  );
  assert.equal(await revokeApiKey(database.db, old.id, userId), true);
});

test('a roll that stops the old key revokes it now; only the owner’s working key rolls', async (t) => {
  const database = await useDatabase(t);
  await database.fresh();
  const userId = await userOf(database.pool, ADA);
  const old = await createApiKey(database.db, secret(userId));
  await assert.rejects(
    rollApiKey(database.db, {
      userId: randomUUID(),
      publicId: old.id,
      old: 'stop_now',
    }),
    (e) => e.code === 'API_KEY_NOT_FOUND',
  );
  const rolled = await rollApiKey(database.db, {
    userId,
    publicId: old.id,
    old: 'stop_now',
  });
  assert.equal(rolled.previous.status, 'revoked');
  assert.ok(
    (await findApiKeyByHash(database.db, hashApiKey(old.key))).revokedAt,
  );
  await assert.rejects(
    rollApiKey(database.db, { userId, publicId: old.id, old: 'stop_now' }),
    (e) => e.code === 'API_KEY_NOT_FOUND',
  );
});

test('at the Free limit a roll still works; an expiring key doesn’t count, and live events stop with it', async (t) => {
  const database = await useDatabase(t);
  await database.fresh();
  const userId = await userOf(database.pool, ADA);
  const a = await createApiKey(database.db, secret(userId));
  await createApiKey(database.db, secret(userId));
  await assert.rejects(
    createApiKey(database.db, secret(userId)),
    (e) => e.code === 'KEY_LIMIT_REACHED',
  );
  const now = new Date();
  await rollApiKey(database.db, {
    userId,
    publicId: a.id,
    old: 'keep_24h',
    now,
  });
  assert.equal(await liveSecretKeysHeld(database.db, userId), 2);
  await assert.rejects(
    createApiKey(database.db, secret(userId)),
    (e) => e.code === 'KEY_LIMIT_REACHED',
  );
  // Only an expired key left: no live key is held.
  await database.pool.query(
    `UPDATE api_keys SET revoked_at = now() WHERE user_id = $1 AND expires_at IS NULL`,
    [userId],
  );
  assert.equal(await hasLiveApiKey(database.db, userId, now), true);
  assert.equal(
    await hasLiveApiKey(
      database.db,
      userId,
      new Date(now.getTime() + 25 * HOUR),
    ),
    false,
  );
});

const SECRET = 'integration-auth-code-secret-at-least-32-chars';
const sealing = mailSealing(Buffer.alloc(32, 7));

test('a live key code goes to the verified address and works once, for this purpose only', async (t) => {
  const database = await useDatabase(t);
  await database.fresh();
  const userId = await userOf(database.pool, ADA);
  assert.deepEqual(
    await requestDeveloperLiveKeyCode(database.db, sealing, {
      userId,
      secret: SECRET,
    }),
    { status: 'no_email' },
  );
  await database.pool.query(
    `UPDATE users SET email = 'ada@example.com', email_verified_at = now() WHERE id = $1`,
    [userId],
  );
  assert.deepEqual(
    await requestDeveloperLiveKeyCode(database.db, sealing, {
      userId,
      secret: SECRET,
    }),
    { status: 'sent' },
  );
  const [mail] = await rows(
    database.pool,
    `SELECT type, category FROM mail_messages WHERE type = 'developer_live_key_code'`,
  );
  assert.equal(mail.category, 'security');
  const [code] = await rows(database.pool, 'SELECT purpose FROM email_codes');
  assert.equal(code.purpose, 'developer_live_key');
  await assert.rejects(
    createApiKey(database.db, {
      ...secret(userId),
      confirm: { code: '000000', secret: SECRET, sealing },
    }),
    (e) => e.code === 'CODE_INVALID',
  );
});

test('a secret key used from a browser queues one email a day to its owner, naming no key', async (t) => {
  const database = await useDatabase(t);
  await database.fresh();
  const userId = await userOf(database.pool, ADA);
  const made = await createApiKey(
    database.db,
    secret(userId, { name: 'Shop server' }),
  );
  const { uuid } = await findApiKeyByHash(database.db, hashApiKey(made.key));
  assert.equal(
    await queueSecretKeyInBrowserMail(database.db, sealing, { keyUuid: uuid }),
    false,
    'no verified address: nothing queued',
  );
  await database.pool.query(
    `UPDATE users SET email = 'ada@example.com', email_verified_at = now() WHERE id = $1`,
    [userId],
  );
  const now = new Date('2026-12-18T10:00:00Z');
  for (const at of [now, new Date('2026-12-18T22:00:00Z')])
    assert.equal(
      await queueSecretKeyInBrowserMail(database.db, sealing, {
        keyUuid: uuid,
        now: at,
      }),
      true,
    );
  await queueSecretKeyInBrowserMail(database.db, sealing, {
    keyUuid: uuid,
    now: new Date('2026-12-19T09:00:00Z'),
  });
  const mails = await rows(
    database.pool,
    `SELECT dedupe_key FROM mail_messages WHERE type = 'api_key_used_in_browser' ORDER BY dedupe_key`,
  );
  assert.equal(mails.length, 2, 'one a day');
  assert.ok(!JSON.stringify(mails).includes(made.key.slice(11, 40)));
});

test('one expiring key per mode and kind: a second 24-hour roll is refused, so rolls never multiply keys', async (t) => {
  const database = await useDatabase(t);
  await database.fresh();
  const userId = await userOf(database.pool, ADA);
  const a = await createApiKey(database.db, secret(userId));
  const b = await createApiKey(database.db, secret(userId));
  const now = new Date();
  const first = await rollApiKey(database.db, {
    userId,
    publicId: b.id,
    old: 'keep_24h',
    now,
  });
  const [chained] = await rows(
    database.pool,
    `SELECT n.rolled_from = o.id AS ok FROM api_keys n, api_keys o
      WHERE n.public_id = $1 AND o.public_id = $2`,
    [first.created.id, b.id],
  );
  assert.equal(chained.ok, true, 'the new key records the key it replaced');
  for (const publicId of [first.created.id, a.id])
    await assert.rejects(
      rollApiKey(database.db, { userId, publicId, old: 'keep_24h', now }),
      (e) => e instanceof OperationError && e.code === 'API_KEY_ROLL_RUNNING',
    );
  // Another kind or mode has its own one.
  const pub = await createApiKey(
    database.db,
    secret(userId, {
      kind: 'publishable',
      allowedOrigins: ['https://shop.example.com'],
    }),
  );
  await rollApiKey(database.db, {
    userId,
    publicId: pub.id,
    old: 'keep_24h',
    now,
  });
  // The abuse in the review (about 73 working live secret keys on Free in a day): every 24-hour roll
  // after the first is refused, and a stop-now roll adds no key.
  let latest = first.created.id;
  for (let i = 0; i < 72; i++) {
    const at = new Date(now.getTime() + i * 20 * 60_000);
    let rolled;
    try {
      rolled = await rollApiKey(database.db, {
        userId,
        publicId: latest,
        old: 'keep_24h',
        now: at,
      });
    } catch (e) {
      assert.equal(e.code, 'API_KEY_ROLL_RUNNING');
      rolled = await rollApiKey(database.db, {
        userId,
        publicId: latest,
        old: 'stop_now',
        now: at,
      });
    }
    latest = rolled.created.id;
    const [{ n }] = await rows(
      database.pool,
      `SELECT count(*)::int AS n FROM api_keys
        WHERE user_id = $1 AND mode = 'live' AND kind = 'secret'
          AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > $2)`,
      [userId, at],
    );
    assert.ok(n <= 3, `at most the Free cap plus one rolling key (${n})`);
  }
  // Once the running one has ended, a 24-hour roll works again.
  await rollApiKey(database.db, {
    userId,
    publicId: latest,
    old: 'keep_24h',
    now: new Date(now.getTime() + 25 * HOUR),
  });
});

test('live publishable keys are capped by plan like secret keys, and counted apart from them', async (t) => {
  const database = await useDatabase(t);
  await database.fresh();
  const userId = await userOf(database.pool, ADA);
  const pub = (extra = {}) =>
    secret(userId, {
      name: 'Button',
      kind: 'publishable',
      scopes: ['pages:read', 'checkouts:write'],
      allowedOrigins: ['https://shop.example.com'],
      ...extra,
    });
  await createApiKey(database.db, pub());
  await createApiKey(database.db, pub());
  await assert.rejects(
    createApiKey(database.db, pub()),
    (e) => e.code === 'KEY_LIMIT_REACHED',
  );
  // Secret keys and test keys still fit.
  await createApiKey(database.db, secret(userId));
  await createApiKey(database.db, secret(userId));
  await createApiKey(database.db, pub({ mode: 'test' }));
  assert.equal(await liveKeysHeld(database.db, userId, 'publishable'), 2);
  assert.equal(await liveKeysHeld(database.db, userId, 'secret'), 2);
  const limits = await developerLimits(database.db, 'business_pro');
  assert.equal(limits.live_publishable_keys, 20);
  assert.equal(
    (await developerLimits(database.db, 'pro')).live_publishable_keys,
    10,
  );
  await database.pool.query(
    `INSERT INTO developer_limits (plan, name, value, reason) VALUES ('free', 'live_publishable_keys', 3, 'Test')`,
  );
  await createApiKey(database.db, pub());
});

/** Replaces the newest live key code's hash so the test knows the code. */
async function knownLiveKeyCode(pool, email, code = '123456') {
  await pool.query(
    `UPDATE email_codes SET code_hmac = $1
      WHERE id = (SELECT id FROM email_codes WHERE purpose = 'developer_live_key'
                  ORDER BY created_at DESC LIMIT 1)`,
    [
      createHmac('sha256', SECRET)
        .update(`email:${email}:developer_live_key:${code}`)
        .digest('hex'),
    ],
  );
  return code;
}

test('a live make or roll spends its code with the key, and emails a notice of the new key', async (t) => {
  const database = await useDatabase(t);
  await database.fresh();
  const { db, pool } = database;
  const userId = await userOf(pool, ADA);
  await pool.query(
    `UPDATE users SET email = 'ada@example.com', email_verified_at = now() WHERE id = $1`,
    [userId],
  );
  const confirmWith = (code) => ({ code, secret: SECRET, sealing });
  await requestDeveloperLiveKeyCode(db, sealing, { userId, secret: SECRET });
  const code = await knownLiveKeyCode(pool, 'ada@example.com');
  await assert.rejects(
    createApiKey(db, { ...secret(userId), confirm: confirmWith('000000') }),
    (e) => e.code === 'CODE_INVALID',
  );
  // At the cap the code is kept: the limit is checked before it is spent.
  const a = await createApiKey(db, secret(userId));
  const b = await createApiKey(db, secret(userId));
  await assert.rejects(
    createApiKey(db, { ...secret(userId), confirm: confirmWith(code) }),
    (e) => e.code === 'KEY_LIMIT_REACHED',
  );
  await revokeApiKey(db, a.id, userId);
  const made = await createApiKey(db, {
    ...secret(userId, { name: 'Shop server' }),
    confirm: confirmWith(code),
  });
  await revokeApiKey(db, b.id, userId);
  await assert.rejects(
    createApiKey(db, { ...secret(userId), confirm: confirmWith(code) }),
    (e) => e.code === 'CODE_INVALID',
    'one code, one key',
  );
  await requestDeveloperLiveKeyCode(db, sealing, { userId, secret: SECRET });
  const rollCode = await knownLiveKeyCode(pool, 'ada@example.com', '654321');
  const rolled = await rollApiKey(db, {
    userId,
    publicId: made.id,
    old: 'stop_now',
    confirm: confirmWith(rollCode),
  });
  const notices = await rows(
    pool,
    `SELECT category, user_id, dedupe_key FROM mail_messages
      WHERE type = 'developer_live_key_made' ORDER BY created_at`,
  );
  assert.equal(notices.length, 2, 'one for the make, one for the roll');
  assert.ok(
    notices.every((n) => n.category === 'security' && n.user_id === userId),
  );
  const text = JSON.stringify(
    await rows(
      pool,
      `SELECT * FROM mail_messages WHERE type = 'developer_live_key_made'`,
    ),
  );
  for (const key of [made.key, rolled.key])
    assert.ok(!text.includes(key.slice(11, 40)), 'never the key');
});

test('72 hours after an email change no live key is made or rolled; revoke and test keys carry on', async (t) => {
  const database = await useDatabase(t);
  await database.fresh();
  const { db, pool } = database;
  const userId = await userOf(pool, ADA);
  const live = await createApiKey(db, secret(userId));
  const changed = new Date(Date.now() - 71 * HOUR);
  await pool.query(
    `UPDATE users SET email = 'ada@example.com', email_verified_at = now(), email_changed_at = $2
      WHERE id = $1`,
    [userId, changed],
  );
  const until = new Date(changed.getTime() + 72 * HOUR);
  assert.deepEqual(
    await requestDeveloperLiveKeyCode(db, sealing, { userId, secret: SECRET }),
    { status: 'held', until },
  );
  const confirm = { code: '123456', secret: SECRET, sealing };
  const held = (e) =>
    e.code === 'LIVE_KEY_HELD' && e.detail === until.toISOString();
  await assert.rejects(createApiKey(db, { ...secret(userId), confirm }), held);
  await assert.rejects(
    rollApiKey(db, { userId, publicId: live.id, old: 'stop_now', confirm }),
    held,
  );
  const testKey = await createApiKey(db, secret(userId, { mode: 'test' }));
  await rollApiKey(db, { userId, publicId: testKey.id, old: 'stop_now' });
  assert.equal(await revokeApiKey(db, live.id, userId), true);
  // From the end of the hold, codes go out again.
  assert.deepEqual(
    await requestDeveloperLiveKeyCode(db, sealing, {
      userId,
      secret: SECRET,
      now: new Date(until.getTime() + 1000),
    }),
    { status: 'sent' },
  );
});
