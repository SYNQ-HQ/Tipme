import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { after, before, test } from 'node:test';
import { startTelemetry } from '../../packages/observability/dist/index.js';
import { InMemorySpanExporter } from '../../packages/observability/dist/testing.js';
import { openTestDatabase } from '../../packages/database/dist/test-support.js';
import {
  DEMO_PROFILES,
  currentProPrice,
  ensureOwnerRole,
  registerRealSeriousActions,
  seedDemoProfiles,
} from '../../packages/database/dist/index.js';
import { seedOrganisation } from '../../packages/database/test/integration/giving-fixtures.mjs';
import {
  WEB,
  browserHeaders,
  opsSignIn,
  setSwitch,
  signIn,
  startStack,
} from './helpers.mjs';

// TipMe Giving, Task 13 (spec §7): Giving Pro through the API with the `giving` switch on. Staff set
// the price (no default, O3); only the owner buys, by card on the pretend checkout; the month starts
// from the partner's confirmation with the giving settings' 14 days of grace.
startTelemetry({
  serviceName: 'tipme-integration',
  sampleRatio: 1,
  spanExporter: new InMemorySpanExporter(),
});

const [ADA] = DEMO_PROFILES;
const HQ_PHONE = '+2348031295131';
const DAY = 86_400_000;
const REASON = 'Giving Pro launch price agreed with the owner';
let database;
let stack;
let owner;
let hq;
let org;
let revalidateServer;
const revalidations = [];

const q = (text, values = []) =>
  database.pool.query(text, values).then((result) => result.rows);
const texts = [];
const json = async (response) => {
  const text = await response.text();
  texts.push(text);
  return { status: response.status, body: JSON.parse(text) };
};

before(async () => {
  database = await openTestDatabase();
  await database.reset();
  await seedDemoProfiles(database.db);
  await ensureOwnerRole(database.db);
  registerRealSeriousActions();
  // Task 14: the web's revalidation route, to see the giving page told when the plan changes.
  revalidateServer = createServer((request, response) => {
    let raw = '';
    request.on('data', (chunk) => (raw += chunk));
    request.on('end', () => {
      revalidations.push(JSON.parse(raw));
      response.writeHead(200).end('{}');
    });
  });
  await new Promise((resolve) =>
    revalidateServer.listen(0, '127.0.0.1', resolve),
  );
  stack = await startStack({
    databaseUrl: database.url,
    apiEnv: {
      WEB_REVALIDATE_URL: `http://127.0.0.1:${revalidateServer.address().port}/api/revalidate`,
      WEB_ORIGIN: WEB,
      GIVING: 'on',
      RATE_LIMIT_AUTH_PER_HOUR: '1000',
      RATE_LIMIT_HANDLES_PER_MIN: '1000',
    },
  });
  owner = await signIn(stack.api, ADA.phone);
  hq = await signIn(stack.api, HQ_PHONE);
  org = await seedOrganisation(database.pool, { ownerId: ADA.userId });
  const [{ id: hqUser }] = await q(
    `SELECT id FROM users WHERE phone_e164 = $1`,
    [HQ_PHONE],
  );
  await q(
    `INSERT INTO giving_admins (id, organisation_id, user_id, role) VALUES (gen_random_uuid(), $1, $2, 'hq_admin')`,
    [org.organisationId, hqUser],
  );
});
after(async () => {
  await stack.stop();
  await database.close();
  revalidateServer.close();
});

const proPath = (id = org.organisationId) =>
  `/v1/me/giving/organisations/${id}/pro`;
const read = async (cookie = owner.cookie, id) =>
  json(
    await fetch(`${stack.api}${proPath(id)}`, {
      headers: browserHeaders(cookie),
    }),
  );
const buy = async (
  cookie = owner.cookie,
  body = { expectedAmountMinor: '700000', method: 'card' },
  id,
  key = randomUUID(),
) =>
  json(
    await fetch(`${stack.api}${proPath(id)}/purchases`, {
      method: 'POST',
      headers: browserHeaders(cookie, { 'idempotency-key': key }),
      body: JSON.stringify(body),
    }),
  );
