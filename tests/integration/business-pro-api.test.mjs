import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, afterEach, before, test } from 'node:test';
import { startTelemetry } from '../../packages/observability/dist/index.js';
import { InMemorySpanExporter } from '../../packages/observability/dist/testing.js';
import { BusinessProController } from '../../apps/api/dist/business/business-pro.controller.js';
import {
  confirmProCheckout,
  currentProPrice,
  mailSealing,
  openIssueFromEvent,
  resolveIssue,
  seedDemoProfiles,
} from '../../packages/database/dist/index.js';
import { openTestDatabase } from '../../packages/database/dist/test-support.js';
import {
  seedBusiness,
  seedManager,
  seedMember,
} from '../../packages/database/test/integration/business-fixtures.mjs';
import {
  MAIL_SEAL_KEY,
  WEB,
  browserHeaders,
  openEventStream,
  setSwitch,
  signIn,
  startStack,
} from './helpers.mjs';

// Business Pro, plan Task B1: an owner buys a month for their business on pretend money. The price
// is the server's; Business Pro starts only from the confirmed payment, never from a redirect.

startTelemetry({
  serviceName: 'tipme-integration',
  sampleRatio: 1,
  spanExporter: new InMemorySpanExporter(),
});

const ADA_PHONE = '+2348000000001';
const TOBI_PHONE = '+2348000000002';
const ON = ['business', 'business_pro', 'pro_billing', 'business_pro_billing'];

let database;
let stack;
let ada;
let tobi;
const q = (text, values = []) =>
  database.pool.query(text, values).then((result) => result.rows);
const person = async (phone, handle) => {
  const { cookie } = await signIn(stack.api, phone);
  const [row] = await q(
    'SELECT id AS "profileId", user_id AS "userId" FROM profiles WHERE handle = $1',
    [handle],
  );
  return { cookie, ...row };
};
const reset = async () => {
  for (const key of [...ON, 'live_payments'])
    await setSwitch(database.pool, key, true);
  for (const key of ['pro_auto_renew', 'pro_pay_from_balance'])
    await setSwitch(database.pool, key, false);
};
before(async () => {
  database = await openTestDatabase();
  await database.reset();
  await seedDemoProfiles(database.db);
  stack = await startStack({
    databaseUrl: database.url,
    apiEnv: {
      WEB_ORIGIN: WEB,
      RATE_LIMIT_AUTH_PER_HOUR: '1000',
      LIVE_UPDATES_ENABLED: 'true',
    },
    // The webhook path alone decides here: the read-back waits ten minutes.
    workerEnv: { RECONCILE_INTERVAL_MS: '600000' },
  });
  await reset();
  ada = await person(ADA_PHONE, 'ada');
  tobi = await person(TOBI_PHONE, 'tobi');
});
afterEach(reset);
after(async () => {
  await stack?.stop();
  await database?.close();
});

const texts = [];
const answer = async (response) => {
  const text = await response.text();
  texts.push(text);
  const body = JSON.parse(text);
  return { status: response.status, data: body.data, code: body.error?.code };
};
const base = (id) => `${stack.api}/v1/me/businesses/${id}/pro`;
const read = async (who, id) =>
  answer(await fetch(base(id), { headers: { cookie: who.cookie } }));
const priceNow = async () =>
  String(
    (await currentProPrice(database.db, new Date(), 'business')).amountMinor,
  );
const buy = async (who, id, body = {}, key = randomUUID()) =>
  answer(
    await fetch(`${base(id)}/purchases`, {
      method: 'POST',
      headers: browserHeaders(who.cookie, { 'idempotency-key': key }),
      body: JSON.stringify({ expectedAmountMinor: await priceNow(), ...body }),
    }),
  );
const purchaseOf = async (who, id, purchaseId) =>
  answer(
    await fetch(`${base(id)}/purchases/${purchaseId}`, {
      headers: { cookie: who.cookie },
    }),
  );
const autoRenewOff = async (who, id) =>
  answer(
    await fetch(`${base(id)}/auto-renew/off`, {
      method: 'POST',
      headers: browserHeaders(who.cookie),
    }),
  );
const pay = async (purchase, outcome = 'succeed', method = 'card') =>
  answer(
    await fetch(
      `${stack.api}/v1/mock-provider/checkout/${purchase.checkoutUrl.split('/').at(-1)}`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ outcome, method }),
      },
    ),
  );
