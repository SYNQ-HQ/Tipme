import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { startTelemetry } from '../../packages/observability/dist/index.js';
import { InMemorySpanExporter } from '../../packages/observability/dist/testing.js';
import { openTestDatabase } from '../../packages/database/dist/test-support.js';
import {
  DEMO_PROFILES,
  ensureOwnerRole,
  registerOrganisation,
  registerRealSeriousActions,
  seedDemoProfiles,
} from '../../packages/database/dist/index.js';
import {
  REDIS_URL,
  Redis,
  WEB,
  browserHeaders,
  opsSignIn,
  setSwitch,
  signIn,
  startStack,
} from './helpers.mjs';

// TipMe Giving phase 2, slice 2 (plan Task 11): the direct route end to end over HTTP, on the
// pretend provider with `giving` and `giving_collect` on. An organisation registers on You collect,
// is verified, gets its own account, is switched to Direct by staff, and a ₦10,000 gift lands in
// its own account's payable on TipMe's ledger. It is the API twin of the browser specs and the
// guard that the direct wiring holds. No partner is called.
startTelemetry({
  serviceName: 'tipme-integration',
  sampleRatio: 1,
  spanExporter: new InMemorySpanExporter(),
});

const [ADA] = DEMO_PROFILES;
const REASON = 'Grace Assembly asked for its own account';
const PDF = Buffer.from('%PDF-1.4\n% a test certificate\n');
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2]);

let database;
let stack;
let owner;
let staff;
let redis;
const q = (text, values = []) =>
  database.pool.query(text, values).then((result) => result.rows);

