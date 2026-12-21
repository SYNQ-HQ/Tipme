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

// Public API step 9 (plan Task 9, decisions 1, 8, 10; boards F8–F10): the app fee cap with who pays
// processing on it, and an app's custom TipMe rate, are serious actions needing fees.manage (a second
// person approves; a lone holder acts alone with the alert). There is no cap until one is set, and
// `developer_app_fees` refuses to turn on until then. Test-only values (1234 bps); no real cap.

const key = Buffer.from(OPS_TOTP_KEY, 'base64');
const sealing = ops.mailSealing(Buffer.from(MAIL_SEAL_KEY, 'base64'));
const REASON = 'Test-only cap for the build';
const services = (more = {}) => ({
  sealing,
  authCodeSecret: 'test-auth-code-secret-of-enough-length',
  ...more,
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
  await database.reset();
  await ops.ensureOwnerRole(database.db);
  await ops.seedDemoProfiles(database.db);
});

const people = new Map();
async function person() {
  const [{ id }] = await q(
    `INSERT INTO users (id, email, email_verified_at) VALUES (gen_random_uuid(), $1, now()) RETURNING id`,
    [`af.${randomUUID().slice(0, 8)}@example.com`],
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

const ask = (actorId, name, payload) =>
  ops.requestSeriousAction(database.db, {
    name,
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
const turnOn = (staffUserId) =>
  database.db.transaction((tx) =>
    ops.setFeatureSwitch(tx, {
      key: 'developer_app_fees',
      on: true,
      staffUserId,
      approvedBy: null,
      reason: 'Test turning app fees on',
      now: new Date(),
    }),
  );

async function newApp() {
  const [{ user_id: owner }] = await q(
    `SELECT user_id FROM profiles WHERE handle = 'tobi'`,
  );
  const id = randomUUID();
  await q(
    `INSERT INTO oauth_apps (id, client_id, owner_user_id, name, kind, website, privacy_url,
       redirect_uris, scopes, client_secret_hash, review_state, fee_kind, fee_bps)
     VALUES ($1, $2, $3, 'Example Books', 'server', 'https://books.example.com',
       'https://books.example.com/privacy', ARRAY['https://books.example.com/back'],
       ARRAY['checkouts:write'], $4, 'reviewed', 'percent', 500)`,
    [id, `app_${randomBytes(8).toString('hex')}`, owner, randomBytes(32)],
  );
  return id;
}

test('no cap at first: the switch refuses to turn on; a cap waits for a second person, then applies', async () => {
  const asker = await person();
  const approver = await person();
  assert.equal(await ops.appFeeCapInForce(database.db, new Date()), null);
  await assert.rejects(turnOn(asker), { code: 'APP_FEE_CAP_NOT_SET' });
  const outcome = await ask(asker, 'app_fee_cap.change', {
    capBps: 1234,
    processingPayer: 'app',
  });
  assert.equal(outcome.state, 'pending');
  const [row] = await q('SELECT summary, permission FROM approval_requests');
  assert.equal(row.permission, 'fees.manage');
  assert.match(row.summary, /from not set to 12\.34%/);
  assert.equal(await ops.appFeeCapInForce(database.db, new Date()), null);
  await assert.rejects(approve(outcome.requestId, asker));
  await approve(outcome.requestId, approver);
  const cap = await ops.appFeeCapInForce(database.db, new Date());
  assert.equal(cap.capBps, 1234);
  assert.equal(cap.processingPayer, 'app');
  assert.equal(cap.row.approvedBy, approver);
  const [audit] = await q(
    `SELECT action FROM audit_events WHERE action = 'app_fee_cap.changed'`,
  );
  assert.ok(audit);
  // A cap and the payer are not enough (approved default 9): the sandbox test must be recorded
  // as passed first, by a second person too, with who, when and a note.
  await assert.rejects(turnOn(asker), { code: 'APP_FEE_SANDBOX_NOT_PASSED' });
  assert.equal((await ops.opsAppFees(database.db, asker)).sandbox, null);
  const passed = await ask(asker, 'app_fee_sandbox.confirm', {
    note: 'Pretend partner sandbox: fee moved, withdrawn, chargeback taken back.',
  });
  assert.equal(passed.state, 'pending');
  const waiting = (await ops.opsAppFees(database.db, approver)).sandboxWaiting;
  assert.equal(waiting.requestId, passed.requestId);
  assert.equal(waiting.mine, false);
  await assert.rejects(turnOn(asker), { code: 'APP_FEE_SANDBOX_NOT_PASSED' });
  // A third person, so no code is used twice in one 30-second step.
  const second = await person();
  await approve(passed.requestId, second);
  const record = (await ops.opsAppFees(database.db, asker)).sandbox;
  assert.equal(
    record.note,
    'Pretend partner sandbox: fee moved, withdrawn, chargeback taken back.',
  );
  assert.match(record.confirmedBy, /@example\.com$/);
  assert.match(record.approvedBy, /@example\.com$/);
  assert.ok(Date.parse(record.confirmedAt));
  // With a cap, the processing payer and the sandbox record stored, the switch turns on (owner,
  // 21 Dec 2026: App earnings move like tip shares and are withdrawn, so the switch is built).
  await turnOn(asker);
  const [on] = await q(
    `SELECT enabled FROM feature_switches WHERE key = 'developer_app_fees'`,
  );
  assert.equal(on.enabled, true);
});

test('N-1 (round 5): the sandbox record gates the switch only in production; staging turns it on without one', async () => {
  const lone = await person();
  const set = await ask(lone, 'app_fee_cap.change', {
    capBps: 1234,
    processingPayer: 'app',
  });
  assert.equal(set.state, 'ran');
  const enabled = async () =>
    (
      await q(
        `SELECT enabled FROM feature_switches WHERE key = 'developer_app_fees'`,
      )
    )[0]?.enabled ?? false;
  const switchOn = (more) =>
    ops.requestSeriousAction(database.db, {
      name: 'feature_switch.set',
      payload: { key: 'developer_app_fees', on: true },
      actorId: lone,
      grantId: people.get(lone).grantId,
      reason: REASON,
      services: services(more),
    });
  // Production (and a caller that doesn't say, so production by default): no record, no switch.
  await assert.rejects(switchOn({ production: true }), {
    code: 'APP_FEE_SANDBOX_NOT_PASSED',
  });
  await assert.rejects(switchOn({}), { code: 'APP_FEE_SANDBOX_NOT_PASSED' });
  assert.equal(await enabled(), false);
  // Staging (not a production copy): the switch turns on so the sandbox test (Task 11) can run.
  const ran = await switchOn({ production: false });
  assert.equal(ran.state, 'ran', JSON.stringify(ran));
  assert.equal(await enabled(), true);
});

test('a lone holder acts alone; the same cap again is refused', async () => {
  const lone = await person();
  const set = await ask(lone, 'app_fee_cap.change', {
    capBps: 1234,
    processingPayer: 'tipme',
  });
  assert.equal(set.state, 'ran', JSON.stringify(set));
  assert.equal(
    (await ops.appFeeCapInForce(database.db, new Date())).processingPayer,
    'tipme',
  );
  await assert.rejects(
    ask(lone, 'app_fee_cap.change', { capBps: 1234, processingPayer: 'tipme' }),
  );
  await assert.rejects(
    ask(lone, 'app_fee_cap.change', { capBps: 0, processingPayer: 'app' }),
  );
});

test('an app’s custom rate: 200–1000 bps with an agreement, and back to the plan rate', async () => {
  const lone = await person();
  const appId = await newApp();
  await assert.rejects(
    ask(lone, 'developer_app_rate.change', {
      appId,
      bps: 199,
      agreement: 'Signed 20 Dec',
    }),
  );
  const set = await ask(lone, 'developer_app_rate.change', {
    appId,
    bps: 300,
    agreement: 'Signed 20 Dec',
  });
  assert.equal(set.state, 'ran', JSON.stringify(set));
  const [stored] = await q(
    `SELECT custom_fee_bps, custom_fee_agreement FROM oauth_apps WHERE id = $1`,
    [appId],
  );
  assert.deepEqual(stored, {
    custom_fee_bps: 300,
    custom_fee_agreement: 'Signed 20 Dec',
  });
  const back = await ask(lone, 'developer_app_rate.change', {
    appId,
    bps: null,
    agreement: null,
  });
  assert.equal(back.state, 'ran');
});

test('the App fees routes: F8 starts Not set; a cap request waits; F10 reads an app', async () => {
  const session = await opsSignIn(
    stack.api,
    database.db,
    `+23486${String(Date.now()).slice(-8)}`,
  );
  await person();
  const appId = await newApp();
  const read = await fetch(`${stack.api}/v1/ops/developers/app-fees`, {
    headers: browserHeaders(session.cookie),
  });
  assert.equal(read.status, 200, await read.clone().text());
  const data = (await read.json()).data;
  assert.equal(data.current, null);
  assert.equal(data.switchOn, false);
  assert.deepEqual(
    data.apps.map((a) => [a.name, a.fee, a.balanceMinor]),
    [['Example Books', { kind: 'percent', bps: 500 }, '0']],
  );
  const change = await fetch(`${stack.api}/v1/ops/developers/app-fees/cap`, {
    method: 'POST',
    headers: browserHeaders(session.cookie),
    body: JSON.stringify({
      capBps: 1234,
      processingPayer: 'app',
      reason: REASON,
    }),
  });
  assert.equal(change.status, 202, await change.clone().text());
  const waiting = (
    await (
      await fetch(`${stack.api}/v1/ops/developers/app-fees`, {
        headers: browserHeaders(session.cookie),
      })
    ).json()
  ).data;
  assert.ok(waiting.waitingRequestId);
  assert.equal(waiting.current, null);
  // The waiting request's own words, for F8's "Waiting" and "Waiting for you" notes.
  const { requestedAt, requestedBy, ...asked } = waiting.waiting;
  assert.deepEqual(asked, {
    requestId: waiting.waitingRequestId,
    capBps: 1234,
    processingPayer: 'app',
    reason: REASON,
    mine: true,
  });
  assert.ok(!Number.isNaN(Date.parse(requestedAt)));
  assert.ok(!requestedBy.includes('@example.com'), 'a masked email only');
  // Approved default 9: the sandbox record is asked for the same way, and waits too.
  assert.equal(waiting.sandbox, null);
  const sandbox = await fetch(
    `${stack.api}/v1/ops/developers/app-fees/sandbox`,
    {
      method: 'POST',
      headers: browserHeaders(session.cookie),
      body: JSON.stringify({
        note: 'Sandbox run 1: all steps passed.',
        reason: REASON,
      }),
    },
  );
  assert.equal(sandbox.status, 202, await sandbox.clone().text());
  const asked2 = (
    await (
      await fetch(`${stack.api}/v1/ops/developers/app-fees`, {
        headers: browserHeaders(session.cookie),
      })
    ).json()
  ).data;
  assert.equal(asked2.sandbox, null);
  assert.equal(asked2.sandboxWaiting.note, 'Sandbox run 1: all steps passed.');
  assert.equal(asked2.sandboxWaiting.mine, true);
  const empty = await fetch(`${stack.api}/v1/ops/developers/app-fees/sandbox`, {
    method: 'POST',
    headers: browserHeaders(session.cookie),
    body: JSON.stringify({ note: '', reason: REASON }),
  });
  assert.equal(empty.status, 400);
  const bad = await fetch(`${stack.api}/v1/ops/developers/app-fees/cap`, {
    method: 'POST',
    headers: browserHeaders(session.cookie),
    body: JSON.stringify({ capBps: 0, processingPayer: 'app', reason: REASON }),
  });
  assert.equal(bad.status, 400);
  const one = await fetch(`${stack.api}/v1/ops/developers/app-fees/${appId}`, {
    headers: browserHeaders(session.cookie),
  });
  assert.equal(one.status, 200, await one.clone().text());
  const earnings = (await one.json()).data;
  assert.equal(earnings.app.name, 'Example Books');
  assert.equal(earnings.app.ownerHandle, 'tobi');
  assert.equal(earnings.balanceMinor, '0');
  // F10's Totals card: the owner's App earnings split, as F2 shows it.
  assert.deepEqual(earnings.totals, {
    readyMinor: '0',
    waitingMinor: '0',
    heldMinor: '0',
  });
  assert.deepEqual(earnings.lines, []);
  assert.equal(
    (
      await fetch(`${stack.api}/v1/ops/developers/app-fees/${randomUUID()}`, {
        headers: browserHeaders(session.cookie),
      })
    ).status,
    404,
  );
  const rate = await fetch(
    `${stack.api}/v1/ops/developers/apps/${appId}/rate`,
    {
      method: 'POST',
      headers: browserHeaders(session.cookie),
      body: JSON.stringify({ bps: 199, agreement: 'x', reason: REASON }),
    },
  );
  assert.equal(rate.status, 400);
  const rateOk = await fetch(
    `${stack.api}/v1/ops/developers/apps/${appId}/rate`,
    {
      method: 'POST',
      headers: browserHeaders(session.cookie),
      body: JSON.stringify({
        bps: 300,
        agreement: 'Signed 20 Dec',
        reason: REASON,
      }),
    },
  );
  assert.equal(rateOk.status, 202, await rateOk.clone().text());
  // F9: the waiting rate request shows on the app's sheet; the app has no custom rate yet.
  const after = (
    await (
      await fetch(`${stack.api}/v1/ops/developers/app-fees`, {
        headers: browserHeaders(session.cookie),
      })
    ).json()
  ).data;
  assert.deepEqual(
    after.apps.map((a) => [a.name, a.customFeeBps, a.agreement]),
    [['Example Books', null, null]],
  );
  assert.deepEqual(
    after.rates.map(({ appId: id, bps, agreement, reason, mine }) => ({
      id,
      bps,
      agreement,
      reason,
      mine,
    })),
    [
      {
        id: appId,
        bps: 300,
        agreement: 'Signed 20 Dec',
        reason: REASON,
        mine: true,
      },
    ],
  );
});
