import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { after, before, test } from 'node:test';
import { totpAt } from '../../packages/domain/dist/index.js';
import {
  seedOrganisation,
  seedOrganisationAccount,
  seedOrganisationBank,
  seedUser,
} from '../../packages/database/test/integration/giving-fixtures.mjs';
import { startTelemetry } from '../../packages/observability/dist/index.js';
import { InMemorySpanExporter } from '../../packages/observability/dist/testing.js';
import { openTestDatabase } from '../../packages/database/dist/test-support.js';
import * as ops from '../../packages/database/dist/index.js';
import {
  WEB,
  browserHeaders,
  opsSignIn,
  setSwitch,
  startStack,
} from './helpers.mjs';

// Giving phase 2, slice 2: the default route for new organisations is a staff setting (P2-2); an
// organisation's route is switched by a serious action, and staff can open its own account.
startTelemetry({
  serviceName: 'tipme-integration',
  sampleRatio: 1,
  spanExporter: new InMemorySpanExporter(),
});

const [ADA] = ops.DEMO_PROFILES;
const REASON = 'Most organisations want their own account here';

let database;
let stack;
let revalidateServer;
const revalidations = [];
const q = (text, values = []) =>
  database.pool.query(text, values).then((result) => result.rows);

before(async () => {
  database = await openTestDatabase();
  await database.reset();
  await ops.seedDemoProfiles(database.db);
  await ops.ensureOwnerRole(database.db);
  ops.registerRealSeriousActions();
  await q(
    `UPDATE users SET email = 'ada@example.com', email_verified_at = now() WHERE id = $1`,
    [ADA.userId],
  );
  revalidateServer = createServer((request, response) => {
    let raw = '';
    request.on('data', (chunk) => (raw += chunk));
    request.on('end', () => {
      revalidations.push(JSON.parse(raw));
      response.writeHead(200).end('{}');
    });
  });
  await new Promise((resolve) =>
    revalidateServer.listen(0, '127.0.0.1', resolve),
  );
  stack = await startStack({
    databaseUrl: database.url,
    apiEnv: {
      WEB_REVALIDATE_URL: `http://127.0.0.1:${revalidateServer.address().port}/api/revalidate`,
      WEB_ORIGIN: WEB,
      RATE_LIMIT_AUTH_PER_HOUR: '1000',
      RATE_LIMIT_OPS_REQUEST_PER_HOUR: '1000',
    },
  });
  await setSwitch(database.pool, 'giving', true);
});
after(async () => {
  await stack.stop();
  await database.close();
  revalidateServer.close();
});

