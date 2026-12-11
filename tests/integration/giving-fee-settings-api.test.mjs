import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { after, before, beforeEach, test } from 'node:test';
import { openTestDatabase } from '../../packages/database/dist/test-support.js';
import * as ops from '../../packages/database/dist/index.js';
import { newTotpSecret, totpAt } from '../../packages/domain/dist/index.js';
import {
  seedOrganisation,
  seedUser,
} from '../../packages/database/test/integration/giving-fixtures.mjs';
import {
  MAIL_SEAL_KEY,
  OPS_TOTP_KEY,
  WEB,
  browserHeaders,
  opsSignIn,
  setSwitch,
  startStack,
} from './helpers.mjs';

// TipMe Giving slice 3a, Task 2: the gift fee per plan and one organisation's own fee are staff
// settings under giving.fees. Each is a serious action: a second person approves (or a lone admin
// acts alone with the alert), audited, for new gifts only.
const key = Buffer.from(OPS_TOTP_KEY, 'base64');
const sealing = ops.mailSealing(Buffer.from(MAIL_SEAL_KEY, 'base64'));
const REASON = 'The owner’s new Giving fee, agreed today';
const services = () => ({
  sealing,
  authCodeSecret: 'test-auth-code-secret-of-enough-length',
});

let database;
let stack;
let organisationId;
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
  // An empty rates table (the reset truncates it): the coded defaults, Free 300 and Pro 250.
  await database.reset();
  await ops.ensureOwnerRole(database.db);
  await setSwitch(database.pool, 'giving', true);
  organisationId = (
    await seedOrganisation(database.pool, {
      ownerId: await seedUser(database.pool),
    })
  ).organisationId;
});