const count = async (sql, values) => (await q(sql, values))[0].n;
const purchasesOf = (id) =>
  count('SELECT count(*)::int AS n FROM pro_purchases WHERE business_id = $1', [
    id,
  ]);
const planOf = async (id) =>
  (await q('SELECT plan FROM businesses WHERE id = $1', [id]))[0].plan;
const adasBusiness = (options = {}) =>
  seedBusiness(database, { owner: ada.userId, ...options });

test('an owner reads the plan, the limits and the server’s price; nothing bought yet', async () => {
  const { businessId } = await adasBusiness();
  const response = await fetch(base(businessId), {
    headers: { cookie: ada.cookie },
  });
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  const { status, data } = await answer(response);
  assert.equal(status, 200);
  assert.deepEqual(data, {
    plan: 'free',
    usage: {
      plan: 'free',
      staff: { used: 0, limit: 3 },
      locations: { used: 1, limit: 1 },
    },
    current: null,
    next: null,
    openPurchase: null,
    paymentUnderReview: false,
    price: { amountMinor: '500000', currency: 'NGN', interval: 'month' },
    methods: ['card'],
    balanceMinor: null,
    billingOn: true,
    canBuy: true,
    autoRenew: {
      available: { card: false, balance: false },
      on: false,
      refused: false,
      source: null,
    },
    lapsedAt: null,
    ownerName: null,
  });
});

test('pretend money end to end: a redirect changes nothing, the confirmed payment starts Business Pro once', async () => {
  const { businessId } = await adasBusiness();
  const key = randomUUID();
  const opened = await buy(ada, businessId, {}, key);
  assert.equal(opened.status, 201);
  assert.equal(opened.data.status, 'PENDING');
  assert.equal(opened.data.amountMinor, '500000');
  assert.match(
    opened.data.checkoutUrl,
    /^http:\/\/localhost:3000\/mock-checkout\/mock_pro_/,
  );
  // The same key: the same purchase and checkout, one row.
  const again = await buy(ada, businessId, {}, key);
  assert.equal(again.status, 201);
  assert.deepEqual(again.data, opened.data);
  assert.equal(await purchasesOf(businessId), 1);
  // The same key for another amount is a different request.
  const conflict = await buy(
    ada,
    businessId,
    { expectedAmountMinor: '400000' },
    key,
  );
  assert.equal(conflict.status, 409);
  assert.equal(conflict.code, 'IDEMPOTENCY_CONFLICT');

  // Coming back from the checkout proves nothing.
  const { purchaseId } = opened.data;
  assert.equal(
    (await purchaseOf(ada, businessId, purchaseId)).data.status,
    'PENDING',
  );
  assert.equal(await planOf(businessId), 'free');
  assert.equal(
    (await read(ada, businessId)).data.openPurchase.purchaseId,
    purchaseId,
  );

  const paid = await pay(opened.data, 'succeed', 'bank_transfer');
  assert.equal(paid.status, 201);
  assert.equal(
    paid.data.returnUrl,
    `${WEB}/dashboard/business?business=${businessId}#plan`,
  );
  const { data } = await read(ada, businessId);
  assert.equal(data.plan, 'pro');
  assert.equal(data.current.paidBy, 'bank_transfer');
  assert.ok(Date.parse(data.current.endsAt) > Date.now());
  assert.ok(
    Date.parse(data.current.graceEndsAt) > Date.parse(data.current.endsAt),
  );
  assert.equal(data.openPurchase, null);
  assert.deepEqual(data.usage.staff, { used: 0, limit: 25 });
  assert.equal(
    (await purchaseOf(ada, businessId, purchaseId)).data.status,
    'PAID',
  );
  // Booked once, balanced, one month; and the owner's own page is still Free.
  assert.equal(
    await count(
      'SELECT count(*)::int AS n FROM ledger_transactions WHERE operation_key = $1',
      [`pro.${purchaseId}`],
    ),
    1,
  );
  const [sum] = await q(
    `SELECT sum(CASE WHEN e.side = 'debit' THEN e.amount_minor ELSE -e.amount_minor END)::text AS off
       FROM ledger_entries e JOIN ledger_transactions t ON t.id = e.transaction_id
      WHERE t.operation_key = $1`,
    [`pro.${purchaseId}`],
  );
  assert.equal(sum.off, '0');
  assert.equal(
    await count(
      'SELECT count(*)::int AS n FROM pro_periods WHERE business_id = $1',
      [businessId],
    ),
    1,
  );
  const [page] = await q('SELECT plan, staff_pro FROM profiles WHERE id = $1', [
    ada.profileId,
  ]);
  assert.deepEqual(page, { plan: 'free', staff_pro: false });
  const mine = await answer(
    await fetch(`${stack.api}/v1/me/pro`, { headers: { cookie: ada.cookie } }),
  );
  assert.equal(mine.data.plan, 'free');
  assert.equal(mine.data.current, null);
});

