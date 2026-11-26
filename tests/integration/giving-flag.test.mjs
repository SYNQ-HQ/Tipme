import assert from 'node:assert/strict';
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
  signIn,
  startStack,
} from './helpers.mjs';

// TipMe Giving, Task 1: with the `giving` switch off (the default), nothing of it shows.
startTelemetry({
  serviceName: 'tipme-integration',
  sampleRatio: 1,
  spanExporter: new InMemorySpanExporter(),
});

let database;
let stack;
before(async () => {
  database = await openTestDatabase();
  await database.reset();
  await ops.ensureOwnerRole(database.db);
  await ops.seedDemoProfiles(database.db);
  ops.registerRealSeriousActions();
  // No GIVING variable: the default is off.
  stack = await startStack({
    databaseUrl: database.url,
    apiEnv: {
      WEB_ORIGIN: WEB,
      RATE_LIMIT_AUTH_PER_HOUR: '1000',
      RATE_LIMIT_OPS_REQUEST_PER_HOUR: '1000',
    },
  });
});
after(async () => {
  await stack.stop();
  await database.close();
});

// An unknown path is already 404, so for `/v1/give/...` (Task 8) this alone asserts nothing about the
// guard (ruling G-R5). `/v1/me/giving-roles` is real from Task 3: below, with the switch on, the same
// requests answer 401 and 200, so the 404 here is the guard's.
test('with giving off, Giving paths answer as an unknown path does', async () => {
  const unknown = await fetch(`${stack.api}/v1/no-such-thing-at-all`);
  assert.equal(unknown.status, 404);
  // The error's `reference` is per request; everything else must match.
  const withoutReference = ({ error }) => ({
    error: { code: error.code, message: error.message },
  });
  const expected = withoutReference(await unknown.json());
  for (const path of ['/v1/give/anything', '/v1/me/giving-roles']) {
    const response = await fetch(`${stack.api}${path}`);
    assert.equal(response.status, 404, path);
    assert.deepEqual(withoutReference(await response.json()), expected, path);
  }
  // Signed in too: the guard answers before the session is read.
  const ada = await signIn(stack.api, ops.DEMO_PROFILES[0].phone);
  const signedIn = await fetch(`${stack.api}/v1/me/giving-roles`, {
    headers: browserHeaders(ada.cookie),
  });
  assert.equal(signedIn.status, 404);
  assert.deepEqual(withoutReference(await signedIn.json()), expected);
});

test('with giving on, /v1/me/giving-roles is there: 401 signed out, 200 signed in', async (t) => {
  await setSwitch(database.pool, 'giving', true);
  t.after(() => setSwitch(database.pool, 'giving', false));
  const signedOut = await fetch(`${stack.api}/v1/me/giving-roles`);
  assert.equal(signedOut.status, 401);
  const ada = await signIn(stack.api, ops.DEMO_PROFILES[0].phone);
  const signedIn = await fetch(`${stack.api}/v1/me/giving-roles`, {
    headers: browserHeaders(ada.cookie),
  });
  assert.equal(signedIn.status, 200);
  assert.deepEqual((await signedIn.json()).data, { organisations: [] });
});

test('/ops/switches lists giving as not built, and turning it on is refused', async () => {
  const session = await opsSignIn(stack.api, database.db, '+2348130000001');
  const call = (method, path, body) =>
    fetch(`${stack.api}${path}`, {
      method,
      headers: browserHeaders(session.cookie),
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  const { switches } = (await (await call('GET', '/v1/ops/switches')).json())
    .data;
  const giving = switches.find((s) => s.key === 'giving');
  assert.equal(giving.label, 'TipMe Giving');
  assert.equal(giving.notBuilt, true);
  assert.equal(giving.money, true);
  assert.equal(giving.on, false);
  assert.equal(giving.envName, 'GIVING');
  const refused = await call('POST', '/v1/ops/switches/giving', {
    on: true,
    reason: 'Trying it on staging today, nothing built yet',
  });
  assert.equal(refused.status, 409);
  assert.equal((await refused.json()).error.code, 'SWITCH_NOT_BUILT');
});
