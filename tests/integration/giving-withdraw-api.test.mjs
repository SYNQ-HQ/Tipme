import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { startTelemetry } from '../../packages/observability/dist/index.js';
import { InMemorySpanExporter } from '../../packages/observability/dist/testing.js';
import { openTestDatabase } from '../../packages/database/dist/test-support.js';
import {
  DEMO_PROFILES,
  bookGiftPayment,
  seedDemoProfiles,
} from '../../packages/database/dist/index.js';
import {
  seedGift,
  seedOrganisation,
  seedOrganisationBank,
} from '../../packages/database/test/integration/giving-fixtures.mjs';
import { WEB, browserHeaders, signIn, startStack } from './helpers.mjs';

// TipMe Giving slice 3b, Task 12 (spec §8): an organisation's withdrawal API, over HTTP on the
// pretend provider. Nothing here reaches the payment partner.
startTelemetry({
  serviceName: 'tipme-integration',
  sampleRatio: 1,
  spanExporter: new InMemorySpanExporter(),
});

const [ADA] = DEMO_PROFILES;
const NAIRA = 100n;
const OWED = 600_000n * NAIRA;
const FINANCE_PHONE = '+2348031295011';
const HQ_PHONE = '+2348031295012';
const BRANCH_PHONE = '+2348031295013';
const STRANGER_PHONE = '+2348031295014';

let database;
let stack;
let ada;
let finance;
let hq;
let branch;
let stranger;

