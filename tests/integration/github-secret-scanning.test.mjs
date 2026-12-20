import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { createServer } from 'node:http';
import { after, before, beforeEach, test } from 'node:test';
import { openTestDatabase } from '../../packages/database/dist/test-support.js';
import {
  createApiKey,
  DEMO_PROFILES,
  rollApiKey,
  seedDemoProfiles,
} from '../../packages/database/dist/index.js';
import {
  buildPublicOpenApi,
  createPublicOpenApiApp,
} from '../../apps/api/dist/public/openapi.js';
import { setSwitch, startPublicStack, WEB } from './helpers.mjs';

// Public API step 10, Task 3: GitHub's secret scanning partner endpoint on the public host. A signed
// report of a working live secret key revokes it at once and emails its owner; a test key is kept and
// its owner emailed; GitHub sending the same report again records and mails nothing new. Unsigned or
// wrongly signed reports are refused before anything is read. Made-up keys only.

const [ADA] = DEMO_PROFILES;
const PATH = '/github/secret-scanning';
const KEY_ID =
  'bcb53661c06b4728e59d897fb6165d5c9cda0fd9cdf9d09ead458168deb7518c';
const URL_A = 'https://github.com/example-dev/shop/blob/3f2a1c9/.env';

const pair = () =>
  generateKeyPairSync('ec', {
    namedCurve: 'prime256v1',
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
const github = pair();
const stranger = pair();

let keyServer;
let database;
let stack;
before(async () => {
  keyServer = createServer((_req, res) => {
    res.setHeader('content-type', 'application/json');
    res.end(
      JSON.stringify({
        public_keys: [
          { key_identifier: KEY_ID, key: github.publicKey, is_current: true },
        ],
      }),
    );
  });
  await new Promise((done) => keyServer.listen(0, '127.0.0.1', done));
  database = await openTestDatabase();
  await database.reset();
  await seedDemoProfiles(database.db);
  stack = await startPublicStack({
    databaseUrl: database.url,
    apiEnv: {
      WEB_ORIGIN: WEB,
      GITHUB_SECRET_SCANNING_KEYS_URL: `http://127.0.0.1:${keyServer.address().port}/keys`,
    },
  });
});
after(async () => {
  await stack?.stop();
  await database.close();
  keyServer.close();
});

const q = (text, values = []) =>
  database.pool.query(text, values).then((r) => r.rows);

beforeEach(async () => {
  await database.reset();
  await seedDemoProfiles(database.db);
  await q(
    `UPDATE users SET email = 'ada@example.com', email_verified_at = now() WHERE id = $1`,
    [ADA.userId],
  );
  // A leaked key must stop even while the API is closed.
  await setSwitch(database.pool, 'developer_api', false);
  await setSwitch(database.pool, 'developer_test_mode', false);
});

const keyOf = (mode = 'live') =>
  createApiKey(database.db, {
    userId: ADA.userId,
    name: 'Shop server',
    mode,
    kind: 'secret',
    scopes: ['pages:read'],
  });

const report = (tokens) =>
  Buffer.from(
    JSON.stringify(
      tokens.map((token) => ({
        token,
        type: token.startsWith('tm_test')
          ? 'tipme_test_secret_key'
          : 'tipme_live_secret_key',
        url: URL_A,
        source: 'commit',
      })),
    ),
  );

const post = (body, { key = github.privateKey, id = KEY_ID, headers } = {}) =>
  fetch(`${stack.api}${PATH}`, {
    method: 'POST',
    headers: headers ?? {
      'content-type': 'application/json',
      'github-public-key-identifier': id,
      'github-public-key-signature': sign('sha256', body, {
        key,
        dsaEncoding: 'der',
      }).toString('base64'),
    },
    body,
  });

const sha = (text) => createHash('sha256').update(text).digest('hex');
const alerts = () =>
  q('SELECT outcome FROM developer_key_alerts ORDER BY found_at');
const mails = () =>
  q(`SELECT id FROM mail_messages WHERE type = 'api_key_leaked'`);

test('a working live key is revoked, recorded and emailed once, even with the API closed', async () => {
  const { key, id } = await keyOf();
  const body = report([key, key]);
  const res = await post(body);
  assert.equal(res.status, 200);
  const answer = await res.json();
  assert.deepEqual(answer, [
    {
      token_hash: sha(key),
      token_type: 'tipme_live_secret_key',
      label: 'true_positive',
    },
    {
      token_hash: sha(key),
      token_type: 'tipme_live_secret_key',
      label: 'true_positive',
    },
  ]);
  const [row] = await q(
    'SELECT revoked_at, revoked_reason FROM api_keys WHERE public_id = $1',
    [id],
  );
  assert.ok(row.revoked_at);
  assert.equal(row.revoked_reason, 'github');
  assert.deepEqual(await alerts(), [{ outcome: 'revoked' }]);
  assert.equal((await mails()).length, 1);
  // GitHub sends the same batch again.
  assert.equal((await post(body)).status, 200);
  assert.deepEqual(await alerts(), [{ outcome: 'revoked' }]);
  assert.equal((await mails()).length, 1);
  // Nothing about the token in the logs or the answer.
  assert.doesNotMatch(JSON.stringify(stack.logs), new RegExp(key));
  assert.doesNotMatch(JSON.stringify(answer), new RegExp(key));
  assert.ok(
    stack.logs.some(
      (l) =>
        l.event === 'github_scanning.report' && l.revoked_keys?.includes(id),
    ),
  );
});

test('a test key is kept and its owner emailed; a rolled-out live key in its overlap is revoked', async () => {
  const test = await keyOf('test');
  const live = await keyOf();
  await rollApiKey(database.db, {
    userId: ADA.userId,
    publicId: live.id,
    old: 'keep_24h',
  });
  const res = await post(report([test.key, live.key]));
  assert.equal(res.status, 200);
  const states = await q(
    'SELECT public_id, revoked_at FROM api_keys WHERE public_id = ANY($1)',
    [[test.id, live.id]],
  );
  const byId = Object.fromEntries(
    states.map((s) => [s.public_id, s.revoked_at]),
  );
  assert.equal(byId[test.id], null);
  assert.ok(byId[live.id]);
  assert.deepEqual((await alerts()).map((a) => a.outcome).sort(), [
    'kept_test',
    'revoked',
  ]);
  assert.equal((await mails()).length, 2);
});

test('noise and broken keys are false_positive and change nothing', async () => {
  const { key } = await keyOf();
  const res = await post(
    report(['hello', `${key.slice(0, -1)}${key.at(-1) === 'A' ? 'B' : 'A'}`]),
  );
  assert.equal(res.status, 200);
  assert.deepEqual(
    (await res.json()).map((f) => f.label),
    ['false_positive', 'false_positive'],
  );
  assert.equal((await alerts()).length, 0);
});

test('unsigned, unknown key id, wrong key or a re-written body: 401 and nothing changes', async () => {
  const { key, id } = await keyOf();
  const body = report([key]);
  const unsigned = await post(body, {
    headers: { 'content-type': 'application/json' },
  });
  assert.equal(unsigned.status, 401);
  assert.equal((await post(body, { id: 'unknown' })).status, 401);
  assert.equal((await post(body, { key: stranger.privateKey })).status, 401);
  const spaced = Buffer.from(
    JSON.stringify(JSON.parse(body.toString()), null, 2),
  );
  const signedOriginal = sign('sha256', body, {
    key: github.privateKey,
    dsaEncoding: 'der',
  }).toString('base64');
  const rewritten = await fetch(`${stack.api}${PATH}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'github-public-key-identifier': KEY_ID,
      'github-public-key-signature': signedOriginal,
    },
    body: spaced,
  });
  assert.equal(rewritten.status, 401);
  const [row] = await q(
    'SELECT revoked_at FROM api_keys WHERE public_id = $1',
    [id],
  );
  assert.equal(row.revoked_at, null);
  assert.equal((await alerts()).length, 0);
});

test('a body that is not a batch is 400; 600 KB is read, 1.1 MB is 413', async () => {
  assert.equal((await post(Buffer.from('{"token":"x"}'))).status, 400);
  assert.equal((await post(Buffer.from('not json'))).status, 400);
  const big = (bytes) => {
    const item = {
      token: 'x'.repeat(900),
      type: 'tipme_live_secret_key',
      url: null,
      source: 'commit',
    };
    const one = JSON.stringify(item).length + 1;
    return Buffer.from(
      JSON.stringify(
        Array.from({ length: Math.floor(bytes / one) }, () => item),
      ),
    );
  };
  const ok = await post(big(600_000));
  assert.equal(ok.status, 200);
  const tooBig = await post(big(1_100_000));
  assert.equal(tooBig.status, 413);
});

test('one oversized item never fails the batch: the other tokens are still acted on', async () => {
  // Review m4: a 400 would make GitHub resend the whole batch forever.
  const { key } = await keyOf();
  const long = 'y'.repeat(1_500);
  const body = Buffer.from(
    JSON.stringify([
      {
        token: 'tm_live_sk_nothing',
        type: 'tipme_live_secret_key',
        url: `https://github.com/${'x'.repeat(10_500)}`,
        source: 's'.repeat(300),
      },
      { token: long, type: 'tipme_live_secret_key', url: URL_A },
      {
        token: key,
        type: 'tipme_live_secret_key',
        url: URL_A,
        source: 'commit',
      },
    ]),
  );
  const res = await post(body);
  assert.equal(res.status, 200);
  const answer = await res.json();
  assert.deepEqual(
    answer.map((a) => [a.token_hash, a.label]),
    [
      [sha('tm_live_sk_nothing'), 'false_positive'],
      [sha(long), 'false_positive'],
      [sha(key), 'true_positive'],
    ],
  );
  assert.deepEqual(await alerts(), [{ outcome: 'revoked' }]);
});