const givingPrice = async () =>
  (await currentProPrice(database.db, new Date(), 'giving'))?.amountMinor ??
  null;

test('with no Giving Pro price, it reads as not for sale and buying is refused', async () => {
  const state = await read();
  assert.equal(state.status, 200, JSON.stringify(state.body));
  assert.equal(state.body.data.plan, 'free');
  assert.equal(state.body.data.priceMinor, null);
  assert.equal(state.body.data.period, null);
  assert.equal(state.body.data.billingOn, true);
  const refused = await buy();
  assert.equal(refused.status, 409);
  assert.equal(refused.body.error.code, 'GIVING_PRO_NOT_FOR_SALE');
  assert.equal((await q(`SELECT 1 FROM pro_purchases`)).length, 0);
});

test('buying is card only and needs an Idempotency-Key', async () => {
  const balance = await buy(owner.cookie, {
    expectedAmountMinor: '700000',
    method: 'balance',
  });
  assert.equal(balance.status, 400);
  const noKey = await json(
    await fetch(`${stack.api}${proPath()}/purchases`, {
      method: 'POST',
      headers: browserHeaders(owner.cookie),
      body: JSON.stringify({ expectedAmountMinor: '700000', method: 'card' }),
    }),
  );
  assert.equal(noKey.status, 400);
});

test('staff set ₦7,000: a lone admin acts alone; with a second person it waits', async () => {
  const first = await opsSignIn(
    stack.api,
    database.db,
    `+23484${String(Date.now()).slice(-8)}`,
  );
  const empty = await json(
    await fetch(`${stack.api}/v1/ops/giving-pro-price`, {
      headers: browserHeaders(first.cookie),
    }),
  );
  assert.equal(empty.status, 200);
  assert.equal(empty.body.data.current, null);
  assert.deepEqual(empty.body.data.history, []);
  const set = await json(
    await fetch(`${stack.api}/v1/ops/giving-pro-price`, {
      method: 'POST',
      headers: browserHeaders(first.cookie),
      body: JSON.stringify({ amountMinor: '700000', reason: REASON }),
    }),
  );
  assert.equal(set.status, 200, JSON.stringify(set.body));
  assert.equal(set.body.data.current.amountMinor, '700000');
  assert.equal(set.body.data.current.plan, 'giving');
  assert.equal(set.body.data.actedAlone, true);
  assert.equal(await givingPrice(), 700_000n);
  // The personal and business prices didn't move.
  assert.equal((await currentProPrice(database.db)).amountMinor, 500_000n);
  assert.equal(
    (await currentProPrice(database.db, new Date(), 'business')).amountMinor,
    700_000n,
  );
  // A second qualified person now exists, so the next change waits for them.
  await opsSignIn(
    stack.api,
    database.db,
    `+23485${String(Date.now()).slice(-8)}`,
  );
  const waiting = await json(
    await fetch(`${stack.api}/v1/ops/giving-pro-price`, {
      method: 'POST',
      headers: browserHeaders(first.cookie),
      body: JSON.stringify({ amountMinor: '750000', reason: REASON }),
    }),
  );
  assert.equal(waiting.status, 202, JSON.stringify(waiting.body));
  const [request] = await q(
    `SELECT action, permission, summary FROM approval_requests WHERE status = 'pending'`,
  );
  assert.equal(request.action, 'giving_pro_price.change');
  assert.equal(request.permission, 'pro.price');
  assert.equal(
    request.summary,
    'Change the Giving Pro price from ₦7,000 to ₦7,500 a month, for new months only',
  );
  assert.equal(await givingPrice(), 700_000n);
  const after = await json(
    await fetch(`${stack.api}/v1/ops/giving-pro-price`, {
      headers: browserHeaders(first.cookie),
    }),
  );
  assert.ok(after.body.data.waitingRequestId);
  const [audit] = await q(
    `SELECT reason FROM audit_events WHERE action = 'giving_pro.price_changed'`,
  );
  assert.match(audit.reason, /"to":"700000"/);
});

