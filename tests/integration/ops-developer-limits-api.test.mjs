import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { after, before, beforeEach, test } from 'node:test';
import { openTestDatabase } from '../../packages/database/dist/test-support.js';
import * as ops from '../../packages/database/dist/index.js';
import { newTotpSecret, totpAt } from '../../packages/domain/dist/index.js';
import {
  MAIL_SEAL_KEY,
  OPS_TOTP_KEY,
  WEB,
  browserHeaders,
  opsSignIn,
  startStack,
} from './helpers.mjs';

// Public API step 10 (decision 5, board O3): each plan's API limits are an admin setting. A change is
// the serious action developer_limits.change: a second person with developers.manage approves (or a
// lone holder acts alone, with the alert), pinned on the value in force, audited with from, to and
// approver. `value: null` goes back to the coded default; a cut below half needs a confirm.

const key = Buffer.from(OPS_TOTP_KEY, 'base64');
const sealing = ops.mailSealing(Buffer.from(MAIL_SEAL_KEY, 'base64'));
const REASON = 'Launch partners need more calls';
const services = () => ({
  sealing,
  authCodeSecret: 'test-auth-code-secret-of-enough-length',
});

let database;
let stack;
before(async () => {
  database = await openTestDatabase();
  await database.reset();
  await ops.ensureOwnerRole(database.db);
  ops.registerRealSeriousActions();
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
    'approval_requests',
    'outbox_events',
  ])
    await q(`DELETE FROM ${table}`);
  await database.reset();
  await ops.ensureOwnerRole(database.db);
  await q('DELETE FROM developer_limits');
});

const people = new Map();
async function person() {
  const [{ id }] = await q(
    `INSERT INTO users (id, email, email_verified_at) VALUES (gen_random_uuid(), $1, now()) RETURNING id`,
    [`dl.${randomUUID().slice(0, 8)}@example.com`],
  );
  await q(
    `INSERT INTO staff (user_id, role_id, granted_at, enrolled_at) VALUES ($1, 'owner', now(), now())`,
    [id],
  );
  const secret = newTotpSecret();
  await q(
    `INSERT INTO staff_totp (user_id, secret_enc, confirmed_at) VALUES ($1, $2, now())`,
    [id, ops.sealSecret(key, secret)],
  );
  const [{ id: sessionId }] = await q(
    `INSERT INTO sessions (id, user_id, token_sha256, created_at, last_seen_at, expires_at)
     VALUES (gen_random_uuid(), $1, $2, now(), now(), now() + interval '1 day') RETURNING id`,
    [id, randomBytes(32).toString('hex')],
  );
  const [{ id: grantId }] = await q(
    `INSERT INTO ops_sessions (id, user_id, session_id, token_sha256, created_at, last_seen_at, expires_at, last_totp_at)
     VALUES (gen_random_uuid(), $1, $2, $3, now(), now(), now() + interval '1 hour', now()) RETURNING id`,
    [id, sessionId, randomBytes(32).toString('hex')],
  );
  people.set(id, { secret, grantId });
  return id;
}

const ask = (actorId, payload) =>
  ops.requestSeriousAction(database.db, {
    name: 'developer_limits.change',
    payload,
    actorId,
    grantId: people.get(actorId).grantId,
    reason: REASON,
    services: services(),
  });
const approve = (requestId, actorId) =>
  ops.approveRequest(database.db, {
    requestId,
    actorId,
    code: totpAt(
      people.get(actorId).secret,
      BigInt(Math.floor(Date.now() / 30_000)),
    ),
    key,
    services: services(),
  });
const stored = () =>
  q('SELECT plan, name, value, reason, changed_by FROM developer_limits');
const inForce = async (plan) => ops.developerLimits(database.db, plan);

test('with a second person a change waits, then is stored with who and why on approval', async () => {
  const asker = await person();
  const approver = await person();
  const outcome = await ask(asker, {
    plan: 'free',
    name: 'requests_per_minute',
    value: 120,
  });
  assert.equal(outcome.state, 'pending');
  const [row] = await q('SELECT summary, permission FROM approval_requests');
  assert.equal(row.permission, 'developers.manage');
  assert.equal(row.summary, 'Change Free calls a minute (live) from 60 to 120');
  assert.equal((await inForce('free')).requests_per_minute, 60);
  const waiting = await ops.waitingDeveloperLimitChanges(database.db);
  assert.equal(waiting.length, 1);
  assert.equal(waiting[0].from, 60);
  assert.equal(waiting[0].to, 120);
  // Fix round 1 (board O3): the asker sees Cancel request, anyone else Hold to approve.
  assert.equal(waiting[0].mine, false);
  const forAsker = await ops.waitingDeveloperLimitChanges(database.db, asker);
  assert.equal(forAsker[0].mine, true);
  const forApprover = await ops.opsDeveloperLimits(database.db, approver);
  assert.equal(forApprover.waiting[0].mine, false);
  await assert.rejects(approve(outcome.requestId, asker));
  const done = await approve(outcome.requestId, approver);
  assert.equal(done.status, 'approved', JSON.stringify(done));
  assert.deepEqual(await stored(), [
    {
      plan: 'free',
      name: 'requests_per_minute',
      value: 120,
      reason: REASON,
      changed_by: asker,
    },
  ]);
  assert.equal((await inForce('free')).requests_per_minute, 120);
  const [change] = await ops.developerLimitHistory(database.db);
  assert.equal(change.from, 60);
  assert.equal(change.to, 120);
  assert.equal(change.reason, REASON);
  assert.match(change.approvedBy, /@example\.com$/);
  assert.doesNotMatch(change.approvedBy, /^dl\./);
  // Review m6: who changed it is a masked email, named for what it is.
  assert.match(change.changedBy, /•••@example\.com$/);
  assert.equal('staffUserId' in change, false);
});