const call = async (method, path, cookie, body) => {
  const response = await fetch(`${stack.api}${path}`, {
    method,
    headers: method === 'GET' ? { cookie } : browserHeaders(cookie),
    ...(body === undefined || method === 'GET'
      ? {}
      : { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  return { status: response.status, body: json, text };
};

let phoneSeq = 0;
async function staffWith(permissions) {
  phoneSeq += 1;
  const phone = `+23480377${String(Date.now()).slice(-3)}${String(phoneSeq).padStart(2, '0')}`;
  const session = await opsSignIn(stack.api, database.db, phone);
  const [{ id }] = await q(`SELECT id FROM users WHERE phone_e164 = $1`, [
    phone,
  ]);
  const roleId = `role_${randomUUID().slice(0, 8)}`;
  await q(`INSERT INTO roles (id, name) VALUES ($1, $1)`, [roleId]);
  for (const permission of permissions)
    await q(
      `INSERT INTO role_permissions (role_id, permission) VALUES ($1, $2)`,
      [roleId, permission],
    );
  await q(`UPDATE staff SET role_id = $2 WHERE user_id = $1`, [id, roleId]);
  await q(`UPDATE ops_sessions SET last_totp_at = now() WHERE user_id = $1`, [
    id,
  ]);
  return { cookie: session.cookie, id, secret: session.secret };
}

const register = async () =>
  (
    await ops.registerOrganisation(database.db, ADA.userId, {
      name: 'Grace Assembly',
      slug: `grace-${randomUUID().slice(0, 8)}`,
      type: 'church',
      contactName: 'Grace Nwosu',
      contactEmail: 'grace.nwosu@example.com',
    })
  ).id;
const routeOf = async (id) =>
  (
    await q(`SELECT giving_route FROM giving_organisations WHERE id = $1`, [id])
  )[0].giving_route;

test('a new organisation starts on the default route while giving_collect is on, and on direct while it is off', async () => {
  const staff = await staffWith(['giving.manage', 'giving.route']);
  await setSwitch(database.pool, 'giving_collect', true);
  const first = await call('GET', '/v1/ops/giving/default-route', staff.cookie);
  assert.equal(first.status, 200, first.text);
  assert.deepEqual(first.body.data, {
    route: 'collect',
    collectOn: true,
    history: [],
  });
  const set = await call('POST', '/v1/ops/giving/default-route', staff.cookie, {
    route: 'direct',
    reason: REASON,
  });
  assert.equal(set.status, 200, set.text);
  assert.equal(set.body.data.route, 'direct');
  assert.equal(set.body.data.history.length, 1);
  assert.equal(set.body.data.history[0].reason, REASON);
  assert.equal(await routeOf(await register()), 'direct');
  await call('POST', '/v1/ops/giving/default-route', staff.cookie, {
    route: 'collect',
    reason: REASON,
  });
  assert.equal(await routeOf(await register()), 'collect');
  await setSwitch(database.pool, 'giving_collect', false);
  const off = await call('GET', '/v1/ops/giving/default-route', staff.cookie);
  assert.equal(off.body.data.collectOn, false);
  assert.equal(off.body.data.route, 'collect');
  assert.equal(await routeOf(await register()), 'direct');
  await setSwitch(database.pool, 'giving_collect', true);
});

test('only giving.route changes the default', async () => {
  const manager = await staffWith(['giving.manage']);
  const read = await call(
    'GET',
    '/v1/ops/giving/default-route',
    manager.cookie,
  );
  assert.equal(read.status, 200, read.text);
  const denied = await call(
    'POST',
    '/v1/ops/giving/default-route',
    manager.cookie,
    { route: 'direct', reason: REASON },
  );
  assert.equal(denied.status, 403);
  const stranger = await staffWith(['search.view']);
  assert.equal(
    (await call('GET', '/v1/ops/giving/default-route', stranger.cookie)).status,
    403,
  );
  const router = await staffWith(['giving.route']);
  const bad = await call(
    'POST',
    '/v1/ops/giving/default-route',
    router.cookie,
    {
      route: 'elsewhere',
      reason: REASON,
    },
  );
  assert.equal(bad.status, 400);
});

// ---- Switching an organisation's route (Task 8) ----

const base = (id) => `/v1/ops/giving/organisations/${id}/route`;
const routers = ['giving.manage', 'giving.route'];

/**
 * A verified organisation on You collect with a ready merchant account on the pretend provider, and
 * (slice 3a merged after this suite) a receive-only account with a checked bank, so You collect is
 * ready too.
 */
async function seedVerified(options = {}) {
  const ownerId = await seedUser(database.pool);
  await q(
    `UPDATE users SET email = $2, email_verified_at = now() WHERE id = $1`,
    [ownerId, `owner.${randomUUID().slice(0, 8)}@example.com`],
  );
  const org = await seedOrganisation(database.pool, {
    ownerId,
    route: 'collect',
    ...options,
  });
  const receiveOnly = await seedOrganisationAccount(
    database.pool,
    org.organisationId,
    { receiveOnly: true },
  );
  await seedOrganisationBank(database.pool, org.organisationId, {
    paymentAccountId: receiveOnly,
  });
  return { ...org, ownerId };
}
const approve = async (requestId, approver) => {
  await q(`UPDATE staff_totp SET last_step = NULL WHERE user_id = $1`, [
    approver.id,
  ]);
  await q(`UPDATE ops_sessions SET last_totp_at = now() WHERE user_id = $1`, [
    approver.id,
  ]);
  return call(
    'POST',
    `/v1/ops/approvals/${requestId}/approve`,
    approver.cookie,
    {
      code: totpAt(approver.secret, BigInt(Math.floor(Date.now() / 30_000))),
    },
  );
};
const count = async (text, values = []) => (await q(text, values))[0].n;
const switchesOf = (id) =>
  count(
    `SELECT count(*)::int n FROM giving_route_switches WHERE organisation_id = $1`,
    [id],
  );

test('a switch waits for a second person, and their approval switches it', async () => {
  await setSwitch(database.pool, 'giving_collect', true);
  const first = await staffWith(routers);
  const second = await staffWith(routers);
  const org = await seedVerified();
  const [{ slug }] = await q(
    `SELECT slug FROM giving_organisations WHERE id = $1`,
    [org.organisationId],
  );
  const asked = await call(
    'POST',
    `${base(org.organisationId)}/switch`,
    first.cookie,
    { to: 'direct', reason: REASON },
  );
  assert.equal(asked.status, 202, asked.text);
  assert.equal(await routeOf(org.organisationId), 'collect');
  const panel = await call('GET', base(org.organisationId), first.cookie);
  assert.equal(panel.status, 200, panel.text);
  assert.equal(panel.body.data.route, 'collect');
  assert.equal(panel.body.data.pending.to, 'direct');
  assert.deepEqual(panel.body.data.ready, { direct: true, collect: true });
  assert.equal(panel.body.data.accounts.merchant.status, 'ACTIVE');
  assert.equal(panel.body.data.accounts.receiveOnly.status, 'ACTIVE');
  revalidations.length = 0;
  const approved = await approve(asked.body.data.requestId, second);
  assert.equal(approved.status, 200, approved.text);
  assert.equal(approved.body.data.status, 'approved');
  assert.equal(await routeOf(org.organisationId), 'direct');
  const after = await call('GET', base(org.organisationId), first.cookie);
  assert.equal(after.body.data.pending, null);
  assert.equal(after.body.data.switches.length, 1);
  const [row] = after.body.data.switches;
  assert.deepEqual(
    [row.from, row.to, row.reason],
    ['collect', 'direct', REASON],
  );
  assert.equal(row.requestedBy, `…${first.id.slice(-6)}`);
  assert.equal(row.approvedBy, `…${second.id.slice(-6)}`);
  for (let tries = 0; tries < 50 && revalidations.length === 0; tries += 1)
    await new Promise((resolve) => setTimeout(resolve, 100));
  assert.ok(revalidations.some((body) => body.giving === slug));
  assert.equal(
    await count(
      `SELECT count(*)::int n FROM notifications WHERE user_id = $1 AND kind = 'giving_route_switched'`,
      [org.ownerId],
    ),
    1,
  );
});

test('a second switch for the same organisation is refused while one waits', async () => {
  await setSwitch(database.pool, 'giving_collect', true);
  const first = await staffWith(routers);
  const second = await staffWith(routers);
  const org = await seedVerified();
  const asked = await call(
    'POST',
    `${base(org.organisationId)}/switch`,
    first.cookie,
    { to: 'direct', reason: REASON },
  );
  assert.equal(asked.status, 202, asked.text);
  const again = await call(
    'POST',
    `${base(org.organisationId)}/switch`,
    second.cookie,
    { to: 'direct', reason: REASON },
  );
  assert.equal(again.status, 409, again.text);
  assert.equal(again.body.error.code, 'GIVING_ROUTE_SWITCH_PENDING');
  assert.equal(await switchesOf(org.organisationId), 0);
});

test('an approval whose new route is no longer ready changes nothing', async () => {
  await setSwitch(database.pool, 'giving_collect', true);
  const first = await staffWith(routers);
  const second = await staffWith(routers);
  const org = await seedVerified();
  const asked = await call(
    'POST',
    `${base(org.organisationId)}/switch`,
    first.cookie,
    { to: 'direct', reason: REASON },
  );
  assert.equal(asked.status, 202, asked.text);
  await q(
    `UPDATE payment_accounts SET status = 'RESTRICTED' WHERE organisation_id = $1`,
    [org.organisationId],
  );
  const approved = await approve(asked.body.data.requestId, second);
  assert.equal(approved.status, 409, approved.text);
  assert.equal(approved.body.error.code, 'APPROVAL_STALE');
  assert.equal(approved.body.error.reason, 'facts_changed');
  assert.equal(await routeOf(org.organisationId), 'collect');
  assert.equal(await switchesOf(org.organisationId), 0);
  assert.equal(
    await count(
      `SELECT count(*)::int n FROM notifications WHERE kind = 'giving_route_switched'
          AND giving_organisation_id = $1`,
      [org.organisationId],
    ),
    0,
  );
  const [closed] = await q(
    `SELECT status FROM approval_requests WHERE id = $1`,
    [asked.body.data.requestId],
  );
  assert.equal(closed.status, 'stale');
});

test('a switch to You collect is refused while giving_collect is off, and to a route with no account', async () => {
  const router = await staffWith(routers);
  const org = await seedVerified({ route: 'direct' });
  await setSwitch(database.pool, 'giving_collect', false);
  const off = await call(
    'POST',
    `${base(org.organisationId)}/switch`,
    router.cookie,
    { to: 'collect', reason: REASON },
  );
  assert.equal(off.status, 409, off.text);
  assert.equal(off.body.error.code, 'GIVING_ROUTE_UNAVAILABLE');
  await setSwitch(database.pool, 'giving_collect', true);
  const bare = await seedVerified({ merchantAccount: false });
  const notReady = await call(
    'POST',
    `${base(bare.organisationId)}/switch`,
    router.cookie,
    { to: 'direct', reason: REASON },
  );
  assert.equal(notReady.status, 409, notReady.text);
  assert.equal(notReady.body.error.code, 'GIVING_ROUTE_NOT_READY');
  assert.equal(await routeOf(bare.organisationId), 'collect');
});

test('staff can open an organisation’s own account from ops', async () => {
  const router = await staffWith(routers);
  const org = await seedVerified({ merchantAccount: false });
  const opened = await call(
    'POST',
    `${base(org.organisationId)}/direct-account`,
    router.cookie,
    { reason: REASON },
  );
  assert.equal(opened.status, 200, opened.text);
  assert.equal(opened.body.data.accounts.merchant.status, 'ONBOARDING');
  assert.equal(opened.body.data.ready.direct, false);
  assert.equal(
    await count(
      `SELECT count(*)::int n FROM notifications WHERE user_id = $1
          AND kind = 'giving_direct_account_action_needed'`,
      [org.ownerId],
    ),
    1,
  );
  assert.equal(
    await count(
      `SELECT count(*)::int n FROM audit_events WHERE action = 'giving_direct_account.open'
          AND subject_id = $1 AND reason = $2`,
      [org.organisationId, REASON],
    ),
    1,
  );
});

test('staff check an organisation’s account again, and only with giving.manage', async () => {
  const router = await staffWith(routers);
  const org = await seedVerified({ merchantAccount: false });
  const opened = await call(
    'POST',
    `${base(org.organisationId)}/direct-account`,
    router.cookie,
    { reason: REASON },
  );
  assert.equal(opened.status, 200, opened.text);
  assert.equal(opened.body.data.ready.direct, false);
  const [account] = await q(
    `SELECT provider_account_reference AS reference FROM payment_accounts WHERE organisation_id = $1`,
    [org.organisationId],
  );
  const finished = await fetch(
    `${stack.api}/v1/mock-provider/accounts/${account.reference}`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ outcome: 'finish' }),
    },
  );
  assert.equal(finished.status, 200);
  const stranger = await staffWith(['search.view']);
  const denied = await call(
    'POST',
    `${base(org.organisationId)}/direct-account/refresh`,
    stranger.cookie,
    {},
  );
  assert.equal(denied.status, 403);
  const manager = await staffWith(['giving.manage']);
  const checked = await call(
    'POST',
    `${base(org.organisationId)}/direct-account/refresh`,
    manager.cookie,
    {},
  );
  assert.equal(checked.status, 200, checked.text);
  assert.equal(checked.body.data.accounts.merchant.status, 'ACTIVE');
  assert.equal(checked.body.data.ready.direct, true);
});

test('the panel and the default route read without a fresh code (exempt); checking again asks for one', async () => {
  const manager = await staffWith(['giving.manage']);
  const org = await seedVerified();
  await q(
    `UPDATE ops_sessions SET last_totp_at = now() - interval '1 hour' WHERE user_id = $1`,
    [manager.id],
  );
  const panel = await call('GET', base(org.organisationId), manager.cookie);
  assert.equal(panel.status, 200, panel.text);
  const route = await call(
    'GET',
    '/v1/ops/giving/default-route',
    manager.cookie,
  );
  assert.equal(route.status, 200, route.text);
  // It asks the partner and writes what it hears back, so it is not a plain read.
  const stale = await call(
    'POST',
    `${base(org.organisationId)}/direct-account/refresh`,
    manager.cookie,
    {},
  );
  assert.equal(stale.status, 403, stale.text);
  assert.equal(stale.body.error.code, 'FRESH_CODE_REQUIRED');
});

test('staff without giving.route can see the panel but not switch', async () => {
  const manager = await staffWith(['giving.manage']);
  const org = await seedVerified();
  assert.equal(
    (await call('GET', base(org.organisationId), manager.cookie)).status,
    200,
  );
  const denied = await call(
    'POST',
    `${base(org.organisationId)}/switch`,
    manager.cookie,
    { to: 'direct', reason: REASON },
  );
  assert.equal(denied.status, 403);
  const stranger = await staffWith(['search.view']);
  assert.equal(
    (await call('GET', base(org.organisationId), stranger.cookie)).status,
    403,
  );
  assert.equal(await routeOf(org.organisationId), 'collect');
});

test('a lone holder of giving.route switches alone, with the alert', async () => {
  await setSwitch(database.pool, 'giving_collect', true);
  const lone = await staffWith(routers);
  // Nobody else holds the permission now.
  await q(`UPDATE staff SET revoked_at = now() WHERE user_id <> $1`, [lone.id]);
  const org = await seedVerified();
  const done = await call(
    'POST',
    `${base(org.organisationId)}/switch`,
    lone.cookie,
    { to: 'direct', reason: REASON },
  );
  assert.equal(done.status, 200, done.text);
  assert.equal(done.body.data.actedAlone, true);
  assert.equal(done.body.data.route, 'direct');
  assert.equal(await routeOf(org.organisationId), 'direct');
  assert.equal(await switchesOf(org.organisationId), 1);
  const [row] = await q(
    `SELECT approved_by, approval_request_id FROM giving_route_switches WHERE organisation_id = $1`,
    [org.organisationId],
  );
  assert.equal(row.approved_by, null);
  assert.equal(row.approval_request_id, null);
  assert.ok(
    (await count(
      `SELECT count(*)::int n FROM audit_events WHERE action = 'serious_action.ran_alone' AND staff_user_id = $1`,
      [lone.id],
    )) >= 1,
  );
});