test('a declined payment starts nothing, and another can be opened', async () => {
  const { businessId } = await adasBusiness();
  const opened = await buy(ada, businessId);
  await pay(opened.data, 'decline');
  assert.equal(
    (await purchaseOf(ada, businessId, opened.data.purchaseId)).data.status,
    'FAILED',
  );
  assert.equal(await planOf(businessId), 'free');
  assert.equal((await buy(ada, businessId)).status, 201);
});

test('buying needs the CSRF header and an Idempotency-Key, and takes no price or fee of its own', async () => {
  const { businessId } = await adasBusiness();
  const send = async (headers, body) =>
    (
      await answer(
        await fetch(`${base(businessId)}/purchases`, {
          method: 'POST',
          headers,
          body: JSON.stringify(body),
        }),
      )
    ).status;
  const body = { expectedAmountMinor: '500000' };
  assert.equal(
    await send(
      browserHeaders(undefined, { 'idempotency-key': randomUUID() }),
      body,
    ),
    401,
  );
  assert.equal(
    await send(
      {
        origin: WEB,
        'content-type': 'application/json',
        cookie: ada.cookie,
        'idempotency-key': randomUUID(),
      },
      body,
    ),
    403,
  );
  assert.equal(await send(browserHeaders(ada.cookie), body), 400);
  assert.equal(
    await send(
      browserHeaders(ada.cookie, { 'idempotency-key': randomUUID() }),
      { ...body, amountMinor: '100' },
    ),
    400,
  );
  assert.equal(await purchasesOf(businessId), 0);
});

test('a price that changed since the owner saw it is 409 PRO_PRICE_CHANGED, and nothing opens', async () => {
  const { businessId } = await adasBusiness();
  const stale = await buy(ada, businessId, { expectedAmountMinor: '700000' });
  assert.equal(stale.status, 409);
  assert.equal(stale.code, 'PRO_PRICE_CHANGED');
  assert.equal(await purchasesOf(businessId), 0);
});

test('a business pays its own price, not personal Pro’s', async (t) => {
  const { businessId } = await adasBusiness();
  const id = randomUUID();
  await q(
    `INSERT INTO pro_prices (id, amount_minor, currency, effective_from, plan, reason, created_at)
     VALUES ($1, 650000, 'NGN', now(), 'business', 'A price for this test', now())`,
    [id],
  );
  t.after(async () => {
    // Prices are append-only: a newer row puts the launch price back.
    await q(
      `INSERT INTO pro_prices (id, amount_minor, currency, effective_from, plan, reason, created_at)
       VALUES ($1, 500000, 'NGN', now(), 'business', 'Back to the launch price', now())`,
      [randomUUID()],
    );
  });
  assert.equal((await read(ada, businessId)).data.price.amountMinor, '650000');
  const personal = await buy(ada, businessId, {
    expectedAmountMinor: '500000',
  });
  assert.equal(personal.code, 'PRO_PRICE_CHANGED');
  const opened = await buy(ada, businessId);
  assert.equal(opened.data.amountMinor, '650000');
});

test('two owners buying at once open one purchase, and the loser is told', async () => {
  const { businessId } = await adasBusiness();
  await seedManager(database, { businessId, userId: tobi.userId });
  const results = await Promise.all([
    buy(ada, businessId),
    buy(tobi, businessId),
  ]);
  assert.deepEqual(results.map((r) => r.status).sort(), [201, 409]);
  assert.equal(results.find((r) => r.status === 409).code, 'PRO_PURCHASE_OPEN');
  assert.equal(await purchasesOf(businessId), 1);
  // Either owner sees it and can carry on with it.
  const winner = results.find((r) => r.status === 201).data;
  for (const who of [ada, tobi])
    assert.equal(
      (await read(who, businessId)).data.openPurchase.purchaseId,
      winner.purchaseId,
    );
  await pay(winner);
  assert.equal(await planOf(businessId), 'pro');
  // The next month is queued; a third is refused while it waits.
  const next = await buy(tobi, businessId);
  assert.equal(next.status, 201);
  await pay(next.data);
  const { data } = await read(ada, businessId);
  assert.equal(data.next.startsAt, data.current.endsAt);
  const third = await buy(ada, businessId);
  assert.equal(third.status, 409);
  assert.equal(third.code, 'PRO_ALREADY_RENEWED');
});