const people = new Map();
async function person({ roleId = 'owner' } = {}) {
  const [{ id }] = await q(
    `INSERT INTO users (id, email, email_verified_at) VALUES (gen_random_uuid(), $1, now()) RETURNING id`,
    [`pf.${randomUUID().slice(0, 8)}@example.com`],
  );
  await q(
    `INSERT INTO staff (user_id, role_id, granted_at, enrolled_at) VALUES ($1, $2, now(), now())`,
    [id, roleId],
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
const customFee = async () =>
  (
    await q(`SELECT custom_fee_bps FROM giving_organisations WHERE id = $1`, [
      organisationId,
    ])
  )[0].custom_fee_bps;
const feePath = () =>
  `${stack.api}/v1/ops/giving/organisations/${organisationId}/fee`;

test('staff without giving.fees get 403 from the fee routes', async () => {
  const phone = `+23484${String(Date.now()).slice(-8)}`;
  const session = await opsSignIn(stack.api, database.db, phone);
  const role = `role_${randomUUID().slice(0, 8)}`;
  await q(`INSERT INTO roles (id, name) VALUES ($1, $1)`, [role]);
  await q(
    `INSERT INTO role_permissions (role_id, permission)
     SELECT $1, permission FROM role_permissions WHERE role_id = 'owner' AND permission <> 'giving.fees'`,
    [role],
  );
  await q(
    `UPDATE staff SET role_id = $1 WHERE user_id = (SELECT id FROM users WHERE phone_e164 = $2)`,
    [role, phone],
  );
  const read = await fetch(`${stack.api}/v1/ops/giving/fees`, {
    headers: browserHeaders(session.cookie),
  });
  assert.equal(read.status, 403);
  const change = await fetch(`${stack.api}/v1/ops/giving/fees`, {
    method: 'POST',
    headers: browserHeaders(session.cookie),
    body: JSON.stringify({ freeBps: '400', proBps: '300', reason: REASON }),
  });
  assert.equal(change.status, 403);
  const own = await fetch(feePath(), {
    method: 'POST',
    headers: browserHeaders(session.cookie),
    body: JSON.stringify({ customBps: '400', reason: REASON }),
  });
  assert.equal(own.status, 403);
  assert.equal(await customFee(), null);
});

test('an owner reads the rates in force, their source and no waiting change', async () => {
  const session = await opsSignIn(
    stack.api,
    database.db,
    `+23485${String(Date.now()).slice(-8)}`,
  );
  const response = await fetch(`${stack.api}/v1/ops/giving/fees`, {
    headers: browserHeaders(session.cookie),
  });
  assert.equal(response.status, 200);
  const { data } = await response.json();
  assert.deepEqual(data.current, {
    freeBps: 300,
    proBps: 250,
    source: 'default',
    effectiveFrom: null,
  });
  assert.deepEqual(data.history, []);
  assert.deepEqual(data.limits, { minBps: 150, maxBps: 1000 });
  assert.equal(data.waitingRequestId, null);
  // Out of range is refused before anything is asked, as is an unknown organisation.
  for (const body of [
    { freeBps: '149', proBps: '149' },
    { freeBps: '1001', proBps: '250' },
    { freeBps: '300', proBps: '25.5' },
  ]) {
    const bad = await fetch(`${stack.api}/v1/ops/giving/fees`, {
      method: 'POST',
      headers: browserHeaders(session.cookie),
      body: JSON.stringify({ ...body, reason: REASON }),
    });
    assert.equal(bad.status, 400, JSON.stringify(body));
  }
  const badFee = await fetch(feePath(), {
    method: 'POST',
    headers: browserHeaders(session.cookie),
    body: JSON.stringify({ customBps: '1001', reason: REASON }),
  });
  assert.equal(badFee.status, 400);
  const missing = await fetch(
    `${stack.api}/v1/ops/giving/organisations/${randomUUID()}/fee`,
    {
      method: 'POST',
      headers: browserHeaders(session.cookie),
      body: JSON.stringify({ customBps: '400', reason: REASON }),
    },
  );
  assert.equal(missing.status, 404);
});

test('an organisation’s fee waits for a second person, who sets it; the asker alone cannot', async () => {
  const asker = await person();
  const approver = await person();
  const outcome = await ask(asker, 'giving_fee.set', {
    organisationId,
    customBps: '400',
  });
  assert.equal(outcome.state, 'pending');
  const [row] = await q(`SELECT * FROM approval_requests WHERE id = $1`, [
    outcome.requestId,
  ]);
  assert.equal(row.permission, 'giving.fees');
  assert.equal(
    row.summary,
    'Set Grace Assembly’s own Giving fee to 4% on Free and Pro, for new gifts only',
  );
  assert.equal(await customFee(), null);
  await assert.rejects(approve(outcome.requestId, asker));
  assert.equal(await customFee(), null);
  const approved = await approve(outcome.requestId, approver);
  assert.equal(approved.status, 'approved', JSON.stringify(approved));
  assert.equal(await customFee(), 400);
  const [audit] = await q(
    `SELECT staff_user_id, permission, subject_id, reason FROM audit_events
      WHERE action = 'giving_fee.set' ORDER BY created_at DESC LIMIT 1`,
  );
  assert.equal(audit.staff_user_id, asker);
  assert.equal(audit.permission, 'giving.fees');
  assert.equal(audit.subject_id, organisationId);
  assert.match(audit.reason, /"from":null,"to":"400"/);
  assert.match(audit.reason, new RegExp(`"approvedBy":"${approver}"`));
});

test('the same request over HTTP opens an approval, and clearing a fee that is not set is refused', async () => {
  await person();
  const session = await opsSignIn(
    stack.api,
    database.db,
    `+23486${String(Date.now()).slice(-8)}`,
  );
  const response = await fetch(feePath(), {
    method: 'POST',
    headers: browserHeaders(session.cookie),
    body: JSON.stringify({ customBps: '400', reason: REASON }),
  });
  assert.equal(response.status, 202, await response.clone().text());
  const { data } = await response.json();
  assert.ok(data.requestId);
  assert.equal(await customFee(), null);
  // A fee already clear cannot be cleared again: nothing is left waiting.
  const lone = await ask(await person(), 'giving_fee.set', {
    organisationId,
    customBps: null,
  }).catch((error) => error);
  assert.equal(lone.code, 'INVALID_INPUT');
});

test('a request goes stale when the organisation’s fee changed while it waited', async () => {
  const asker = await person();
  const approver = await person();
  const { requestId } = await ask(asker, 'giving_fee.set', {
    organisationId,
    customBps: '400',
  });
  await q(
    `UPDATE giving_organisations SET custom_fee_bps = 500 WHERE id = $1`,
    [organisationId],
  );
  assert.equal((await approve(requestId, approver)).status, 'stale');
  assert.equal(await customFee(), 500);
});

test('the organisation’s own admins cannot ask for its fee, even as staff', async () => {
  await person();
  // Staff who also run the organisation.
  const both = await person();
  await q(
    `INSERT INTO giving_admins (id, organisation_id, user_id, role) VALUES (gen_random_uuid(), $1, $2, 'hq_admin')`,
    [organisationId, both],
  );
  await assert.rejects(
    ask(both, 'giving_fee.set', { organisationId, customBps: '400' }),
  );
  assert.equal(await customFee(), null);
});

test('a rate change waits for a second person, is pinned on the rates in force and applies once approved', async () => {
  const asker = await person();
  const approver = await person();
  const outcome = await ask(asker, 'giving_fees.change', {
    freeBps: '400',
    proBps: '300',
  });
  assert.equal(outcome.state, 'pending');
  const [row] = await q(`SELECT * FROM approval_requests WHERE id = $1`, [
    outcome.requestId,
  ]);
  assert.equal(row.permission, 'giving.fees');
  assert.equal(
    row.summary,
    'Change TipMe’s Giving fee from Free 3% and Pro 2.5% to Free 4% and Pro 3%, for new gifts only',
  );
  assert.equal(
    await ops.waitingGivingFeesRequest(database.db),
    outcome.requestId,
  );
  assert.equal((await approve(outcome.requestId, approver)).status, 'approved');
  const rates = await ops.givingFeeRatesInForce(database.db);
  assert.deepEqual([rates.freeBps, rates.proBps], [400n, 300n]);
  const [audit] = await q(
    `SELECT reason FROM audit_events WHERE action = 'giving_fees.changed' ORDER BY created_at DESC LIMIT 1`,
  );
  assert.match(audit.reason, /"from":\{"freeBps":"300","proBps":"250"\}/);
  assert.match(audit.reason, /"to":\{"freeBps":"400","proBps":"300"\}/);
});

test('a lone admin runs a rate change alone, with the acted-alone alert; unchanged and out-of-range are refused', async () => {
  const lone = await person();
  for (const [freeBps, proBps] of [
    ['300', '250'],
    ['149', '250'],
    ['300', '1001'],
    ['3.5', '250'],
  ])
    await assert.rejects(
      ask(lone, 'giving_fees.change', { freeBps, proBps }),
      (error) => error.code === 'INVALID_INPUT',
      `${freeBps}/${proBps}`,
    );
  const outcome = await ask(lone, 'giving_fees.change', {
    freeBps: '350',
    proBps: '250',
  });
  assert.equal(outcome.state, 'ran');
  assert.equal(outcome.aloneReason, 'no_second_person');
  assert.equal(
    (
      await q(
        `SELECT 1 FROM outbox_events WHERE event_type = 'ops.acted_alone'`,
      )
    ).length,
    1,
  );
});
