import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, test } from 'node:test';
import { openTestDatabase } from '../../packages/database/dist/test-support.js';
import * as db from '../../packages/database/dist/index.js';
import {
  MAIL_SEAL_KEY,
  WEB,
  browserHeaders,
  opsSignIn,
  setSwitch,
  startStack,
} from './helpers.mjs';

// Public API step 10: Ops → Developers (boards O1–O4). Reading needs developers.view (or manage);
// marking an alert handled, revoking a key and changing a limit need developers.manage and a fresh
// code. Keys are shown by how they start and their last four, owners by handle. Made-up keys only.

const [ADA] = db.DEMO_PROFILES;
const sealing = db.mailSealing(Buffer.from(MAIL_SEAL_KEY, 'base64'));
const BASE = '/v1/ops/developers';

let database;
let stack;
let redis;
before(async () => {
  database = await openTestDatabase();
  await database.reset();
  await db.ensureOwnerRole(database.db);
  stack = await startStack({
    databaseUrl: database.url,
    apiEnv: { WEB_ORIGIN: WEB, RATE_LIMIT_AUTH_PER_HOUR: '1000' },
  });
  const { REDIS } = await import('../../apps/api/dist/infra/infra.module.js');
  redis = stack.app.get(REDIS);
});
after(async () => {
  await stack?.stop();
  await database.close();
});

const q = (text, values = []) =>
  database.pool.query(text, values).then((result) => result.rows);

beforeEach(async () => {
  for (const table of [
    'ops_sessions',
    'staff_totp',
    'staff_permission_overrides',
    'staff',
  ])
    await q(`DELETE FROM ${table}`);
  await database.reset();
  await db.seedDemoProfiles(database.db);
  await db.ensureOwnerRole(database.db);
  await q(
    `UPDATE users SET email = 'ada.dev@example.com', email_verified_at = now() WHERE id = $1`,
    [ADA.userId],
  );
  const cached = await redis.keys(`${stack.prefix}:ops:developers:*`);
  if (cached.length) await redis.del(...cached);
});

const owner = () =>
  opsSignIn(stack.api, database.db, `+23488${String(Date.now()).slice(-8)}`);

/** Staff with every owner permission except these. */
async function without(...missing) {
  const phone = `+23489${String(Date.now()).slice(-8)}`;
  const session = await opsSignIn(stack.api, database.db, phone);
  const role = `role_${randomUUID().slice(0, 8)}`;
  await q(`INSERT INTO roles (id, name) VALUES ($1, $1)`, [role]);
  await q(
    `INSERT INTO role_permissions (role_id, permission)
     SELECT $1, permission FROM role_permissions WHERE role_id = 'owner' AND NOT (permission = ANY($2))`,
    [role, missing],
  );
  await q(
    `UPDATE staff SET role_id = $1 WHERE user_id = (SELECT id FROM users WHERE phone_e164 = $2)`,
    [role, phone],
  );
  return session;
}

const get = (path, session) =>
  fetch(`${stack.api}${BASE}${path}`, {
    headers: browserHeaders(session.cookie),
  });
const post = (path, session, body = {}) =>
  fetch(`${stack.api}${BASE}${path}`, {
    method: 'POST',
    headers: browserHeaders(session.cookie),
    body: JSON.stringify(body),
  });

async function liveKey(name = 'Shop server') {
  const made = await db.createApiKey(database.db, {
    userId: ADA.userId,
    name,
    mode: 'live',
    kind: 'secret',
    scopes: ['pages:read', 'checkouts:write'],
  });
  const [{ id }] = await q('SELECT id FROM api_keys WHERE public_id = $1', [
    made.id,
  ]);
  return { ...made, uuid: id };
}

const logCalls = async (key, n, status = 200) => {
  for (let i = 0; i < n; i += 1)
    await q(
      `INSERT INTO api_request_log (at, key_id, user_id, mode, method, route, status, request_id, duration_ms)
       VALUES (now() - interval '1 hour', $1, $2, 'live', 'GET', '/v1/pages/:handle', $3, $4, 10)`,
      [key.uuid, ADA.userId, status, `req_${randomUUID()}`],
    );
};