test('a location manager sees the plan and whom to ask, never the price, and can’t buy', async () => {
  const { businessId, locations } = await adasBusiness();
  await seedManager(database, {
    businessId,
    userId: tobi.userId,
    locationId: locations[0].id,
  });
  const opened = await buy(ada, businessId);
  const { status, data } = await read(tobi, businessId);
  assert.equal(status, 200);
  assert.equal(data.plan, 'free');
  assert.equal(data.price, null);
  assert.deepEqual(data.methods, []);
  assert.equal(data.canBuy, false);
  assert.equal(data.openPurchase, null);
  assert.equal(data.balanceMinor, null);
  const [{ name }] = await q(
    'SELECT display_name AS name FROM profiles WHERE id = $1',
    [ada.profileId],
  );
  assert.equal(data.ownerName, name);
  for (const refused of [
    await buy(tobi, businessId),
    await purchaseOf(tobi, businessId, opened.data.purchaseId),
    await autoRenewOff(tobi, businessId),
  ]) {
    assert.equal(refused.status, 403);
    assert.equal(refused.code, 'OWNER_REQUIRED');
  }
});

test('another business’s owner finds nothing', async () => {
  const mine = await adasBusiness();
  const theirs = await seedBusiness(database, { owner: tobi.userId });
  const opened = await buy(ada, mine.businessId);
  for (const refused of [
    await read(tobi, mine.businessId),
    await buy(tobi, mine.businessId),
    await autoRenewOff(tobi, mine.businessId),
    await purchaseOf(tobi, mine.businessId, opened.data.purchaseId),
    // Their own business, someone else's purchase.
    await purchaseOf(tobi, theirs.businessId, opened.data.purchaseId),
    await purchaseOf(ada, mine.businessId, 'not-an-id'),
    await read(ada, 'not-an-id'),
  ])
    assert.equal(refused.status, 404);
  assert.equal(await purchasesOf(mine.businessId), 1);
});

test('only a verified business can buy (R11)', async () => {
  for (const status of ['pending', 'suspended']) {
    const { businessId } = await adasBusiness({ status });
    const { data } = await read(ada, businessId);
    assert.equal(data.canBuy, false, status);
    const refused = await buy(ada, businessId);
    assert.equal(refused.status, 403, status);
    assert.equal(refused.code, 'BUSINESS_NOT_VERIFIED', status);
    assert.equal(await purchasesOf(businessId), 0);
  }
});

test('with business_pro or business off, every route is 404 as an unknown path', async () => {
  const { businessId } = await adasBusiness();
  for (const key of ['business_pro', 'business']) {
    await setSwitch(database.pool, key, false);
    for (const refused of [
      await read(ada, businessId),
      await buy(ada, businessId),
      await purchaseOf(ada, businessId, randomUUID()),
      await autoRenewOff(ada, businessId),
    ]) {
      assert.equal(refused.status, 404, key);
      assert.equal(refused.code, 'NOT_FOUND', key);
    }
    await setSwitch(database.pool, key, true);
  }
});

test('buying needs business_pro_billing, pro_billing and live payments; reading does not', async () => {
  const { businessId } = await adasBusiness();
  for (const key of ['business_pro_billing', 'pro_billing', 'live_payments']) {
    await setSwitch(database.pool, key, false);
    const { status, data } = await read(ada, businessId);
    assert.equal(status, 200, key);
    assert.equal(data.billingOn, false, key);
    const refused = await buy(ada, businessId);
    assert.equal(refused.status, 404, key);
    assert.equal(refused.code, 'PRO_BILLING_OFF', key);
    assert.equal(await purchasesOf(businessId), 0, key);
    await setSwitch(database.pool, key, true);
    assert.equal((await read(ada, businessId)).data.billingOn, true, key);
  }
  // Personal Pro doesn't wait for the business switch.
  await setSwitch(database.pool, 'business_pro_billing', false);
  const mine = await answer(
    await fetch(`${stack.api}/v1/me/pro`, { headers: { cookie: ada.cookie } }),
  );
  assert.equal(mine.data.billingOn, true);
});

