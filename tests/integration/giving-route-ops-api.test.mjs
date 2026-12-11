import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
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

// Giving phase 2, slice 2 (P2-2): the default route for new organisations is a staff setting.
startTelemetry({
  serviceName: 'tipme-integration',
  sampleRatio: 1,
  spanExporter: new InMemorySpanExporter(),
});

const [ADA] = ops.DEMO_PROFILES;
const REASON = 'Most organisations want their own account here';

let database;
let stack;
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
  stack = await startStack({
    databaseUrl: database.url,
    apiEnv: {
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
  return { cookie: session.cookie, id };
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
