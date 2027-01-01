import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { startTelemetry } from '../../packages/observability/dist/index.js';
import { InMemorySpanExporter } from '../../packages/observability/dist/testing.js';
import { openTestDatabase } from '../../packages/database/dist/test-support.js';
import {
  DEMO_PROFILES,
  ensureOwnerRole,
  seedDemoProfiles,
} from '../../packages/database/dist/index.js';
import {
  seedBusiness,
  seedManager,
} from '../../packages/database/test/integration/business-fixtures.mjs';
import {
  WEB,
  browserHeaders,
  opsSignIn,
  setSwitch,
  signIn,
  startStack,
} from './helpers.mjs';

// Business Pro's new names through the API (ADR-0030). The database tests prove the rules; this proves
// the routes, the switch, and who may use them.
startTelemetry({
  serviceName: 'tipme-integration',
  sampleRatio: 1,
  spanExporter: new InMemorySpanExporter(),
});

const [ADA, TOBI] = DEMO_PROFILES;
const SWITCHES = ['business', 'business_pro', 'business_pro_extras'];
const REASON = 'Checked the sign outside and its CAC name.';
let database;
let stack;
let ada;
let tobi;
let staff;
let business;
let mine;
let ops;
before(async () => {
  database = await openTestDatabase();
  await database.reset();
  await seedDemoProfiles(database.db);
  await ensureOwnerRole(database.db);
  stack = await startStack({
    databaseUrl: database.url,
    apiEnv: {
      WEB_ORIGIN: WEB,
      RATE_LIMIT_AUTH_PER_HOUR: '1000',
      RATE_LIMIT_OPS_REQUEST_PER_HOUR: '1000',
    },
  });
  ada = await signIn(stack.api, ADA.phone);
  tobi = await signIn(stack.api, TOBI.phone);
  staff = await opsSignIn(stack.api, database.db, '+2348037772001');
});
beforeEach(async () => {
  for (const key of SWITCHES) await setSwitch(database.pool, key, true);
  business = await seedBusiness(database, {
    owner: ADA.userId,
    name: 'Mama Put',
  });
  await seedManager(database, {
    businessId: business.businessId,
    userId: TOBI.userId,
    locationId: business.locations[0].id,
  });
  await database.pool.query(`UPDATE businesses SET plan = 'pro'`);
  mine = `/v1/me/businesses/${business.businessId}`;
  ops = `/v1/ops/businesses/${business.businessId}`;
});
after(async () => {
  await stack.stop();
  await database.close();
});

const call = (path, { method = 'GET', who = ada, body } = {}) =>
  fetch(`${stack.api}${path}`, {
    method,
    headers: browserHeaders(who.cookie),
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
const post = (path, body = {}, who = ada) =>
  call(path, { method: 'POST', body, who });
const code = async (response) => (await response.json()).error.code;
const data = async (response) => {
  assert.equal(response.status, 200, await response.clone().text());
  return (await response.json()).data;
};
const ask = (name, who) => post(`${mine}/name-changes`, { name }, who);
const shown = async () =>
  (await data(await fetch(`${stack.api}/v1/b/${business.slug}`))).business.name;

test('an owner asks, staff approve it, and customers see the new name', async () => {
  assert.equal((await data(await call(mine))).nameChange.left, 3);
  const { waiting } = await data(await ask('  Mama  Put Kitchen '));
  assert.equal(waiting.name, 'Mama Put Kitchen');
  assert.deepEqual((await data(await call(mine))).nameChange.waiting, waiting);
  assert.equal(
    await code(await ask('Mama Put Grill')),
    'BUSINESS_NAME_WAITING',
  );
  assert.equal(await shown(), 'Mama Put');

  const seen = await data(await call(ops, { who: staff }));
  assert.equal(seen.nameChange.id, waiting.id);
  const decide = `${ops}/name-changes/${waiting.id}/approve`;
  // Nobody outside the team, whoever owns it.
  assert.ok(
    [401, 403, 404].includes((await post(decide, { reason: REASON })).status),
  );
  const done = await data(await post(decide, { reason: REASON }, staff));
  assert.equal(done.name, 'Mama Put Kitchen');
  assert.equal(done.nameChange, null);
  // The only person who can is told they acted alone.
  assert.equal(done.actedAlone, true);
  assert.equal(await shown(), 'Mama Put Kitchen');
  const again = await post(decide, { reason: REASON }, staff);
  assert.equal(await code(again), 'VALIDATION_FAILED');
});

test('staff refuse one with a reason of ours, and its issue closes only here', async () => {
  const { waiting } = await data(await ask('Mama Put Hilton'));
  const {
    rows: [issue],
  } = await database.pool.query(
    `SELECT id FROM issues WHERE kind = 'business_rename' AND status = 'open' AND subject->>'businessId' = $1`,
    [business.businessId],
  );
  const closed = await post(
    `/v1/ops/issues/${issue.id}/resolve`,
    { reason: REASON },
    staff,
  );
  assert.equal(closed.status, 409);
  assert.equal(await code(closed), 'ISSUE_BUSINESS_NAME_DECIDE');

  const refuse = `${ops}/name-changes/${waiting.id}/refuse`;
  const bare = await post(refuse, { reason: REASON }, staff);
  assert.equal(await code(bare), 'VALIDATION_FAILED');
  const after = await data(
    await post(refuse, { reason: REASON, refusal: 'other_business' }, staff),
  );
  assert.equal(after.nameChange, null);
  assert.equal(after.name, 'Mama Put');
  assert.deepEqual((await data(await call(mine))).nameChange.refused, {
    name: 'Mama Put Hilton',
    refusal: 'other_business',
  });
});

test('an owner takes it back; a place’s manager and a stranger see none of it', async () => {
  const { waiting } = await data(await ask('Mama Put Kitchen'));
  const cancel = `${mine}/name-changes/${waiting.id}/cancel`;
  assert.equal(
    (await data(await call(mine, { who: tobi }))).nameChange,
    undefined,
  );
  for (const [who, status] of [
    [tobi, 403],
    [staff, 404],
  ]) {
    assert.equal((await ask('Tobi’s', who)).status, status);
    assert.equal((await post(cancel, {}, who)).status, status);
  }
  const state = await data(await post(cancel));
  assert.equal(state.waiting, null);
  assert.equal(state.left, 3);
});

test('with the switch off nothing of it is there, and Free can only look', async () => {
  await database.pool.query(`UPDATE businesses SET plan = 'free'`);
  assert.equal((await data(await call(mine))).nameChange.left, 3);
  assert.equal(
    await code(await ask('Mama Put Kitchen')),
    'BUSINESS_PRO_REQUIRED',
  );
  for (const name of ['', 'x'.repeat(81), 'mamaput.com', 'Call 08031234567'])
    assert.equal(await code(await ask(name)), 'VALIDATION_FAILED', name);
  await setSwitch(database.pool, 'business_pro_extras', false);
  assert.equal((await data(await call(mine))).nameChange, undefined);
  assert.equal((await ask('Mama Put Kitchen')).status, 404);
});