test('acted alone when nobody else holds developers.manage; null goes back to the default', async () => {
  const lone = await person();
  const set = await ask(lone, {
    plan: 'pro',
    name: 'webhook_endpoints',
    value: 8,
  });
  assert.equal(set.state, 'ran', JSON.stringify(set));
  assert.equal((await inForce('pro')).webhook_endpoints, 8);
  const back = await ask(lone, {
    plan: 'pro',
    name: 'webhook_endpoints',
    value: null,
  });
  assert.equal(back.state, 'ran', JSON.stringify(back));
  assert.deepEqual(await stored(), []);
  assert.equal((await inForce('pro')).webhook_endpoints, 5);
  // Back to the default again changes nothing: refused.
  await assert.rejects(
    ask(lone, { plan: 'pro', name: 'webhook_endpoints', value: null }),
  );
});

test('two requests on one limit: the second goes stale once the first is approved', async () => {
  const a = await person();
  const b = await person();
  const first = await ask(a, {
    plan: 'free',
    name: 'requests_per_day',
    value: 6000,
  });
  const second = await ask(b, {
    plan: 'free',
    name: 'requests_per_day',
    value: 7000,
  });
  assert.equal(first.state, 'pending');
  assert.equal(second.state, 'pending');
  assert.equal((await approve(first.requestId, b)).status, 'approved');
  const late = await approve(second.requestId, a);
  assert.notEqual(late.status, 'approved', JSON.stringify(late));
  assert.equal((await inForce('free')).requests_per_day, 6000);
});

test('a cut below half needs the confirm, at request time and at act time', async () => {
  const lone = await person();
  await q(
    `INSERT INTO developer_limits (plan, name, value, reason) VALUES ('business_pro', 'requests_per_minute', 600, 'seed')`,
  );
  await assert.rejects(
    ask(lone, { plan: 'business_pro', name: 'requests_per_minute', value: 30 }),
    (error) => error.code === 'DEVELOPER_LIMITS_CONFIRM_REQUIRED',
  );
  const ok = await ask(lone, {
    plan: 'business_pro',
    name: 'requests_per_minute',
    value: 30,
    confirmLargeChange: true,
  });
  assert.equal(ok.state, 'ran', JSON.stringify(ok));
  assert.equal((await inForce('business_pro')).requests_per_minute, 30);
});

test('the Limits routes: read with developers.view, change with developers.manage and the waiting note', async () => {
  const session = await opsSignIn(
    stack.api,
    database.db,
    `+23486${String(Date.now()).slice(-8)}`,
  );
  await person();
  const read = await fetch(`${stack.api}/v1/ops/developers/limits`, {
    headers: browserHeaders(session.cookie),
  });
  assert.equal(read.status, 200);
  const data = (await read.json()).data;
  assert.deepEqual(
    data.plans.free
      .slice(0, 2)
      .map((r) => [r.name, r.value, r.default, r.changed]),
    [
      ['requests_per_minute', 60, 60, false],
      ['requests_per_day', 5000, 5000, false],
    ],
  );
  assert.equal(data.plans.free.length, 9);
  assert.deepEqual(data.bounds, { min: 1, max: 1_000_000 });
  const change = await fetch(`${stack.api}/v1/ops/developers/limits`, {
    method: 'POST',
    headers: browserHeaders(session.cookie),
    body: JSON.stringify({
      plan: 'free',
      name: 'requests_per_minute',
      value: 120,
      reason: REASON,
    }),
  });
  assert.equal(change.status, 202, await change.clone().text());
  const after = (
    await (
      await fetch(`${stack.api}/v1/ops/developers/limits`, {
        headers: browserHeaders(session.cookie),
      })
    ).json()
  ).data;
  assert.equal(after.waiting.length, 1);
  assert.equal(after.waiting[0].to, 120);
  const big = await fetch(`${stack.api}/v1/ops/developers/limits`, {
    method: 'POST',
    headers: browserHeaders(session.cookie),
    body: JSON.stringify({
      plan: 'free',
      name: 'requests_per_day',
      value: 10,
      reason: REASON,
    }),
  });
  assert.equal(big.status, 400);
  assert.equal(
    (await big.json()).error.code,
    'DEVELOPER_LIMITS_CONFIRM_REQUIRED',
  );
  const tooBig = await fetch(`${stack.api}/v1/ops/developers/limits`, {
    method: 'POST',
    headers: browserHeaders(session.cookie),
    body: JSON.stringify({
      plan: 'free',
      name: 'requests_per_day',
      value: 1_000_001,
      reason: REASON,
    }),
  });
  assert.equal(tooBig.status, 400);
});