test('the overview: counts, the switch, no whole key, and a second read within a minute is cached', async () => {
  const key = await liveKey();
  await logCalls(key, 3);
  await logCalls(key, 1, 502);
  await setSwitch(database.pool, 'developer_api', true);
  const session = await without('developers.manage');
  const first = await get('/overview', session);
  assert.equal(first.status, 200);
  assert.equal(first.headers.get('cache-control'), 'private, no-store');
  const data = (await first.json()).data;
  assert.equal(data.calls, 4);
  assert.equal(data.errors, 1);
  assert.equal(data.open, true);
  assert.equal(data.topKeys[0].ownerHandle, ADA.handle);
  assert.equal(data.topKeys[0].last4, key.key.slice(-4));
  assert.doesNotMatch(JSON.stringify(data), new RegExp(key.key));
  // Emails only masked (a•••@…), never whole.
  assert.doesNotMatch(JSON.stringify(data), /[a-z0-9.]{2}@example\.com/);
  // Counted again at most once a minute: a new call isn't seen yet.
  await logCalls(key, 2);
  const again = (await (await get('/overview', session)).json()).data;
  assert.equal(again.calls, 4);
  assert.equal(again.countedAt, data.countedAt);
  // Another window is its own count.
  const week = (await (await get('/overview?window=7d', session)).json()).data;
  assert.equal(week.calls, 6);
  // Test mode reads developer_test_mode.
  await setSwitch(database.pool, 'developer_test_mode', false);
  const test = (await (await get('/overview?mode=test', session)).json()).data;
  assert.equal(test.open, false);
  assert.equal(test.calls, 0);
  assert.equal((await get('/overview?window=30d', session)).status, 400);
});

test('alerts: listed newest first, marked handled once with developers.manage and audited', async () => {
  const key = await liveKey();
  await db.recordGithubLeak(database.db, sealing, {
    token: key.key,
    source: 'commit',
    url: 'https://github.com/example-dev/shop/blob/1/.env',
  });
  const viewer = await without('developers.manage');
  const list = await get('/alerts', viewer);
  assert.equal(list.status, 200);
  const body = (await list.json()).data;
  assert.equal(body.notHandled, 1);
  assert.equal(body.alerts[0].outcome, 'revoked');
  assert.equal(body.alerts[0].key.start, 'tm_live_sk_');
  assert.doesNotMatch(JSON.stringify(body), new RegExp(key.key));
  const id = body.alerts[0].id;
  assert.equal(
    (await post(`/alerts/${id}/handled`, viewer, {})).status,
    403,
    'view-only staff cannot mark',
  );
  const staff = await owner();
  assert.equal(
    (await post(`/alerts/${id}/handled`, staff, { note: 'x'.repeat(501) }))
      .status,
    400,
  );
  const done = await post(`/alerts/${id}/handled`, staff, {
    note: 'Owner rolled it.',
  });
  assert.equal(done.status, 200);
  assert.deepEqual((await done.json()).data, { result: 'handled' });
  const twice = await post(`/alerts/${id}/handled`, staff, {});
  assert.deepEqual((await twice.json()).data, { result: 'already' });
  assert.equal(
    (await post(`/alerts/${randomUUID()}/handled`, staff, {})).status,
    404,
  );
  assert.equal(
    (await post(`/alerts/not-a-uuid/handled`, staff, {})).status,
    404,
  );
  const audits = await q(
    `SELECT reason FROM audit_events WHERE action = 'api_key_alert.handled'`,
  );
  assert.deepEqual(audits, [{ reason: 'Owner rolled it.' }]);
  const open = (await (await get('/alerts?show=not_handled', viewer)).json())
    .data;
  assert.equal(open.alerts.length, 0);
  assert.equal(open.notHandled, 0);
});

test('without developers.view or manage every route is refused', async () => {
  const session = await without('developers.view', 'developers.manage');
  for (const path of ['/overview', '/alerts'])
    assert.equal((await get(path, session)).status, 403, path);
  assert.equal(
    (await post(`/alerts/${randomUUID()}/handled`, session, {})).status,
    403,
  );
});

