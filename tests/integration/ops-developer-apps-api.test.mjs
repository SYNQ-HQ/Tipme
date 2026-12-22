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

// Public API step 8, Task 10: Ops → Developers → Apps (boards A7–A8, decisions 11 and 12). Read with
// developers.view; approve, reject, suspend and restore with developers.manage, a fresh code and
// (except approve) a reason, audited, and the developer emailed each decision. Made-up apps only.

const [ADA, TOBI] = db.DEMO_PROFILES;
const sealing = db.mailSealing(Buffer.from(MAIL_SEAL_KEY, 'base64'));
const BASE = '/v1/ops/developers/apps';

let database;
let stack;
before(async () => {
  database = await openTestDatabase();
  await database.reset();
  await db.ensureOwnerRole(database.db);
  stack = await startStack({
    databaseUrl: database.url,
    apiEnv: { WEB_ORIGIN: WEB, RATE_LIMIT_AUTH_PER_HOUR: '1000' },
  });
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
  await setSwitch(database.pool, 'oauth_apps', true);
  await q(
    `UPDATE users SET email = 'tobi.dev@example.com', email_verified_at = now() WHERE id = $1`,
    [TOBI.userId],
  );
});

const appInput = (extra = {}) => ({
  name: 'Example Books',
  logoUploadId: null,
  kind: 'server',
  website: 'https://books.example.com',
  privacyUrl: 'https://books.example.com/privacy',
  redirectUris: ['https://books.example.com/oauth/tipme'],
  returnUrls: [],
  scopes: ['pages:read', 'tips:read'],
  webhookUrlTest: null,
  webhookUrlLive: null,
  description: '',
  ...extra,
});

/** Tobi's app, sent for review. */
async function sentApp() {
  const made = await db.createOAuthApp(database.db, sealing, {
    ownerUserId: TOBI.userId,
    input: appInput(),
  });
  await db.sendForReview(database.db, {
    ownerUserId: TOBI.userId,
    clientId: made.app.clientId,
    note: 'Please review: a bookshop.',
  });
  return made.app.clientId;
}

const owner = () =>
  opsSignIn(stack.api, database.db, `+23488${String(Date.now()).slice(-8)}`);

async function viewOnly() {
  const phone = `+23489${String(Date.now()).slice(-8)}`;
  const session = await opsSignIn(stack.api, database.db, phone);
  const role = `role_${randomUUID().slice(0, 8)}`;
  await q(`INSERT INTO roles (id, name) VALUES ($1, $1)`, [role]);
  await q(
    `INSERT INTO role_permissions (role_id, permission)
     SELECT $1, permission FROM role_permissions WHERE role_id = 'owner' AND permission <> 'developers.manage'`,
    [role],
  );
  await q(
    `UPDATE staff SET role_id = $1 WHERE user_id = (SELECT id FROM users WHERE phone_e164 = $2)`,
    [role, phone],
  );
  return session;
}

const get = (path, session) =>
  fetch(`${stack.api}${path}`, { headers: browserHeaders(session.cookie) });
const act = (clientId, action, session, body = {}) =>
  fetch(`${stack.api}${BASE}/${clientId}/${action}`, {
    method: 'POST',
    headers: browserHeaders(session.cookie),
    body: JSON.stringify(body),
  });
const mails = () =>
  q(
    `SELECT type, user_id FROM mail_messages WHERE type = 'developer_app_review' ORDER BY created_at`,
  );
const audits = () =>
  q(
    `SELECT action, reason FROM audit_events WHERE action LIKE 'developer_app.%' ORDER BY created_at`,
  );

test('view-only staff read the queue and the app, and every action is refused', async () => {
  const clientId = await sentApp();
  const session = await viewOnly();
  const list = await get(BASE, session);
  assert.equal(list.status, 200);
  const rows = (await list.json()).data;
  assert.equal(rows.length, 1);
  assert.equal(rows[0].clientId, clientId);
  assert.equal(rows[0].ownerHandle, TOBI.handle);
  assert.doesNotMatch(JSON.stringify(rows), /@example\.com/);
  const one = await get(`${BASE}/${clientId}`, session);
  assert.equal(one.status, 200);
  const page = await one.json();
  assert.doesNotMatch(JSON.stringify(page), /tobi\.dev@/);
  // Step 9, board F9: the sheet's custom rate section reads the app's id, fee and rate.
  const [{ id: appId }] = await q(
    `SELECT id FROM oauth_apps WHERE client_id = $1`,
    [clientId],
  );
  assert.deepEqual(page.data.appFees, {
    appId,
    fee: { kind: 'none' },
    customFeeBps: null,
    agreement: null,
  });
  for (const action of ['approve', 'reject', 'suspend', 'restore'])
    assert.equal(
      (await act(clientId, action, session, { reason: 'No' })).status,
      403,
      action,
    );
});