before(async () => {
  database = await openTestDatabase();
  await database.reset();
  await seedDemoProfiles(database.db);
  await ensureOwnerRole(database.db);
  registerRealSeriousActions();
  await q(
    `UPDATE users SET email = 'ada.okafor@example.com', email_verified_at = now() WHERE id = $1`,
    [ADA.userId],
  );
  stack = await startStack({
    databaseUrl: database.url,
    apiEnv: {
      WEB_ORIGIN: WEB,
      GIVING: 'on',
      GIVING_COLLECT: 'on',
      RATE_LIMIT_AUTH_PER_HOUR: '1000',
      RATE_LIMIT_OPS_REQUEST_PER_HOUR: '1000',
      RATE_LIMIT_HANDLES_PER_MIN: '1000',
    },
  });
  await setSwitch(database.pool, 'giving', true);
  await setSwitch(database.pool, 'giving_collect', true);
  owner = await signIn(stack.api, ADA.phone);
  // The only staff member: a lone holder of every permission, so serious actions run alone.
  const phone = '+2348037700001';
  const session = await opsSignIn(stack.api, database.db, phone);
  const [{ id }] = await q(`SELECT id FROM users WHERE phone_e164 = $1`, [
    phone,
  ]);
  await q(`UPDATE ops_sessions SET last_totp_at = now() WHERE user_id = $1`, [
    id,
  ]);
  staff = { cookie: session.cookie, id };
  redis = new Redis(REDIS_URL);
});
after(async () => {
  await redis?.quit();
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
  return {
    status: response.status,
    body: text ? JSON.parse(text) : null,
    text,
  };
};

test('an organisation moves to the direct route and a gift lands in its own account’s payable', async () => {
  // 1. Ada registers Grace Assembly; it starts on You collect, the default.
  const registered = await registerOrganisation(database.db, ADA.userId, {
    name: 'Grace Assembly',
    slug: 'grace-direct',
    type: 'church',
    contactName: 'Grace Nwosu',
    contactEmail: 'grace.nwosu@example.com',
  });
  const id = registered.id;
  const route = async () =>
    (
      await q(`SELECT giving_route FROM giving_organisations WHERE id = $1`, [
        id,
      ])
    )[0].giving_route;
  assert.equal(await route(), 'collect');

  // 2. Ada sends its verification; staff verify it with the serious action, alone.
  const verification = `/v1/me/giving/organisations/${id}/verification`;
  const details = {
    registeredName: 'Grace Assembly Trust Ltd',
    registrationNumber: 'IT-000001',
    contactPerson: 'Grace Nwosu',
  };
  assert.equal(
    (await call('PUT', verification, owner.cookie, details)).status,
    200,
  );
  for (const [kind, type, bytes] of [
    ['registration_certificate', 'application/pdf', PDF],
    ['proof_of_authority', 'image/png', PNG],
  ]) {
    const uploaded = await fetch(
      `${stack.api}${verification}/documents?kind=${kind}`,
      {
        method: 'POST',
        headers: { ...browserHeaders(owner.cookie), 'content-type': type },
        body: bytes,
      },
    );
    assert.equal(uploaded.status, 201, kind);
  }
  const submitted = await call(
    'POST',
    `${verification}/submit`,
    owner.cookie,
    {},
  );
  assert.equal(submitted.status, 200, submitted.text);
  const verified = await call(
    'POST',
    `/v1/ops/giving/organisations/${id}/verify`,
    staff.cookie,
    { reason: REASON },
  );
  assert.equal(verified.status, 200, verified.text);
  assert.equal(verified.body.data.status, 'verified');

  // 3. Staff open its account; Ada finishes the pretend onboarding and refreshes: ready.
  const panelPath = `/v1/ops/giving/organisations/${id}/route`;
  const opened = await call(
    'POST',
    `${panelPath}/direct-account`,
    staff.cookie,
    {
      reason: REASON,
    },
  );
  assert.equal(opened.status, 200, opened.text);
  assert.equal(opened.body.data.accounts.merchant.status, 'ONBOARDING');
  const [account] = await q(
    `SELECT provider, provider_account_reference AS reference FROM payment_accounts WHERE organisation_id = $1`,
    [id],
  );
  assert.equal(account.provider, 'mock');
  const finished = await fetch(
    `${stack.api}/v1/mock-provider/accounts/${account.reference}`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ outcome: 'finish' }),
    },
  );
  assert.equal(finished.status, 200);
  const refreshed = await call(
    'POST',
    `/v1/me/giving/organisations/${id}/route/direct-account/refresh`,
    owner.cookie,
    {},
  );
  assert.equal(refreshed.status, 200, refreshed.text);
  assert.equal(refreshed.body.data.directAccount.state, 'ready');

  // 4. Staff switch to Direct: the panel says Direct; Ada has a notice and a queued mail.
  const switched = await call('POST', `${panelPath}/switch`, staff.cookie, {
    to: 'direct',
    reason: REASON,
  });
  assert.equal(switched.status, 200, switched.text);
  assert.equal(switched.body.data.route, 'direct');
  const panel = await call('GET', panelPath, staff.cookie);
  assert.equal(panel.body.data.route, 'direct');
  assert.equal(await route(), 'direct');
  const notices = await q(
    `SELECT user_id FROM notifications WHERE kind = 'giving_route_switched' AND giving_organisation_id = $1`,
    [id],
  );
  assert.deepEqual(
    notices.map((n) => n.user_id),
    [ADA.userId],
  );
  const mail = await q(
    `SELECT 1 FROM mail_messages WHERE type = 'giving_route_switched'`,
  );
  assert.equal(mail.length, 1);

  // 5. A giver starts ₦10,000; the pretend checkout holds the account reference and TipMe's fee.
  const page = await fetch(`${stack.api}/v1/give/grace-direct`);
  assert.equal((await page.json()).data.organisation.takingGifts, true);
  const started = await fetch(`${stack.api}/v1/gifts`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin: WEB,
      'x-tipme-device': `device-${randomUUID()}`,
    },
    body: JSON.stringify({
      organisation: 'grace-direct',
      category: 'offering',
      amountMinor: '1000000',
      totalMinor: '1000000',
      shareContact: false,
      source: 'link',
      idempotencyKey: randomUUID(),
    }),
  });
  assert.equal(started.status, 201, await started.clone().text());
  const { giftId, receiptToken, checkoutUrl } = (await started.json()).data;
  const reference = decodeURIComponent(checkoutUrl.split('/').pop());
  assert.match(reference, /^mock_gift_/);
  const [key] = await redis.keys(`mockprovider:*:payment:${reference}`);
  assert.ok(key, 'the pretend checkout is stored');
  const stored = await redis.hgetall(key);
  assert.equal(stored.accountReference, account.reference);
  assert.equal(stored.platformFeeMinor, '30000');

  // 6. They pay by card: the receipt is successful, on the direct route.
  const paid = await fetch(
    `${stack.api}/v1/mock-provider/checkout/${encodeURIComponent(reference)}`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: WEB },
      body: JSON.stringify({ outcome: 'succeed', method: 'card' }),
    },
  );
  assert.equal(paid.status, 201, await paid.clone().text());
  const receipt = (
    await (
      await fetch(`${stack.api}/v1/gifts/${giftId}/receipt`, {
        headers: { authorization: `Bearer ${receiptToken}` },
      })
    ).json()
  ).data;
  assert.equal(receipt.status, 'successful');
  const [gift] = await q(
    `SELECT route, status FROM giving_gifts WHERE id = $1`,
    [giftId],
  );
  assert.equal(gift.route, 'direct');

  // 7. One gift_payment: the organisation's payable is credited ₦9,700, TipMe's fee ₦300, and no
  // line touches held_for_recipients.
  const bookings = await q(
    `SELECT id FROM ledger_transactions WHERE gift_id = $1 AND operation_type = 'gift_payment'`,
    [giftId],
  );
  assert.equal(bookings.length, 1);
  const lines = await q(
    `SELECT a.code, e.side, e.amount_minor::text AS amount, e.organisation_id
       FROM ledger_entries e JOIN ledger_accounts a ON a.id = e.account_id
      WHERE e.transaction_id = $1`,
    [bookings[0].id],
  );
  const payable = lines.find((l) => l.code === 'organisation_payable');
  assert.deepEqual(payable, {
    code: 'organisation_payable',
    side: 'credit',
    amount: '970000',
    organisation_id: id,
  });
  const fee = lines.find((l) => l.code === 'platform_fee_revenue');
  assert.equal(fee?.side, 'credit');
  assert.equal(BigInt(fee.amount), 30_000n);
  assert.ok(!lines.some((l) => l.code === 'held_for_recipients'));
});