test('a browser refusal twice in a day records one alert', async () => {
  const key = await liveKey();
  await db.refuseBrowserKey(database.db, sealing, { keyUuid: key.uuid });
  await db.refuseBrowserKey(database.db, sealing, { keyUuid: key.uuid });
  const staff = await owner();
  const body = (await (await get('/alerts', staff)).json()).data;
  assert.deepEqual(
    body.alerts.map((a) => [a.kind, a.outcome, a.ownerEmailed]),
    [['browser', 'refused_browser', true]],
  );
});

test('key lookup: by start and last four (that mode and kind, case-sensitive), by key id, at most 20', async () => {
  const live = await liveKey('Shop server');
  const last4 = live.key.slice(-4);
  const viewer = await without('developers.manage');
  const found = await get(
    `/keys?start=tm_live_sk_&last4=${encodeURIComponent(last4)}`,
    viewer,
  );
  assert.equal(found.status, 200);
  const rows = (await found.json()).data;
  assert.deepEqual(
    rows.map((r) => [r.keyId, r.start, r.last4, r.ownerHandle, r.state]),
    [[live.id, 'tm_live_sk_', last4, ADA.handle, 'working']],
  );
  assert.doesNotMatch(JSON.stringify(rows), new RegExp(live.key));
  // Round 1 (board O2): the owner, for Reveal… and Open the owner in People; the email masked.
  const [{ email }] = await q('SELECT email FROM users WHERE id = $1', [
    ADA.userId,
  ]);
  assert.equal(rows[0].ownerUserId, ADA.userId);
  assert.equal(
    rows[0].ownerEmail,
    email ? `${email[0]}•••@${email.split('@')[1]}` : null,
  );
  if (email) assert.doesNotMatch(JSON.stringify(rows), new RegExp(email));
  assert.equal(rows[0].revokedBy, null);
  assert.equal(rows[0].revokedNote, null);
  assert.equal(rows[0].revokeEmailed, false);
  assert.equal(rows[0].issueId, null);
  // Another kind or mode with the same last four: nothing.
  for (const start of ['tm_live_pk_', 'tm_test_sk_'])
    assert.deepEqual(
      (await (await get(`/keys?start=${start}&last4=${last4}`, viewer)).json())
        .data,
      [],
      start,
    );
  // Case matters.
  const flipped = [...last4]
    .map((c) => (c === c.toLowerCase() ? c.toUpperCase() : c.toLowerCase()))
    .join('');
  if (flipped !== last4)
    assert.deepEqual(
      (
        await (
          await get(`/keys?start=tm_live_sk_&last4=${flipped}`, viewer)
        ).json()
      ).data,
      [],
    );
  const byId = (await (await get(`/keys?keyId=${live.id}`, viewer)).json())
    .data;
  assert.equal(byId[0].keyId, live.id);
  // A whole key, or both ways at once, is refused.
  assert.equal(
    (
      await get(
        `/keys?start=tm_live_sk_&last4=${encodeURIComponent(live.key)}`,
        viewer,
      )
    ).status,
    400,
  );
  assert.equal(
    (
      await get(
        `/keys?keyId=${live.id}&start=tm_live_sk_&last4=${last4}`,
        viewer,
      )
    ).status,
    400,
  );
  // 21 matches: the 20 newest.
  for (let i = 0; i < 21; i += 1)
    await q(
      `INSERT INTO api_keys (id, public_id, user_id, name, mode, kind, secret_hash, last4, scopes, created_at)
       VALUES (gen_random_uuid(), $1, $2, 'Bulk', 'test', 'secret', $3, 'Zz99', ARRAY['pages:read'], now() - make_interval(secs => $4))`,
      [
        `key_${randomUUID().replaceAll('-', '').slice(0, 24)}`,
        ADA.userId,
        Buffer.from(
          randomUUID().replaceAll('-', '') + randomUUID().replaceAll('-', ''),
          'hex',
        ),
        i,
      ],
    );
  const many = (
    await (await get('/keys?start=tm_test_sk_&last4=Zz99', viewer)).json()
  ).data;
  assert.equal(many.length, 20);
});