test('an HQ admin buying or reading gets the unknown organisation answer', async () => {
  const unknown = await buy(owner.cookie, undefined, randomUUID());
  for (const answer of [await buy(hq.cookie), await read(hq.cookie)]) {
    assert.equal(answer.status, 404);
    assert.equal(answer.body.error.code, 'GIVING_ORGANISATION_NOT_FOUND');
    assert.equal(answer.body.error.message, unknown.body.error.message);
  }
  assert.equal(unknown.status, 404);
  assert.equal((await q(`SELECT 1 FROM pro_purchases`)).length, 0);
});

// Live payments hold (spec 2026-12-14): off, Giving Pro can't be bought and reads as not for sale.
test('with live payments held, buying Giving Pro is 404 PRO_BILLING_OFF and nothing opens', async (t) => {
  t.after(() => setSwitch(database.pool, 'live_payments', true));
  await setSwitch(database.pool, 'live_payments', false);
  const refused = await buy();
  assert.equal(refused.status, 404, JSON.stringify(refused.body));
  assert.equal(refused.body.error.code, 'PRO_BILLING_OFF');
  assert.equal((await q(`SELECT 1 FROM pro_purchases`)).length, 0);
  assert.equal((await read()).body.data.billingOn, false);
  await setSwitch(database.pool, 'live_payments', true);
  assert.equal((await read()).body.data.billingOn, true);
});