test('past 1 MB the answer is 413 at once: the rest of the body is never waited for', async () => {
  // A client that sends 1.1 MB and then never finishes (review m1).
  let push;
  const body = new ReadableStream({
    start(controller) {
      push = controller;
      controller.enqueue(new Uint8Array(1_100_000).fill(0x20));
    },
  });
  const answer = await Promise.race([
    fetch(`${stack.api}${PATH}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'github-public-key-identifier': KEY_ID,
        'github-public-key-signature': 'MEUCIQ==',
      },
      body,
      duplex: 'half',
    }),
    new Promise((done) => setTimeout(() => done('waited'), 5_000)),
  ]);
  try {
    assert.notEqual(answer, 'waited', 'no answer while the body was open');
    assert.equal(answer.status, 413);
  } finally {
    try {
      push.close();
    } catch {
      // The server already closed the request.
    }
  }
});

test('the public OpenAPI document has no /github path', async () => {
  const app = await createPublicOpenApiApp();
  try {
    const document = buildPublicOpenApi(app);
    assert.ok(
      !Object.keys(document.paths).some((p) => p.startsWith('/github')),
    );
  } finally {
    await app.close();
  }
});

test('the public sweep deletes alerts older than a year and keeps the rest', async () => {
  const { id } = await createApiKey(database.db, {
    userId: ADA.userId,
    name: 'Shop server',
    mode: 'test',
    kind: 'secret',
    scopes: ['pages:read'],
  });
  const [{ id: uuid }] = await q(
    'SELECT id FROM api_keys WHERE public_id = $1',
    [id],
  );
  for (const [dedupe, age] of [
    ['browser:old', "interval '366 days'"],
    ['browser:new', "interval '364 days'"],
  ])
    await q(
      `INSERT INTO developer_key_alerts (id, key_id, kind, outcome, dedupe, owner_emailed, found_at)
       VALUES (gen_random_uuid(), $1, 'browser', 'refused_browser', $2, true, now() - ${age})`,
      [uuid, dedupe],
    );
  const { TestModeSweepService } =
    await import('../../apps/api/dist/public/test-mode-sweep.service.js');
  const sweep = stack.app.get(TestModeSweepService);
  // Retention runs on the first sweep of a process and every tenth after; reach the next one.
  for (let i = 0; i < 10; i++) await sweep.run(new Date());
  assert.deepEqual(
    (await q('SELECT dedupe FROM developer_key_alerts')).map((r) => r.dedupe),
    ['browser:new'],
  );
});