test('approve: reviewed, audited, emailed', async () => {
  const clientId = await sentApp();
  const session = await owner();
  const done = await act(clientId, 'approve', session);
  assert.equal(done.status, 200);
  const [app] = await q(
    'SELECT review_state, reviewed_at, reviewed_by FROM oauth_apps WHERE client_id = $1',
    [clientId],
  );
  assert.equal(app.review_state, 'reviewed');
  assert.ok(app.reviewed_at);
  assert.ok(app.reviewed_by);
  assert.deepEqual(
    (await audits()).map((a) => a.action),
    ['developer_app.approved'],
  );
  assert.deepEqual(await mails(), [
    { type: 'developer_app_review', user_id: TOBI.userId },
  ]);
});

test('reject and suspend need a reason; suspend stops the tokens; restore brings it back', async () => {
  const clientId = await sentApp();
  const session = await owner();
  assert.equal((await act(clientId, 'reject', session)).status, 400);
  assert.equal(
    (await act(clientId, 'reject', session, { reason: 'x'.repeat(501) }))
      .status,
    400,
  );
  assert.equal(
    (
      await act(clientId, 'reject', session, {
        reason: 'The privacy link is broken.',
      })
    ).status,
    200,
  );
  assert.equal(
    (
      await q('SELECT review_state FROM oauth_apps WHERE client_id = $1', [
        clientId,
      ])
    )[0].review_state,
    'rejected',
  );
  // A connection, then a suspension: the grant is cut.
  const app = await db.findAppByClientId(database.db, clientId);
  await db.startGrant(database.db, {
    app,
    userId: ADA.userId,
    mode: 'test',
    scopes: ['pages:read'],
  });
  assert.equal((await act(clientId, 'suspend', session)).status, 400);
  assert.equal(
    (
      await act(clientId, 'suspend', session, {
        reason: 'Looks like a copy of a bank.',
      })
    ).status,
    200,
  );
  const [grant] = await q('SELECT revoked_reason FROM oauth_grants');
  assert.equal(grant.revoked_reason, 'suspended');
  assert.equal(
    (
      await act(clientId, 'restore', session, {
        reason: 'Checked with the maker.',
      })
    ).status,
    200,
  );
  const [back] = await q('SELECT revoked_at FROM oauth_grants');
  assert.equal(back.revoked_at, null);
  assert.deepEqual(
    (await audits()).map((a) => a.action),
    [
      'developer_app.rejected',
      'developer_app.suspended',
      'developer_app.restored',
    ],
  );
  assert.equal((await mails()).length, 3);
});

test('switch off: the routes are unknown', async () => {
  await setSwitch(database.pool, 'oauth_apps', false);
  const session = await owner();
  assert.equal((await get(BASE, session)).status, 404);
});

test('fix round 1: the app page carries its history; view-only staff run the URL check, which never blocks', async () => {
  const clientId = await sentApp();
  const session = await owner();
  assert.equal(
    (await act(clientId, 'reject', session, { reason: 'No privacy page' }))
      .status,
    200,
  );
  const one = (await (await get(`${BASE}/${clientId}`, session)).json()).data;
  assert.deepEqual(
    one.history.map((h) => [h.action, h.reason]),
    [['rejected', 'No privacy page']],
  );
  const viewer = await viewOnly();
  const checked = await get(`${BASE}/${clientId}/url-check`, viewer);
  assert.equal(checked.status, 200);
  const { data } = await checked.json();
  assert.equal(data.website.url, 'https://books.example.com');
  assert.equal(data.privacyUrl.url, 'https://books.example.com/privacy');
  // The made-up host never answers here; the check says why and the app can still be approved.
  for (const result of [data.website, data.privacyUrl]) {
    assert.equal(typeof result.reachable, 'boolean');
    if (!result.reachable) assert.ok(result.problem);
  }
  assert.equal((await get(`${BASE}/nope/url-check`, viewer)).status, 404);
});
