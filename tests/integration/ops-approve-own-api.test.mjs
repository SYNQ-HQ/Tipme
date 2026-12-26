import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { openTestDatabase } from '../../packages/database/dist/test-support.js';
import * as ops from '../../packages/database/dist/index.js';
import { browserHeaders, opsSignIn, startStack } from './helpers.mjs';

// Over real HTTP, on a test copy (RELEASE_KIND=test, as staging is): one person can ask for a
// serious action and approve it themselves (owner, 26 Dec 2026). ops-approvals.test.mjs has the
// other side: on any other copy the route is not there.

let stack;
let database;
let asker;
let other;
before(async () => {
  database = await openTestDatabase();
  await database.reset();
  await ops.ensureOwnerRole(database.db);
  stack = await startStack({
    databaseUrl: database.url,
    apiEnv: { RATE_LIMIT_AUTH_PER_HOUR: '1000', RELEASE_KIND: 'test' },
  });
  asker = await opsSignIn(stack.api, database.db, '+2348037771901');
  other = await opsSignIn(stack.api, database.db, '+2348037771902');
});
after(async () => {
  await stack?.stop();
  await database?.close();
});

const call = (who, method, path, body) =>
  fetch(`${stack.api}${path}`, {
    method,
    headers:
      method === 'GET' ? { cookie: who.cookie } : browserHeaders(who.cookie),
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const ask = async () => {
  const asked = await call(asker, 'POST', '/v1/ops/switches/you_collect', {
    on: !(await ops.featureOn(database.db, 'you_collect')),
    reason: 'Trying the new screens on staging',
  });
  assert.equal(asked.status, 202, await asked.clone().text());
  return (await asked.json()).data.requestId;
};
const row = async (who, id) => {
  const listed = await call(who, 'GET', '/v1/ops/approvals');
  assert.equal(listed.status, 200);
  return (await listed.json()).data.find((r) => r.id === id);
};

test('on a test copy the one who asked approves it alone, and the audit log says so', async () => {
  const id = await ask();
  assert.equal(await ops.featureOn(database.db, 'you_collect'), false);
  assert.equal((await row(asker, id)).canApproveOwn, true);
  assert.equal((await row(other, id)).canApproveOwn, undefined);

  const approved = await call(
    asker,
    'POST',
    `/v1/ops/approvals/${id}/approve-own`,
  );
  assert.equal(approved.status, 200, await approved.clone().text());
  assert.equal(await ops.featureOn(database.db, 'you_collect'), true);
  const closed = await row(asker, id);
  assert.equal(closed.status, 'approved', 'no longer waiting');
  assert.equal(closed.canApproveOwn, undefined);

  const { rows } = await database.pool.query(
    `SELECT action FROM audit_events WHERE subject_id = $1 ORDER BY created_at`,
    [id],
  );
  const recorded = rows.map((r) => r.action);
  assert.ok(recorded.includes('serious_action.self_approved'), recorded.join());
  assert.ok(!recorded.includes('serious_action.approved'), recorded.join());
  const again = await call(
    asker,
    'POST',
    `/v1/ops/approvals/${id}/approve-own`,
  );
  assert.equal(again.status, 409, 'it runs once');
});

test('somebody else’s request is never approved this way', async () => {
  const id = await ask();
  const on = await ops.featureOn(database.db, 'you_collect');
  const refused = await call(
    other,
    'POST',
    `/v1/ops/approvals/${id}/approve-own`,
  );
  assert.equal(refused.status, 403, await refused.clone().text());
  assert.equal(await ops.featureOn(database.db, 'you_collect'), on);
  // The ordinary way still works beside it.
  const second = await call(other, 'POST', `/v1/ops/approvals/${id}/approve`, {
    code: await other.nextCode(),
  });
  assert.equal(second.status, 200, await second.clone().text());
  assert.equal(await ops.featureOn(database.db, 'you_collect'), !on);
});