test('live payments held: the same key still answers its open purchase, a new one is refused', async () => {
  const { businessId } = await adasBusiness();
  const key = randomUUID();
  const opened = await buy(ada, businessId, {}, key);
  await setSwitch(database.pool, 'live_payments', false);
  const replay = await buy(ada, businessId, {}, key);
  assert.equal(replay.status, 201);
  assert.deepEqual(replay.data, opened.data);
  const fresh = await buy(ada, businessId);
  assert.equal(fresh.status, 404);
  assert.equal(fresh.code, 'PRO_BILLING_OFF');
});

test('a payment confirmed after the switches go off still counts, once', async () => {
  const { businessId } = await adasBusiness();
  const opened = await buy(ada, businessId);
  for (const key of ['business_pro_billing', 'pro_billing', 'live_payments'])
    await setSwitch(database.pool, key, false);
  assert.equal((await pay(opened.data)).status, 201);
  assert.equal(await planOf(businessId), 'pro');
  assert.equal(
    (await purchaseOf(ada, businessId, opened.data.purchaseId)).data.status,
    'PAID',
  );
  // The partner says it again: nothing is booked or started twice.
  const again = await confirmProCheckout(database.db, {
    purchaseId: opened.data.purchaseId,
    verified: {
      status: 'succeeded',
      amountMinor: 500000n,
      currency: 'NGN',
      feeMinor: 10000n,
      method: 'NGN_CARD',
    },
    sealing: mailSealing(Buffer.from(MAIL_SEAL_KEY, 'base64')),
    now: new Date(),
  });
  assert.equal(again.outcome, 'already');
  assert.equal(
    await count(
      'SELECT count(*)::int AS n FROM pro_periods WHERE business_id = $1',
      [businessId],
    ),
    1,
  );
});

test('paying from the business balance is not offered, even with personal Pro’s switch on', async () => {
  const { businessId } = await adasBusiness();
  await setSwitch(database.pool, 'pro_pay_from_balance', true);
  const { data } = await read(ada, businessId);
  assert.deepEqual(data.methods, ['card']);
  assert.equal(data.balanceMinor, null);
  assert.equal(data.autoRenew.available.balance, false);
  const refused = await buy(ada, businessId, { method: 'balance' });
  assert.equal(refused.status, 400);
  assert.equal(refused.code, 'VALIDATION_FAILED');
  assert.equal(await purchasesOf(businessId), 0);
});

// ---- Auto-renew on a saved card, behind pro_auto_renew as personal Pro's is ----

const withEmail = (who, email) =>
  q('UPDATE users SET email = $2, email_verified_at = now() WHERE id = $1', [
    who.userId,
    email,
  ]);
const renewRow = async (id) =>
  (
    await q('SELECT * FROM business_pro_auto_renew WHERE business_id = $1', [
      id,
    ])
  )[0];

test('auto-renew off by its switch: not offered, and asking for it is refused', async () => {
  const { businessId } = await adasBusiness();
  const refused = await buy(ada, businessId, { autoRenew: true });
  assert.equal(refused.status, 400);
  assert.equal(refused.code, 'VALIDATION_FAILED');
  assert.equal(await purchasesOf(businessId), 0);
  assert.equal(await renewRow(businessId), undefined);
});

