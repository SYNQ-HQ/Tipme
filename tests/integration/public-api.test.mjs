import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { after, before, beforeEach, test } from 'node:test';
import { base62, formatApiKey } from '../../packages/contracts/dist/index.js';
import { openTestDatabase } from '../../packages/database/dist/test-support.js';
import {
  createApiKey,
  DEMO_PROFILES,
  revokeApiKey,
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

// Public developer API, step 1 (spec 2026-12-16-public-api-design): the switch, keys, scopes, limits,
// the request log and the error shape, then GET /v1/me and GET /v1/pages/{handle}. Made-up pages
// only (the demo seed); no payment partner is called.

const [ADA, TOBI] = DEMO_PROFILES;
const SITE = 'https://shop.example.com';

let database;
let stack;
let redis;
before(async () => {
  redis = new Redis(REDIS_URL);
  database = await openTestDatabase();
  await database.reset();
  await seedDemoProfiles(database.db);
  stack = await startPublicStack({
    databaseUrl: database.url,
    apiEnv: {
      WEB_ORIGIN: WEB,
      API_PUBLIC_ORIGIN: 'https://api.example.test',
    },
  });
});
after(async () => {
  redis.disconnect();
  await stack.stop();
  await database.close();
});
beforeEach(async () => {
  await revokeAllApiKeys(database.pool);
  await database.pool.query('DELETE FROM developer_limits');
  await setSwitch(database.pool, 'developer_api', true);
  // Step 2: test keys open with their own switch.
  await setSwitch(database.pool, 'developer_test_mode', true);
});

const call = (path, key, headers = {}) =>
  fetch(`${stack.api}${path}`, {
    headers: {
      ...(key === undefined ? {} : { authorization: `Bearer ${key}` }),
      ...headers,
    },
  });

const keyFor = (profile, extra = {}) =>
  createApiKey(database.db, {
    userId: profile.userId,
    name: 'Test server',
    mode: 'live',
    kind: 'secret',
    scopes: ['pages:read'],
    ...extra,
  });

/** A new account with no page (plan free), so the limits this process keeps for it are this test's. */
async function freshUser() {
  const id = randomUUID();
  await database.pool.query(
    'INSERT INTO users (id, email, email_verified_at) VALUES ($1, $2, now())',
    [id, `dev.${id.slice(0, 8)}@example.com`],
  );
  return { userId: id };
}

const setLimit = (name, value) =>
  database.pool.query(
    `INSERT INTO developer_limits (plan, name, value, reason)
     VALUES ('free', $1, $2, 'Test')`,
    [name, value],
  );

/** The request log rows for a key, once the answer's write has landed. */
async function logRowsOf(id, atLeast = 1) {
  let rows = [];
  for (let i = 0; i < 50; i++) {
    rows = (
      await database.pool.query(
        `SELECT l.* FROM api_request_log l JOIN api_keys k ON k.id = l.key_id
          WHERE k.public_id = $1 ORDER BY l.id`,
        [id],
      )
    ).rows;
    if (rows.length >= atLeast) break;
    await new Promise((r) => setTimeout(r, 20));
  }
  return rows;
}

/** The public error shape: a public code, a fixed message, a request id and a docs link. */
async function refused(response, status, code) {
  assert.equal(response.status, status, code);
  const { error } = await response.json();
  assert.equal(error.code, code);
  assert.ok(error.message.length > 10);
  assert.match(error.request_id, /^req_[0-9A-Za-z]{24}$/);
  assert.equal(response.headers.get('request-id'), error.request_id);
  assert.equal(error.doc_url, `https://docs.usetipme.xyz/errors#${code}`);
  return error;
}

test('with both switches off every route is closed, health stays open', async () => {
  await setSwitch(database.pool, 'developer_api', false);
  await setSwitch(database.pool, 'developer_test_mode', false);
  const { key } = await keyFor(ADA);
  await refused(await call('/v1/me', key), 503, 'API_CLOSED');
  await refused(await call('/v1/pages/ada', key), 503, 'API_CLOSED');
  assert.equal((await call('/health/live')).status, 200);
  assert.equal((await call('/health/ready')).status, 200);
});

test('no key, a malformed key and a bad checksum are refused alike', async () => {
  const { key } = await keyFor(ADA);
  const flipped = key.replace(/.$/, (c) => (c === 'A' ? 'B' : 'A'));
  await refused(await call('/v1/me'), 401, 'UNAUTHENTICATED');
  for (const bad of ['nonsense', key.slice(0, -1), flipped, `${key} extra`])
    await refused(await call('/v1/me', bad), 401, 'UNAUTHENTICATED');
  await refused(
    await fetch(`${stack.api}/v1/me`, { headers: { authorization: key } }),
    401,
    'UNAUTHENTICATED',
  );
});

test('a revoked key and a deleted owner’s key stop working', async () => {
  const { key, id } = await keyFor(ADA);
  assert.equal((await call('/v1/me', key)).status, 200);
  await revokeApiKey(database.db, id, ADA.userId);
  // Step 10 (fix round 1): a revoked key says so (KEY_REVOKED, 401).
  await refused(await call('/v1/me', key), 401, 'KEY_REVOKED');
  // A rolled-out key whose 24 hours ended answers as revoked too.
  const rolled = await keyFor(ADA);
  await database.pool.query(
    `UPDATE api_keys SET expires_at = now() - interval '1 second' WHERE public_id = $1`,
    [rolled.id],
  );
  await refused(await call('/v1/me', rolled.key), 401, 'KEY_REVOKED');

  const other = await keyFor(TOBI);
  await database.pool.query(
    'UPDATE users SET deleted_at = now() WHERE id = $1',
    [TOBI.userId],
  );
  try {
    await refused(await call('/v1/me', other.key), 401, 'UNAUTHENTICATED');
  } finally {
    await database.pool.query(
      'UPDATE users SET deleted_at = NULL WHERE id = $1',
      [TOBI.userId],
    );
  }
});

test('a secret key from a browser is refused and logged by id only', async () => {
  const { key, id } = await keyFor(ADA);
  await refused(
    await call('/v1/me', key, { origin: SITE }),
    403,
    'SECRET_KEY_IN_BROWSER',
  );
  const line = stack.logs.find(
    (l) => l.event === 'public_api.secret_key_in_browser',
  );
  assert.equal(line.key_id, id);
  assert.ok(!JSON.stringify(stack.logs).includes(key), 'never the key');
});

test('a secret key from a browser emails its owner once a day, naming no key (step 6a)', async () => {
  await database.pool.query(
    `UPDATE users SET email = 'ada.dev@example.com', email_verified_at = now() WHERE id = $1`,
    [ADA.userId],
  );
  await database.pool.query(
    `DELETE FROM mail_messages WHERE type = 'api_key_used_in_browser'`,
  );
  const { key } = await keyFor(ADA, { name: 'Leaky server' });
  for (let i = 0; i < 3; i++)
    await refused(
      await call('/v1/me', key, { origin: SITE }),
      403,
      'SECRET_KEY_IN_BROWSER',
    );
  const mails = (
    await database.pool.query(
      `SELECT user_id, category FROM mail_messages WHERE type = 'api_key_used_in_browser'`,
    )
  ).rows;
  assert.deepEqual(mails, [{ user_id: ADA.userId, category: 'security' }]);
  // From a server, the same key works and queues nothing.
  assert.equal((await call('/v1/me', key)).status, 200);
});

test('Try it: the docs may use a test key, or read with a live one, and no other site may', async () => {
  const DOCS = 'https://docs.usetipme.xyz';
  const warned = async () =>
    (
      await database.pool.query(
        `SELECT count(*)::int AS n FROM mail_messages WHERE type = 'api_key_used_in_browser'`,
      )
    ).rows[0].n;
  const startCheckout = (key) =>
    fetch(`${stack.api}/v1/checkouts`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${key}`,
        'content-type': 'application/json',
        'idempotency-key': randomUUID(),
        origin: DOCS,
      },
      body: JSON.stringify({ page: 'ada', amount: '500000', currency: 'NGN' }),
    });
  const before = await warned();
  const scopes = ['pages:read', 'checkouts:write'];
  for (const mode of ['test', 'live']) {
    const secret = await keyFor(ADA, { mode, scopes });
    const read = await call('/v1/me', secret.key, { origin: DOCS });
    assert.equal(read.status, 200, mode);
    assert.equal(read.headers.get('access-control-allow-origin'), DOCS);
    const publishable = await keyFor(ADA, {
      mode,
      scopes,
      kind: 'publishable',
      allowedOrigins: [SITE],
    });
    assert.equal(
      (await call('/v1/pages/ada', publishable.key, { origin: DOCS })).status,
      200,
      mode,
    );
    // What a key may do stays as it is.
    await refused(
      await call('/v1/me', publishable.key, { origin: DOCS }),
      403,
      'KEY_KIND_NOT_ALLOWED',
    );
    await refused(
      await call('/v1/tips', secret.key, { origin: DOCS }),
      403,
      'INSUFFICIENT_SCOPE',
    );
  }
  assert.equal(await warned(), before, 'trying the docs is no leak');

  // Only a test key starts a checkout there: a live one would make a real payment link.
  const test = await keyFor(ADA, { mode: 'test', scopes });
  assert.equal((await startCheckout(test.key)).status, 201);
  const live = await keyFor(ADA, { scopes });
  await refused(await startCheckout(live.key), 403, 'SECRET_KEY_IN_BROWSER');
  const livePublishable = await keyFor(ADA, {
    scopes,
    kind: 'publishable',
    allowedOrigins: [SITE],
  });
  await refused(
    await startCheckout(livePublishable.key),
    403,
    'ORIGIN_NOT_ALLOWED',
  );

  // Only this exact address, in both modes.
  for (const { key } of [test, live])
    for (const origin of [
      SITE,
      'http://docs.usetipme.xyz',
      'https://docs.usetipme.xyz.evil.example',
      'https://www.usetipme.xyz',
      'null',
    ])
      await refused(
        await call('/v1/me', key, { origin }),
        403,
        'SECRET_KEY_IN_BROWSER',
      );
});

test('a publishable key works only from its own origins, and only where allowed', async () => {
  const { key } = await keyFor(ADA, {
    kind: 'publishable',
    allowedOrigins: [SITE],
  });
  await refused(await call('/v1/pages/ada', key), 403, 'ORIGIN_NOT_ALLOWED');
  await refused(
    await call('/v1/pages/ada', key, { origin: 'https://evil.example.com' }),
    403,
    'ORIGIN_NOT_ALLOWED',
  );
  const ok = await call('/v1/pages/ada', key, { origin: SITE });
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get('access-control-allow-origin'), SITE);
  await refused(
    await call('/v1/me', key, { origin: SITE }),
    403,
    'KEY_KIND_NOT_ALLOWED',
  );
});

test('a key without pages:read cannot read a page', async () => {
  const { key } = await keyFor(ADA, { scopes: ['tips:read'] });
  await refused(await call('/v1/pages/ada', key), 403, 'INSUFFICIENT_SCOPE');
});

test('over the minute’s limit answers 429 with Retry-After and RateLimit headers', async () => {
  await database.pool.query(
    `INSERT INTO developer_limits (plan, name, value, reason)
     VALUES ('free', 'requests_per_minute', 2, 'Test')`,
  );
  // A fresh account, so the limits it reads are this test's (the plan is kept a minute per process).
  await database.pool.query(`UPDATE profiles SET plan = 'free' WHERE id = $1`, [
    TOBI.id,
  ]);
  const { key } = await keyFor(TOBI);
  const first = await call('/v1/me', key);
  assert.equal(first.status, 200);
  assert.equal(first.headers.get('ratelimit-limit'), '2');
  assert.equal(first.headers.get('ratelimit-remaining'), '1');
  assert.ok(Number(first.headers.get('ratelimit-reset')) >= 1);
  assert.equal((await call('/v1/me', key)).status, 200);
  const over = await call('/v1/me', key);
  await refused(over, 429, 'RATE_LIMITED');
  assert.ok(Number(over.headers.get('retry-after')) >= 1);
});

test('each call with a known key is logged by route pattern, and the key’s last use is kept', async () => {
  const { key, id } = await keyFor(ADA);
  const response = await call('/v1/pages/ada?utm=secret-value', key);
  assert.equal(response.status, 200);
  const requestId = response.headers.get('request-id');
  let rows = [];
  for (let i = 0; i < 50 && rows.length === 0; i++) {
    rows = (
      await database.pool.query(
        `SELECT l.* FROM api_request_log l JOIN api_keys k ON k.id = l.key_id
          WHERE k.public_id = $1`,
        [id],
      )
    ).rows;
    if (rows.length === 0) await new Promise((r) => setTimeout(r, 20));
  }
  assert.equal(rows.length, 1);
  assert.equal(rows[0].route, '/v1/pages/:handle');
  assert.equal(rows[0].method, 'GET');
  assert.equal(rows[0].status, 200);
  assert.equal(rows[0].request_id, requestId);
  assert.ok(!JSON.stringify(rows).includes('secret-value'));
  // Saved beside the log row, not before it.
  let lastUsedAt = null;
  for (let i = 0; i < 50 && !lastUsedAt; i++) {
    lastUsedAt = (
      await database.pool.query(
        'SELECT last_used_at FROM api_keys WHERE public_id = $1',
        [id],
      )
    ).rows[0].last_used_at;
    if (!lastUsedAt) await new Promise((r) => setTimeout(r, 20));
  }
  assert.ok(lastUsedAt);
});

test('unknown routes and methods answer the public error shape', async () => {
  const { key } = await keyFor(ADA);
  await refused(await call('/v1/ops/issues', key), 404, 'NOT_FOUND');
  await refused(await call('/v1/me/tips', key), 404, 'NOT_FOUND');
  await refused(
    await fetch(`${stack.api}/v1/me`, {
      method: 'DELETE',
      headers: { authorization: `Bearer ${key}` },
    }),
    404,
    'NOT_FOUND',
  );
});

test('GET /v1/me: the key, its account, plan and limits, and no internal id', async () => {
  await database.pool.query(`UPDATE profiles SET plan = 'free' WHERE id = $1`, [
    ADA.id,
  ]);
  const { key, id } = await keyFor(ADA, { name: 'Shop server' });
  const response = await call('/v1/me', key);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.deepEqual(body.data, {
    object: 'me',
    mode: 'live',
    key: {
      id,
      name: 'Shop server',
      kind: 'secret',
      scopes: ['pages:read'],
      last4: key.slice(-4),
    },
    account: { handle: 'ada', plan: 'free' },
    limits: { requests_per_minute: 60, requests_per_day: 5_000 },
  });
  assert.doesNotMatch(
    JSON.stringify(body),
    /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/,
  );

  const testKey = await keyFor(ADA, { mode: 'test' });
  const testBody = await (await call('/v1/me', testKey.key)).json();
  assert.equal(testBody.data.mode, 'test');
  assert.deepEqual(testBody.data.limits, {
    requests_per_minute: 60,
    requests_per_day: null,
  });
});

test('GET /v1/pages/{handle}: the owner’s own page, any case; others refused', async () => {
  const { key } = await keyFor(ADA);
  for (const handle of ['ada', 'ADA', 'Ada']) {
    const response = await call(`/v1/pages/${handle}`, key);
    assert.equal(response.status, 200, handle);
    const { data } = await response.json();
    assert.equal(data.object, 'page');
    assert.equal(data.handle, 'ada');
    assert.equal(data.name, ADA.displayName);
    assert.equal(data.url, `${WEB}/ada`);
    assert.equal(data.photo_url, `${WEB}/portraits/ada.webp`);
    assert.equal(data.currency, 'NGN');
    assert.ok(data.preset_amounts.length > 0);
    for (const amount of [...data.preset_amounts, data.minimum_amount])
      assert.match(amount, /^\d+$/);
    assert.equal(typeof data.tipping_open, 'boolean');
    assert.ok(!('email' in data) && !('phone' in data));
  }
  await refused(await call('/v1/pages/tobi', key), 403, 'PAGE_NOT_YOURS');
  await refused(await call('/v1/pages/nobody-has-this', key), 404, 'NOT_FOUND');
});

test('tipping_open follows the live payments hold', async () => {
  const { key } = await keyFor(ADA);
  await setSwitch(database.pool, 'live_payments', false);
  try {
    const { data } = await (await call('/v1/pages/ada', key)).json();
    assert.equal(data.tipping_open, false);
  } finally {
    await setSwitch(database.pool, 'live_payments', true);
  }
  const { data } = await (await call('/v1/pages/ada', key)).json();
  assert.equal(data.tipping_open, true);
});

// --- Review of #519 ---

test('another person’s page that is not live, deleted or suspended answers like an unknown handle', async () => {
  const { key } = await keyFor(ADA);
  const changes = [
    [`page_state = 'not_live'`, `page_state = 'live'`],
    [`page_state = 'deleted'`, `page_state = 'live'`],
    [
      `status = 'suspended', suspended_reason = 'Test'`,
      `status = 'active', suspended_reason = NULL`,
    ],
  ];
  for (const [set, reset] of changes) {
    await database.pool.query(`UPDATE profiles SET ${set} WHERE id = $1`, [
      TOBI.id,
    ]);
    try {
      await refused(await call('/v1/pages/tobi', key), 404, 'NOT_FOUND');
    } finally {
      await database.pool.query(`UPDATE profiles SET ${reset} WHERE id = $1`, [
        TOBI.id,
      ]);
    }
  }
  await refused(await call('/v1/pages/tobi', key), 403, 'PAGE_NOT_YOURS');
});

test('a suspended owner’s key stops working', async () => {
  const { key } = await keyFor(TOBI);
  // Known before (an earlier test may have used up Tobi's minute: 429, but not 401).
  assert.notEqual((await call('/v1/me', key)).status, 401);
  await database.pool.query(
    `UPDATE profiles SET status = 'suspended', suspended_reason = 'Test' WHERE id = $1`,
    [TOBI.id],
  );
  try {
    await refused(await call('/v1/me', key), 401, 'UNAUTHENTICATED');
  } finally {
    await database.pool.query(
      `UPDATE profiles SET status = 'active', suspended_reason = NULL WHERE id = $1`,
      [TOBI.id],
    );
  }
});

test('one address over its limit is refused before any key is looked up', async () => {
  // A well-formed key nobody holds: without the address limit it would be looked up and get 401.
  const unknown = formatApiKey('live', 'secret', base62(randomBytes(32)));
  const minute = Math.floor(Date.now() / 60_000);
  const keys = [minute, minute + 1].map(
    (window) => `rl:${stack.prefix}:public:ip:127.0.0.1:m:${window}`,
  );
  for (const k of keys) await redis.set(k, '1000000', 'EX', 120);
  try {
    const over = await call('/v1/me', unknown);
    await refused(over, 429, 'RATE_LIMITED');
    assert.ok(Number(over.headers.get('retry-after')) >= 1);
  } finally {
    await redis.del(...keys);
  }
  await refused(await call('/v1/me', unknown), 401, 'UNAUTHENTICATED');
});

test('refusals after the key is found count against the limit', async () => {
  await setLimit('requests_per_minute', 2);
  const user = await freshUser();
  const { key } = await keyFor(user, { scopes: ['tips:read'] });
  await refused(await call('/v1/pages/ada', key), 403, 'INSUFFICIENT_SCOPE');
  await refused(await call('/v1/pages/ada', key), 403, 'INSUFFICIENT_SCOPE');
  await refused(await call('/v1/pages/ada', key), 429, 'RATE_LIMITED');
  await refused(
    await call('/v1/me', key, { origin: SITE }),
    429,
    'RATE_LIMITED',
  );
});

test('publishable keys have their own count: a copied public key cannot use up the secret quota', async () => {
  await setLimit('requests_per_minute', 2);
  const user = await freshUser();
  const publishable = await keyFor(user, {
    kind: 'publishable',
    allowedOrigins: [SITE],
  });
  const secret = await keyFor(user);
  for (let i = 0; i < 2; i++)
    await refused(
      await call('/v1/pages/ada', publishable.key, { origin: SITE }),
      403,
      'PAGE_NOT_YOURS',
    );
  await refused(
    await call('/v1/pages/ada', publishable.key, { origin: SITE }),
    429,
    'RATE_LIMITED',
  );
  assert.equal((await call('/v1/me', secret.key)).status, 200);
});

test('refused calls are sampled in the log and do not mark the key used', async () => {
  const user = await freshUser();
  const { key, id } = await keyFor(user, { scopes: ['tips:read'] });
  for (let i = 0; i < 4; i++)
    await refused(await call('/v1/pages/ada', key), 403, 'INSUFFICIENT_SCOPE');
  await new Promise((r) => setTimeout(r, 300));
  const rows = await logRowsOf(id);
  assert.equal(rows.length, 1, 'one row a minute per key and answer');
  assert.equal(rows[0].status, 403);
  const [{ last_used_at }] = (
    await database.pool.query(
      'SELECT last_used_at FROM api_keys WHERE public_id = $1',
      [id],
    )
  ).rows;
  assert.equal(last_used_at, null);
});

test('over the day’s limit, the RateLimit headers describe the day, as Retry-After does', async () => {
  await setLimit('requests_per_day', 2);
  const user = await freshUser();
  const { key } = await keyFor(user);
  const first = await call('/v1/me', key);
  assert.equal(first.status, 200);
  // The tighter window is the one described: one call left today.
  assert.equal(first.headers.get('ratelimit-limit'), '2');
  assert.equal(first.headers.get('ratelimit-remaining'), '1');
  assert.equal((await call('/v1/me', key)).status, 200);
  const over = await call('/v1/me', key);
  await refused(over, 429, 'RATE_LIMITED');
  const retryAfter = Number(over.headers.get('retry-after'));
  assert.equal(over.headers.get('ratelimit-limit'), '2');
  assert.equal(over.headers.get('ratelimit-remaining'), '0');
  assert.equal(Number(over.headers.get('ratelimit-reset')), retryAfter);
  // The day's reset, not the minute's (unless the day ends within the minute).
  const toMidnight = Math.ceil((86_400_000 - (Date.now() % 86_400_000)) / 1000);
  assert.ok(Math.abs(retryAfter - toMidnight) <= 2, `${retryAfter}`);
});