test('staff revoke: developers.manage, a reason and a note; once, one email, the key stops at once', async () => {
  const live = await liveKey();
  const viewer = await without('developers.manage');
  const body = { reason: 'leaked', note: 'Found in a public gist.' };
  assert.equal(
    (await post(`/keys/${live.id}/revoke`, viewer, body)).status,
    403,
  );
  const staff = await owner();
  assert.equal(
    (await post(`/keys/${live.id}/revoke`, staff, { reason: 'leaked' })).status,
    400,
    'the note is needed',
  );
  assert.equal(
    (
      await post(`/keys/${live.id}/revoke`, staff, {
        ...body,
        reason: 'github',
      })
    ).status,
    400,
    'github is not a staff reason',
  );
  const done = await post(`/keys/${live.id}/revoke`, staff, body);
  assert.equal(done.status, 200);
  assert.deepEqual((await done.json()).data, { result: 'revoked' });
  const again = await post(`/keys/${live.id}/revoke`, staff, body);
  assert.deepEqual((await again.json()).data, { result: 'already' });
  assert.equal(
    (await post(`/keys/key_${'0'.repeat(24)}/revoke`, staff, body)).status,
    404,
  );
  const [row] = await q(
    'SELECT revoked_at, revoked_by, revoked_reason FROM api_keys WHERE id = $1',
    [live.uuid],
  );
  assert.ok(row.revoked_at);
  assert.ok(row.revoked_by);
  assert.equal(row.revoked_reason, 'leaked');
  const mails = await q(
    `SELECT type FROM mail_messages WHERE type = 'api_key_revoked_by_staff'`,
  );
  assert.equal(mails.length, 1);
  const audits = await q(
    `SELECT subject_id, reason FROM audit_events WHERE action = 'api_key.staff_revoke'`,
  );
  assert.equal(audits.length, 1);
  assert.equal(audits[0].subject_id, live.id);
  assert.ok(audits[0].reason.startsWith('Found in a public gist.'));
  // The public API reads the key from the database on every call: it no longer works.
  const found = await db.findApiKeyByHash(database.db, db.hashApiKey(live.key));
  assert.ok(found.revokedAt);
  const shown = (await (await get(`/keys?keyId=${live.id}`, staff)).json())
    .data;
  assert.equal(shown[0].state, 'revoked');
  assert.equal(shown[0].revokedReason, 'leaked');
  // Who revoked it (board O2's revoked line), masked as everywhere in Ops.
  const [{ email: staffEmail }] = await q(
    'SELECT email FROM users WHERE id = $1',
    [row.revoked_by],
  );
  assert.equal(
    shown[0].revokedBy,
    staffEmail ? `${staffEmail[0]}•••@${staffEmail.split('@')[1]}` : 'Staff',
  );
  // Board O2's revoked line: the note staff wrote, and whether the owner was emailed.
  assert.equal(shown[0].revokedNote, 'Found in a public gist.');
  assert.equal(typeof shown[0].revokeEmailed, 'boolean');
});

test('a paused key names its issue (board O2 "Open the issue")', async () => {
  const live = await liveKey('Ticket desk');
  const until = new Date(Date.now() + 3_600_000);
  await q('UPDATE api_keys SET paused_until = $1 WHERE id = $2', [
    until,
    live.uuid,
  ]);
  await db.openIssue(database.db, {
    dedupeKey: `developer_key_paused.${live.id}.${until.toISOString()}`,
    kind: 'developer_key_paused',
    subject: { userId: ADA.userId, apiKeyId: live.id },
    now: new Date(),
  });
  const [{ id }] = await q(`SELECT id FROM issues WHERE dedupe_key = $1`, [
    `developer_key_paused.${live.id}.${until.toISOString()}`,
  ]);
  const shown = (
    await (await get(`/keys?keyId=${live.id}`, await owner())).json()
  ).data;
  assert.equal(shown[0].state, 'paused');
  assert.equal(shown[0].issueId, id);
});