test('while a payment is under review: owners are told, a second purchase is refused, and staff closing it reopens buying', async () => {
  const { businessId, locations } = await adasBusiness();
  await seedManager(database, {
    businessId,
    userId: tobi.userId,
    locationId: locations[0].id,
  });
  const opened = await buy(ada, businessId);
  await confirmProCheckout(database.db, {
    purchaseId: opened.data.purchaseId,
    verified: {
      status: 'succeeded',
      amountMinor: 100n,
      currency: 'NGN',
      feeMinor: 0n,
    },
    now: new Date(),
    sealing: mailSealing(Buffer.from(MAIL_SEAL_KEY, 'base64')),
  });
  const mine = (await read(ada, businessId)).data;
  assert.equal(mine.paymentUnderReview, true);
  assert.equal(mine.openPurchase, null);
  assert.equal((await read(tobi, businessId)).data.paymentUnderReview, false);
  const second = await buy(ada, businessId);
  assert.equal(second.status, 409);
  assert.equal(second.code, 'PRO_PAYMENT_IN_REVIEW');
  assert.match(texts.at(-1), /still checking/);
  assert.equal(await purchasesOf(businessId), 1);

  const issue = async () =>
    (
      await q(
        `SELECT id, status FROM issues WHERE dedupe_key LIKE 'event.pro.amount_mismatch.' || $1 || '%'`,
        [opened.data.purchaseId],
      )
    )[0];
  while (!(await issue())) await new Promise((done) => setTimeout(done, 200));
  assert.equal((await buy(ada, businessId)).code, 'PRO_PAYMENT_IN_REVIEW');
  await resolveIssue(database.db, {
    issueId: (await issue()).id,
    staffUserId: tobi.userId,
    reason: 'Sent back at the partner',
    outcome: 'resolved_by_provider',
  });
  assert.equal((await read(ada, businessId)).data.paymentUnderReview, false);
  assert.equal((await buy(ada, businessId)).status, 201);
});

test('ticked and paid, the card is saved for the business only; any owner can turn it off', async () => {
  await withEmail(ada, 'ada-pro@example.com');
  await withEmail(tobi, 'tobi-pro@example.com');
  await setSwitch(database.pool, 'pro_auto_renew', true);
  const { businessId } = await adasBusiness();
  await seedManager(database, { businessId, userId: tobi.userId });
  assert.deepEqual((await read(ada, businessId)).data.autoRenew, {
    available: { card: true, balance: false },
    on: false,
    refused: false,
    source: null,
  });
  const opened = await buy(ada, businessId, { autoRenew: true });
  assert.equal(opened.status, 201);
  // The co-owner reads that finishing this payment turns renewing on.
  assert.equal(
    (await read(tobi, businessId)).data.openPurchase.startsAutoRenew,
    true,
  );
  // Opted in, not paid: nothing is on yet.
  assert.equal((await renewRow(businessId)).enabled, false);
  // The co-owner can't take over the card of a checkout still open.
  const second = await buy(tobi, businessId, { autoRenew: true });
  assert.equal(second.code, 'PRO_PURCHASE_OPEN');
  assert.equal((await renewRow(businessId)).set_by, ada.userId);
  await pay(opened.data);
  assert.deepEqual((await read(ada, businessId)).data.autoRenew, {
    available: { card: true, balance: false },
    on: true,
    refused: false,
    source: 'saved_card',
  });
  assert.equal(
    await count('SELECT count(*)::int AS n FROM pro_auto_renew'),
    0,
    'the owner’s own Pro is untouched',
  );
  // One card at a time: a co-owner turns it off before saving their own.
  assert.equal(
    (await read(tobi, businessId)).data.autoRenew.available.card,
    false,
  );
  const theirs = await buy(tobi, businessId, { autoRenew: true });
  assert.equal(theirs.status, 400);
  assert.equal((await renewRow(businessId)).set_by, ada.userId);

  await setSwitch(database.pool, 'pro_auto_renew', false);
  const off = await autoRenewOff(tobi, businessId);
  assert.equal(off.status, 200);
  assert.deepEqual(off.data, { on: false });
  const row = await renewRow(businessId);
  assert.equal(row.enabled, false);
  assert.equal(row.payment_method_reference, null);
});

test('auto-renew needs a verified email, as personal Pro’s does', async () => {
  await setSwitch(database.pool, 'pro_auto_renew', true);
  await q(
    'UPDATE users SET email = NULL, email_verified_at = NULL WHERE id = $1',
    [ada.userId],
  );
  const { businessId } = await adasBusiness();
  const refused = await buy(ada, businessId, { autoRenew: true });
  assert.equal(refused.code, 'PRO_AUTO_RENEW_NEEDS_EMAIL');
  assert.equal(await purchasesOf(businessId), 0);
});

test('turning auto-renew off when it was never on answers off', async () => {
  const { businessId } = await adasBusiness();
  const off = await autoRenewOff(ada, businessId);
  assert.equal(off.status, 200);
  assert.deepEqual(off.data, { on: false });
});