test('the owner buys on pretend money; the confirmation starts a month with 14 days of grace', async () => {
  const key = randomUUID();
  const opened = await buy(undefined, undefined, undefined, key);
  assert.equal(opened.status, 201, JSON.stringify(opened.body));
  const purchase = opened.body.data;
  // Live payments held (review item 1): the same key still gets this purchase and its checkout.
  await setSwitch(database.pool, 'live_payments', false);
  try {
    const held = await buy(undefined, undefined, undefined, key);
    assert.equal(held.status, 201, JSON.stringify(held.body));
    assert.equal(held.body.data.purchaseId, purchase.purchaseId);
    assert.equal(held.body.data.checkoutUrl, purchase.checkoutUrl);
    const fresh = await buy();
    assert.equal(fresh.status, 404);
    assert.equal(fresh.body.error.code, 'PRO_BILLING_OFF');
  } finally {
    await setSwitch(database.pool, 'live_payments', true);
  }
  assert.equal(purchase.status, 'PENDING');
  assert.equal(purchase.amountMinor, '700000');
  assert.match(
    purchase.checkoutUrl,
    /^http:\/\/localhost:3000\/mock-checkout\/mock_pro_/,
  );
  // Coming back from the checkout proves nothing.
  const open = await read();
  assert.equal(open.body.data.plan, 'free');
  assert.equal(open.body.data.openPurchase.purchaseId, purchase.purchaseId);

  const reference = purchase.checkoutUrl.split('/').at(-1);
  const paid = await json(
    await fetch(`${stack.api}/v1/mock-provider/checkout/${reference}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ outcome: 'succeed', method: 'card' }),
    }),
  );
  assert.equal(paid.status, 201);
  assert.equal(
    paid.body.data.returnUrl,
    `${WEB}/dashboard/giving?org=${org.organisationId}#plan`,
  );
  const state = (await read()).body.data;
  assert.equal(state.plan, 'pro');
  assert.equal(state.period.status, 'ACTIVE');
  assert.equal(
    Date.parse(state.period.graceEndsAt) - Date.parse(state.period.endsAt),
    14 * DAY,
  );
  assert.equal(state.openPurchase, null);
  const [row] = await q(`SELECT plan FROM giving_organisations WHERE id = $1`, [
    org.organisationId,
  ]);
  assert.equal(row.plan, 'pro');
  const [page] = await q(`SELECT plan FROM profiles WHERE id = $1`, [ADA.id]);
  assert.equal(page.plan, 'free');
  // Task 14: Pro started, so the cached giving page is told after commit (its look follows the plan).
  const [{ slug }] = await q(
    `SELECT slug FROM giving_organisations WHERE id = $1`,
    [org.organisationId],
  );
  for (
    let tries = 0;
    tries < 50 && !revalidations.some((body) => body.giving === slug);
    tries += 1
  )
    await new Promise((resolve) => setTimeout(resolve, 100));
  assert.ok(revalidations.some((body) => body.giving === slug));
});

test('Task 14: only the owner reads and saves what stays when Giving Pro ends', async () => {
  const keepPath = `${stack.api}${proPath()}/keep`;
  const keep = (cookie, body) =>
    body === undefined
      ? fetch(keepPath, { headers: browserHeaders(cookie) }).then(json)
      : fetch(keepPath, {
          method: 'POST',
          headers: browserHeaders(cookie),
          body: JSON.stringify(body),
        }).then(json);
  const read = await keep(owner.cookie);
  assert.equal(read.status, 200, JSON.stringify(read.body));
  assert.equal(read.body.data.limit, 6);
  assert.equal(read.body.data.chosen, false);
  assert.equal(read.body.data.categories.length, 6);
  assert.equal(read.body.data.admins.length, 1);
  const hqAdmin = read.body.data.admins[0].adminId;
  assert.equal(read.body.data.keep.adminId, hqAdmin);
  assert.deepEqual(read.body.data.paused, { categories: 0, admins: 0 });

  // An HQ admin gets the unknown organisation answer, reading or saving.
  for (const answer of [
    await keep(hq.cookie),
    await keep(hq.cookie, { categoryIds: [], adminId: null }),
  ]) {
    assert.equal(answer.status, 404);
    assert.equal(answer.body.error.code, 'GIVING_ORGANISATION_NOT_FOUND');
  }
  // G-R13: the owner's own seat isn't an HQ admin to keep; 7 categories is too many.
  const [{ id: ownerSeat }] = await q(
    `SELECT id FROM giving_admins WHERE organisation_id = $1 AND role = 'owner'`,
    [org.organisationId],
  );
  const notHq = await keep(owner.cookie, {
    categoryIds: [],
    adminId: ownerSeat,
  });
  assert.equal(notHq.status, 400);
  assert.equal(notHq.body.error.code, 'VALIDATION_FAILED');
  const tooMany = await keep(owner.cookie, {
    categoryIds: Array.from({ length: 7 }, () => randomUUID()),
    adminId: null,
  });
  assert.equal(tooMany.status, 400);
  assert.equal(tooMany.body.error.code, 'VALIDATION_FAILED');

  const two = read.body.data.categories.slice(0, 2).map((row) => row.id);
  const saved = await keep(owner.cookie, {
    categoryIds: two,
    adminId: hqAdmin,
  });
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  assert.equal(saved.body.data.chosen, true);
  assert.deepEqual(saved.body.data.keep.categoryIds.slice(0, 2), two);
  assert.equal(saved.body.data.keep.categoryIds.length, 6);
  const [row] = await q(
    `SELECT lapse_keep_category_ids, lapse_keep_admin_id FROM giving_organisations WHERE id = $1`,
    [org.organisationId],
  );
  assert.deepEqual(row.lapse_keep_category_ids, two);
  assert.equal(row.lapse_keep_admin_id, hqAdmin);
});

test('an unverified organisation can’t buy yet', async () => {
  const pending = await seedOrganisation(database.pool, {
    ownerId: ADA.userId,
    status: 'pending',
  });
  const refused = await buy(owner.cookie, undefined, pending.organisationId);
  assert.equal(refused.status, 409);
  assert.equal(refused.body.error.code, 'GIVING_NOT_VERIFIED');
  // Fix round 1 (M2): the words fit a purchase as well as staff's pause and restore.
  assert.equal(
    refused.body.error.message,
    'TipMe hasn’t verified this organisation yet, so it can’t do this.',
  );
});

test('no answer names the payment partner', () => {
  assert.ok(texts.length > 5);
  for (const text of texts) assert.doesNotMatch(text, /bachs/i);
});