const q = (sql, params) => database.pool.query(sql, params).then((r) => r.rows);
const call = async (method, path, { cookie, body, key } = {}) => {
  const response = await fetch(`${stack.api}${path}`, {
    method,
    headers: browserHeaders(cookie, key ? { 'idempotency-key': key } : {}),
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
};

before(async () => {
  database = await openTestDatabase();
  await database.reset();
  await seedDemoProfiles(database.db);
  await database.pool.query(
    `UPDATE users SET email = 'ada@example.com', email_verified_at = now() WHERE id = $1`,
    [ADA.userId],
  );
  stack = await startStack({
    databaseUrl: database.url,
    apiEnv: { WEB_ORIGIN: WEB, GIVING: 'on', RATE_LIMIT_AUTH_PER_HOUR: '1000' },
  });
  ada = await signIn(stack.api, ADA.phone);
  finance = await signIn(stack.api, FINANCE_PHONE);
  hq = await signIn(stack.api, HQ_PHONE);
  branch = await signIn(stack.api, BRANCH_PHONE);
  stranger = await signIn(stack.api, STRANGER_PHONE);
});
after(async () => {
  await stack?.stop();
  await database?.close();
});

const userOf = async (phone) =>
  (await q(`SELECT id FROM users WHERE phone_e164 = $1`, [phone]))[0].id;
const base = (org) =>
  `/v1/giving/organisations/${org.organisationId}/settlement`;

/** Ada's verified organisation, owed ₦600,000 on its direct route, with a checked bank. */
async function organisation() {
  const org = await seedOrganisation(database.pool, {
    ownerId: ADA.userId,
    plan: 'pro',
    branchesOn: true,
    branches: [{ slug: `ikeja-${randomUUID().slice(0, 6)}`, name: 'Ikeja' }],
  });
  await seedOrganisationBank(database.pool, org.organisationId);
  const { giftId } = await seedGift(database.pool, {
    organisationId: org.organisationId,
    categoryId: org.categories.tithe,
    amountMinor: OWED,
  });
  await database.pool.query(
    `UPDATE giving_gifts SET route = 'direct', fee_bps = 0, fee_minor = 0, organisation_minor = $2
      WHERE id = $1`,
    [giftId, String(OWED)],
  );
  await database.db.transaction((tx) =>
    bookGiftPayment(
      tx,
      {
        id: giftId,
        organisationId: org.organisationId,
        route: 'direct',
        amountMinor: OWED,
        currency: 'NGN',
        feeMinor: 0n,
        organisationMinor: OWED,
      },
      0n,
    ),
  );
  const seat = async (phone, role, branchId = null) => {
    await database.pool.query(
      `INSERT INTO giving_admins (id, organisation_id, user_id, role, branch_id)
       VALUES ($1, $2, $3, $4, $5)`,
      [randomUUID(), org.organisationId, await userOf(phone), role, branchId],
    );
  };
  await seat(FINANCE_PHONE, 'finance');
  await seat(HQ_PHONE, 'hq_admin');
  await seat(BRANCH_PHONE, 'branch_admin', Object.values(org.branches)[0]);
  return org;
}

/** Asks for a withdrawal code and reads it from the pretend inbox. */
async function emailCode(org, amountMinor, session = ada) {
  await q('DELETE FROM email_codes');
  const inbox = async () =>
    (await (await fetch(`${stack.api}/v1/dev/inbox`)).json()).data.filter(
      (mail) => mail.subject?.includes('withdrawal'),
    );
  const seen = new Set((await inbox()).map((mail) => mail.body));
  const sent = await call('POST', `${base(org)}/withdrawals/code`, {
    cookie: session.cookie,
    body: { amountMinor },
  });
  assert.equal(sent.status, 202, JSON.stringify(sent.body));
  for (let i = 0; i < 100; i++) {
    const mail = (await inbox()).find(
      (m) => !seen.has(m.body) && /\b\d{6}\b/.test(m.body),
    );
    if (mail) {
      assert.doesNotMatch(
        `${mail.subject} ${mail.body}`,
        /bachs|licen[cs]ed|regulated|approved/i,
      );
      return /\b(\d{6})\b/.exec(mail.body)[1];
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error('no code arrived');
}
const withdraw = (org, session, body, key = randomUUID()) =>
  call('POST', `${base(org)}/withdrawals`, {
    cookie: session.cookie,
    body,
    key,
  });

test('without a session every route is 401', async () => {
  const org = await organisation();
  for (const [method, path] of [
    ['GET', '/quote'],
    ['POST', '/withdrawals/code'],
    ['POST', '/withdrawals'],
    ['GET', '/withdrawals'],
  ])
    assert.equal(
      (
        await call(
          method,
          `${base(org)}${path}`,
          method === 'GET' ? {} : { body: {} },
        )
      ).status,
      401,
      `${method} ${path}`,
    );
});

test('a withdrawal needs a fresh code; a replay with the same key returns the same payouts', async () => {
  const org = await organisation();
  const key = randomUUID();
  const amount = String(100_000n * NAIRA);
  // No code, a wrong code, a malformed one.
  const none = await withdraw(
    org,
    ada,
    { amountMinor: amount, emailCode: '000000' },
    key,
  );
  assert.equal(none.status, 400);
  assert.equal(none.body.error.code, 'CODE_INVALID');
  assert.equal(
    (await withdraw(org, ada, { amountMinor: amount }, key)).status,
    400,
  );
  const code = await emailCode(org, amount);
  const made = await withdraw(
    org,
    ada,
    { amountMinor: amount, emailCode: code },
    key,
  );
  assert.equal(made.status, 201, JSON.stringify(made.body));
  assert.equal(made.body.data.parts.length, 1);
  assert.equal(made.body.data.groupId, null);
  assert.doesNotMatch(JSON.stringify(made.body), /bachs/i);
  // Asked again with the same key (a lost answer): the same payouts, no new code.
  const replay = await withdraw(
    org,
    ada,
    { amountMinor: amount, emailCode: '000000' },
    key,
  );
  assert.equal(replay.status, 201, JSON.stringify(replay.body));
  assert.deepEqual(replay.body.data, made.body.data);
  assert.equal(
    (
      await q(
        `SELECT count(*)::int AS n FROM payouts WHERE organisation_id = $1`,
        [org.organisationId],
      )
    )[0].n,
    1,
  );
  // It is audited with the owner as the asker.
  assert.deepEqual(
    await q(
      `SELECT actor_user_id, subject_id FROM giving_audit_events
        WHERE organisation_id = $1 AND action = 'giving.withdrawal_requested'`,
      [org.organisationId],
    ),
    [{ actor_user_id: ADA.userId, subject_id: made.body.data.payoutId }],
  );
  // The list shows it: newest first, one row, the fee the organisation paid, no partner.
  const list = await call('GET', `${base(org)}/withdrawals`, {
    cookie: ada.cookie,
  });
  assert.equal(list.status, 200);
  assert.equal(list.body.data.rows.length, 1);
  const [row] = list.body.data.rows;
  assert.equal(row.groupId, made.body.data.payoutId);
  assert.match(row.reference, /^TMW-[0-9A-F]{4}-[0-9A-F]{4}$/);
  assert.equal(row.status, 'on_the_way');
  assert.equal(row.feeMinor, '5000');
  assert.deepEqual(row.parts, [
    { amountMinor: made.body.data.parts[0].amountMinor, status: 'requested' },
  ]);
  assert.equal(list.body.data.next, null);
  assert.doesNotMatch(JSON.stringify(list.body), /bachs/i);
});

test('a code withdraws only the amount its email names', async () => {
  const org = await organisation();
  const code = await emailCode(org, String(10_000n * NAIRA));
  const mail = (
    await (await fetch(`${stack.api}/v1/dev/inbox`)).json()
  ).data.find((m) => m.body.includes(code));
  assert.match(mail.body, /₦10,000/);
  const more = await withdraw(org, ada, {
    amountMinor: String(100_000n * NAIRA),
    emailCode: code,
  });
  assert.equal(more.status, 400, JSON.stringify(more.body));
  assert.equal(more.body.error.code, 'CODE_INVALID');
  const without = await call('POST', `${base(org)}/withdrawals/code`, {
    cookie: ada.cookie,
    body: {},
  });
  assert.equal(without.status, 400);
  const asked = await withdraw(org, ada, {
    amountMinor: String(10_000n * NAIRA),
    emailCode: code,
  });
  assert.ok(asked.status < 300, JSON.stringify(asked.body));
});

test('a code is spent once', async () => {
  const org = await organisation();
  const amount = String(10_000n * NAIRA);
  const code = await emailCode(org, amount);
  assert.equal(
    (await withdraw(org, ada, { amountMinor: amount, emailCode: code })).status,
    201,
  );
  const again = await withdraw(org, ada, {
    amountMinor: amount,
    emailCode: code,
  });
  assert.equal(again.status, 400);
  assert.equal(again.body.error.code, 'CODE_INVALID');
  assert.equal(
    (
      await q(
        `SELECT count(*)::int AS n FROM payouts WHERE organisation_id = $1`,
        [org.organisationId],
      )
    )[0].n,
    1,
  );
});

test('it needs an Idempotency-Key', async () => {
  const org = await organisation();
  const code = await emailCode(org, String(10_000n * NAIRA));
  const response = await call('POST', `${base(org)}/withdrawals`, {
    cookie: ada.cookie,
    body: { amountMinor: String(10_000n * NAIRA), emailCode: code },
  });
  assert.equal(response.status, 400);
});

test('the quote is the owner’s, and Finance sees the list but can’t withdraw', async () => {
  const org = await organisation();
  const quote = await call('GET', `${base(org)}/quote`, { cookie: ada.cookie });
  assert.equal(quote.status, 200, JSON.stringify(quote.body));
  assert.equal(quote.body.data.state, 'ready');
  assert.equal(quote.body.data.ledgerMinor, String(OWED));
  assert.doesNotMatch(JSON.stringify(quote.body), /bachs/i);
  for (const path of ['/quote', '/withdrawals/code'])
    for (const method of path === '/quote' ? ['GET'] : ['POST']) {
      const refused = await call(method, `${base(org)}${path}`, {
        cookie: finance.cookie,
        ...(method === 'POST' ? { body: { amountMinor: '100000' } } : {}),
      });
      assert.equal(refused.status, 403, path);
      assert.equal(refused.body.error.code, 'GIVING_WITHDRAW_NOT_ALLOWED');
    }
  const refused = await withdraw(org, finance, {
    amountMinor: String(10_000n * NAIRA),
    emailCode: '123456',
  });
  assert.equal(refused.status, 403);
  assert.equal(refused.body.error.code, 'GIVING_WITHDRAW_NOT_ALLOWED');
  const list = await call('GET', `${base(org)}/withdrawals`, {
    cookie: finance.cookie,
  });
  assert.equal(list.status, 200);
  assert.deepEqual(list.body.data, { rows: [], next: null });
  // An HQ admin the owner hasn't allowed can't withdraw either, but sees the list.
  assert.equal(
    (await call('GET', `${base(org)}/quote`, { cookie: hq.cookie })).status,
    403,
  );
  assert.equal(
    (await call('GET', `${base(org)}/withdrawals`, { cookie: hq.cookie }))
      .status,
    200,
  );
});

test('a branch admin sees no organisation money, and a stranger reads an unknown organisation', async () => {
  const org = await organisation();
  const list = await call('GET', `${base(org)}/withdrawals`, {
    cookie: branch.cookie,
  });
  assert.equal(list.status, 403);
  assert.equal(list.body.error.code, 'GIVING_SETTLEMENT_NOT_ALLOWED');
  for (const path of ['/quote', '/withdrawals'])
    assert.equal(
      (await call('GET', `${base(org)}${path}`, { cookie: stranger.cookie }))
        .status,
      404,
      path,
    );
  assert.equal(
    (
      await call('POST', `${base(org)}/withdrawals/code`, {
        cookie: stranger.cookie,
        body: { amountMinor: '100000' },
      })
    ).status,
    404,
  );
});

test('the owner allows an HQ admin, who then sees the quote and asks for a code', async () => {
  const org = await organisation();
  const adminsPath = `/v1/me/giving/organisations/${org.organisationId}/admins`;
  const list = await call('GET', adminsPath, { cookie: ada.cookie });
  const seat = list.body.data.find((row) => row.role === 'hq_admin');
  assert.equal(seat.mayWithdraw, false);
  const put = (session, mayWithdraw) =>
    call('PUT', `${adminsPath}/${seat.adminId}/may-withdraw`, {
      cookie: session.cookie,
      body: { mayWithdraw },
    });
  // The HQ admin can't allow themselves.
  const self = await put(hq, true);
  assert.equal(self.status, 409);
  assert.equal(self.body.error.code, 'GIVING_OWNER_REQUIRED');
  assert.equal((await put(ada, true)).status, 204);
  assert.equal(
    (await call('GET', adminsPath, { cookie: ada.cookie })).body.data.find(
      (row) => row.adminId === seat.adminId,
    ).mayWithdraw,
    true,
  );
  assert.equal(
    (await call('GET', `${base(org)}/quote`, { cookie: hq.cookie })).status,
    200,
  );
  // Their code goes to their own address: none proven yet.
  const noEmail = await call('POST', `${base(org)}/withdrawals/code`, {
    cookie: hq.cookie,
    body: { amountMinor: '100000' },
  });
  assert.equal(noEmail.status, 409);
  assert.equal(noEmail.body.error.code, 'EMAIL_VERIFICATION_REQUIRED');
  // Only an HQ admin can be allowed.
  const finances = list.body.data.find((row) => row.role === 'finance');
  const bad = await call(
    'PUT',
    `${adminsPath}/${finances.adminId}/may-withdraw`,
    {
      cookie: ada.cookie,
      body: { mayWithdraw: true },
    },
  );
  assert.equal(bad.status, 400);
  assert.equal(bad.body.error.code, 'VALIDATION_FAILED');
  assert.equal((await put(ada, false)).status, 204);
  assert.equal(
    (await call('GET', `${base(org)}/quote`, { cookie: hq.cookie })).status,
    403,
  );
});

test('with the withdrawals switch off, 409 WITHDRAWALS_SWITCHED_OFF and the code is kept', async () => {
  const org = await organisation();
  const code = await emailCode(org, String(10_000n * NAIRA));
  await q(`UPDATE withdrawals_switch SET paused = true`);
  try {
    const refused = await withdraw(org, ada, {
      amountMinor: String(10_000n * NAIRA),
      emailCode: code,
    });
    assert.equal(refused.status, 409);
    assert.equal(refused.body.error.code, 'WITHDRAWALS_SWITCHED_OFF');
  } finally {
    await q(`UPDATE withdrawals_switch SET paused = false`);
  }
  // Nothing was spent: the same code still works.
  const made = await withdraw(org, ada, {
    amountMinor: String(10_000n * NAIRA),
    emailCode: code,
  });
  assert.equal(made.status, 201, JSON.stringify(made.body));
});