test('the staff counted are the business’s, not its owners', async () => {
  const { businessId, locations } = await adasBusiness();
  await seedMember(database, {
    locationId: locations[0].id,
    profileId: tobi.profileId,
  });
  await seedMember(database, {
    locationId: locations[0].id,
    profileId: ada.profileId,
  });
  assert.equal((await read(ada, businessId)).data.usage.staff.used, 1);
});

test('the receipt goes once to the owner who paid, never as a personal Pro receipt', async () => {
  await withEmail(ada, 'ada-pro@example.com');
  await withEmail(tobi, 'tobi-pro@example.com');
  const { businessId } = await adasBusiness();
  await seedManager(database, { businessId, userId: tobi.userId });
  const opened = await buy(tobi, businessId);
  await pay(opened.data);
  const mails = await q(
    `SELECT type, user_id FROM mail_messages WHERE dedupe_key LIKE '%' || $1`,
    [opened.data.purchaseId],
  );
  assert.deepEqual(mails, [
    { type: 'business_pro_receipt', user_id: tobi.userId },
  ]);
});

test('a settled purchase tells the business’s people (business.changed), never pro.changed', async (t) => {
  const { businessId } = await adasBusiness();
  const stream = await openEventStream(`${stack.api}/v1/me/events`, {
    cookie: ada.cookie,
    origin: WEB,
  });
  t.after(() => stream.close());
  await stream.waitFor(/"type":"ready"/);
  const opened = await buy(ada, businessId);
  await pay(opened.data);
  await stream.waitFor(/"type":"business.changed"/);
  assert.ok(
    !stream.frames.some((f) => /pro\.changed|profile\.changed/.test(f)),
  );
});

test('real money also needs the business’s slug let through', async () => {
  const { businessId, slug } = await adasBusiness();
  const readWith = async (settings) => {
    const controller = new BusinessProController(
      { WEB_ORIGIN: WEB, PAYMENT_PROVIDER: 'bachs-live', ...settings },
      { db: database.db },
      { name: 'bachs', live: true, provider: {}, money: {} },
      { on: async () => true },
    );
    const { data } = await controller.read({ userId: ada.userId }, businessId);
    return data.billingOn;
  };
  assert.equal(await readWith({ PAYMENTS_LIVE_ENABLED: false }), false);
  assert.equal(
    await readWith({
      PAYMENTS_LIVE_ENABLED: true,
      LIVE_CHECKOUT_HANDLES: ['ada'],
    }),
    false,
  );
  assert.equal(
    await readWith({
      PAYMENTS_LIVE_ENABLED: true,
      LIVE_CHECKOUT_HANDLES: [slug],
    }),
    true,
  );
});

test('another amount than the purchase’s books nothing and opens an issue about the business', async () => {
  const { businessId } = await adasBusiness();
  const opened = await buy(ada, businessId);
  const { purchaseId } = opened.data;
  const result = await confirmProCheckout(database.db, {
    purchaseId,
    verified: {
      status: 'succeeded',
      amountMinor: 100n,
      currency: 'NGN',
      feeMinor: 0n,
      method: 'NGN_CARD',
    },
    sealing: mailSealing(Buffer.from(MAIL_SEAL_KEY, 'base64')),
    now: new Date(),
  });
  assert.equal(result.outcome, 'review');
  assert.equal(await planOf(businessId), 'free');
  const [alert] = await q(
    `SELECT event_type, dedupe_key, payload FROM outbox_events
      WHERE event_type = 'pro.amount_mismatch' AND payload->>'purchaseId' = $1`,
    [purchaseId],
  );
  assert.equal(alert.payload.businessId, businessId);
  await openIssueFromEvent(database.db, {
    eventType: alert.event_type,
    dedupeKey: alert.dedupe_key,
    payload: alert.payload,
  });
  const [issue] = await q(
    `SELECT summary, subject FROM issues
      WHERE kind = 'pro_amount_mismatch' AND subject->>'businessId' = $1`,
    [businessId],
  );
  assert.equal(issue.subject.businessId, businessId);
  assert.match(issue.summary, /^A Pro payment for a business came back/);
  assert.match(issue.summary, /can't pay for Pro again until this issue is/);
});

test('no answer names the payment partner', () => {
  assert.ok(texts.length > 20);
  for (const text of texts) assert.doesNotMatch(text, /bachs/i);
});
