import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, test } from 'node:test';
import { openTestDatabase } from '../../packages/database/dist/test-support.js';
import * as ops from '../../packages/database/dist/index.js';
import {
  seedOrganisation,
  seedGift,
  seedOrganisationAccount,
  seedUser,
} from '../../packages/database/test/integration/giving-fixtures.mjs';
import {
  WEB,
  browserHeaders,
  opsSignIn,
  setSwitch,
  startStack,
} from './helpers.mjs';

// TipMe Giving slice 3a, Task 4: staff read one organisation's money (fee in force, each partner
// account apart, bank, held, owed, the wait now) under giving.manage, with a fresh code.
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
  ])
    await q(`DELETE FROM ${table}`);
  await database.reset();
  await ops.ensureOwnerRole(database.db);
  await setSwitch(database.pool, 'giving', true);
  organisationId = (
    await seedOrganisation(database.pool, {
      ownerId: await seedUser(database.pool),
      // Its own two accounts below.
      merchantAccount: false,
    })
  ).organisationId;
});

const moneyPath = (id = organisationId) =>
  `${stack.api}/v1/ops/giving/organisations/${id}/money`;
const signIn = () =>
  opsSignIn(stack.api, database.db, `+23487${String(Date.now()).slice(-8)}`);

test('the money panel shows each account apart', async () => {
  await seedOrganisationAccount(database.pool, organisationId, {
    receiveOnly: true,
    reference: 'acct_receive_ab12cd',
  });
  await seedOrganisationAccount(database.pool, organisationId, {
    reference: 'acct_merchant_ef34gh',
  });
  const session = await signIn();
  const response = await fetch(moneyPath(), {
    headers: browserHeaders(session.cookie),
  });
  assert.equal(response.status, 200, await response.clone().text());
  const { data } = await response.json();
  assert.deepEqual(
    data.accounts.map((a) => [a.kind, a.status, a.referenceEnd]),
    [
      ['receive_only', 'ACTIVE', 'ab12cd'],
      ['merchant', 'ACTIVE', 'ef34gh'],
    ],
  );
  // The pretend provider answers a balance; it is an integer string of kobo.
  for (const account of data.accounts)
    assert.match(account.balanceMinor, /^[0-9]+$/);
  assert.equal(data.bank, null);
  assert.equal(data.heldMinor, '0');
  assert.equal(data.owedMinor, '0');
  assert.deepEqual(data.fee, {
    inForceBps: 300,
    customBps: null,
    freeBps: 300,
    proBps: 250,
  });
  assert.equal(typeof data.waitHoursNow, 'number');
});

test('the panel carries the organisation’s own fee, its bank and what is held and owed', async () => {
  await q(
    `UPDATE giving_organisations SET custom_fee_bps = 400 WHERE id = $1`,
    [organisationId],
  );
  await q(
    `INSERT INTO payout_destinations (id, organisation_id, provider, destination_reference,
       bank_code, bank_name, account_last4, status, name_check)
     VALUES ($1, $2, 'mock', 'dest_1', '058', 'Example Bank', '4321', 'usable', 'matched')`,
    [randomUUID(), organisationId],
  );
  const session = await signIn();
  const { data } = await (
    await fetch(moneyPath(), { headers: browserHeaders(session.cookie) })
  ).json();
  assert.equal(data.fee.inForceBps, 400);
  assert.equal(data.fee.customBps, '400');
  assert.deepEqual(data.bank, {
    bankName: 'Example Bank',
    last4: '4321',
    nameCheck: 'matched',
  });
  assert.deepEqual(data.accounts, []);
});

test('reading the money asks for a fresh code: it shows balances and the bank', async () => {
  const session = await signIn();
  // The code entered at sign-in is no longer fresh.
  await q(
    `UPDATE ops_sessions SET last_totp_at = now() - interval '6 minutes'`,
  );
  const stale = await fetch(moneyPath(), {
    headers: browserHeaders(session.cookie),
  });
  assert.equal(stale.status, 403);
  assert.equal((await stale.json()).error.code, 'FRESH_CODE_REQUIRED');
  await q(`UPDATE ops_sessions SET last_totp_at = now()`);
  const fresh = await fetch(moneyPath(), {
    headers: browserHeaders(session.cookie),
  });
  assert.equal(fresh.status, 200);
});

test('staff without giving.manage get 403, and an unknown organisation is 404', async () => {
  const phone = `+23488${String(Date.now()).slice(-8)}`;
  const session = await opsSignIn(stack.api, database.db, phone);
  const role = `role_${randomUUID().slice(0, 8)}`;
  await q(`INSERT INTO roles (id, name) VALUES ($1, $1)`, [role]);
  await q(
    `INSERT INTO role_permissions (role_id, permission)
     SELECT $1, permission FROM role_permissions WHERE role_id = 'owner' AND permission <> 'giving.manage'`,
    [role],
  );
  await q(
    `UPDATE staff SET role_id = $1 WHERE user_id = (SELECT id FROM users WHERE phone_e164 = $2)`,
    [role, phone],
  );
  const denied = await fetch(moneyPath(), {
    headers: browserHeaders(session.cookie),
  });
  assert.equal(denied.status, 403);
  await q(`UPDATE staff SET role_id = 'owner' WHERE role_id = $1`, [role]);
  const missing = await fetch(moneyPath(randomUUID()), {
    headers: browserHeaders(session.cookie),
  });
  assert.equal(missing.status, 404);
});

test('held reads held_for_recipients and owed reads organisation_payable', async () => {
  const org = await seedOrganisation(database.pool, {
    route: 'collect',
    merchantAccount: false,
  });
  const { giftId } = await seedGift(database.pool, {
    organisationId: org.organisationId,
    categoryId: org.categories.tithe,
    amountMinor: 600_000n,
  });
  await q(
    `UPDATE giving_gifts SET route = 'collect', fee_bps = 300, fee_minor = 18000, organisation_minor = 582000
      WHERE id = $1`,
    [giftId],
  );
  await database.db.transaction((tx) =>
    ops.bookGiftPayment(
      tx,
      {
        id: giftId,
        organisationId: org.organisationId,
        route: 'collect',
        amountMinor: 600_000n,
        currency: 'NGN',
        feeMinor: 18_000n,
        organisationMinor: 582_000n,
      },
      9_000n,
    ),
  );
  const session = await signIn();
  const { data } = await (
    await fetch(moneyPath(org.organisationId), {
      headers: browserHeaders(session.cookie),
    })
  ).json();
  assert.equal(data.heldMinor, '582000');
  assert.equal(data.owedMinor, '582000');
});
