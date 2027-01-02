import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, test } from 'node:test';
import { startTelemetry } from '../../packages/observability/dist/index.js';
import { InMemorySpanExporter } from '../../packages/observability/dist/testing.js';
import { openTestDatabase } from '../../packages/database/dist/test-support.js';
import * as ops from '../../packages/database/dist/index.js';
import { createMockProvider } from '../../packages/payments/dist/index.js';
import { seedBusiness } from '../../packages/database/test/integration/business-fixtures.mjs';
import { REDIS_URL, Redis, WEB, opsSignIn, startStack } from './helpers.mjs';

// Transactions and one person's money (board batch 54), through the API: who may see which, what is
// written down about each look, and that none of it changes anything.

startTelemetry({
  serviceName: 'tipme-integration',
  sampleRatio: 1,
  spanExporter: new InMemorySpanExporter(),
});

const [ADA] = ops.DEMO_PROFILES;
const STAFF_PHONE = '+2348037781154';

let database;
let stack;
let redis;
let staff;
let staffId;
let tipId;
let businessId;
/** The audit log only ever grows, so each test counts from here. */
let mark;

const q = (text, values = []) =>
  database.pool.query(text, values).then((result) => result.rows);
const roleWith = async (permissions) => {
  const id = `role_${randomUUID().slice(0, 8)}`;
  await q(`INSERT INTO roles (id, name) VALUES ($1, $1)`, [id]);
  for (const permission of permissions)
    await q(
      `INSERT INTO role_permissions (role_id, permission) VALUES ($1, $2)`,
      [id, permission],
    );
  await q(`UPDATE staff SET role_id = $2 WHERE user_id = $1`, [staffId, id]);
};
const get = (path) =>
  fetch(`${stack.api}${path}`, { headers: { cookie: staff.cookie } });
const data = async (path) => {
  const response = await get(path);
  assert.equal(response.status, 200, path);
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  return (await response.json()).data;
};
const looks = (action) =>
  q(
    `SELECT staff_user_id, permission, subject_type, subject_id FROM audit_events
      WHERE action = $1 AND seq > $2 ORDER BY seq`,
    [action, mark],
  );

before(async () => {
  database = await openTestDatabase();
  await database.reset();
  await ops.ensureOwnerRole(database.db);
  await ops.seedDemoProfiles(database.db);
  stack = await startStack({
    databaseUrl: database.url,
    apiEnv: {
      WEB_ORIGIN: WEB,
      RATE_LIMIT_AUTH_PER_HOUR: '1000',
      BUSINESS_ENABLED: 'true',
    },
  });
  redis = new Redis(REDIS_URL);
  staff = await opsSignIn(stack.api, database.db, STAFF_PHONE);
  [{ id: staffId }] = await q(`SELECT id FROM users WHERE phone_e164 = $1`, [
    STAFF_PHONE,
  ]);
  const quote = await ops.createQuote(database.db, {
    handle: 'ada',
    tipMinor: 400000n,
    currency: 'NGN',
  });
  const intent = await ops.createPaymentIntent(database.db, {
    quoteId: quote.quoteId,
    idempotencyKey: randomUUID(),
  });
  tipId = intent.tipId;
  const reference = `mock_pay_${randomUUID()}`;
  await ops.markAttemptInitiated(database.db, {
    attemptId: intent.attemptId,
    provider: 'mock',
    providerReference: reference,
  });
  await ops.recordProviderEvent(database.db, {
    provider: 'mock',
    providerEventId: `evt_${randomUUID()}`,
    eventType: 'payment.succeeded',
    attemptId: intent.attemptId,
    providerReference: reference,
    amountMinor: 400000n,
    currency: 'NGN',
    providerFeeMinor: 3000n,
    signatureVerified: true,
    payload: {},
  });
  ({ businessId } = await seedBusiness(database));
});
after(async () => {
  await redis?.quit();
  await stack?.stop();
  await database?.close();
});
beforeEach(async () => {
  await q(`UPDATE staff SET role_id = 'owner' WHERE user_id = $1`, [staffId]);
  [{ mark }] = await q(
    `SELECT COALESCE(max(seq), 0)::text AS mark FROM audit_events`,
  );
});

const LIST = '/v1/ops/transactions?kind=tips&page=1&perPage=25';

test('each needs its own permission, and signing in', async () => {
  const money = `/v1/ops/users/${ADA.userId}/money`;
  const business = `/v1/ops/businesses/${businessId}/money`;
  // Signed out, the staff area isn't there at all.
  assert.equal((await fetch(`${stack.api}${LIST}`)).status, 404);
  await roleWith(['search.view']);
  assert.equal((await get(LIST)).status, 200);
  assert.equal((await get(`/v1/ops/transactions/tips/${tipId}`)).status, 200);
  for (const path of [money, business]) {
    assert.equal((await get(path)).status, 403);
    assert.equal((await get(`${path}/partner`)).status, 403);
  }
  await roleWith(['private.view']);
  assert.equal((await get(LIST)).status, 403);
  assert.equal((await get(`/v1/ops/transactions/tips/${tipId}`)).status, 403);
  for (const path of [money, business])
    assert.equal((await get(path)).status, 200);
});

test('the list, and one of them in full; each look is written down without what was typed', async () => {
  const page = await data(`${LIST}&q=%40ada`);
  assert.equal(page.total, 1);
  assert.equal(page.head.amountMinor, '400000');
  assert.equal(page.items[0].id, tipId);
  assert.equal(page.items[0].party.handle, 'ada');
  const one = await data(`/v1/ops/transactions/tips/${tipId}`);
  assert.equal(one.id, tipId);
  assert.ok(one.steps.length > 1);
  assert.deepEqual(await looks('transactions.listed'), [
    {
      staff_user_id: staffId,
      permission: 'search.view',
      subject_type: 'transactions',
      subject_id: 'tips, page 1 of 25, search of 4 characters',
    },
  ]);
  assert.deepEqual(await looks('transaction.viewed'), [
    {
      staff_user_id: staffId,
      permission: 'search.view',
      subject_type: 'tip',
      subject_id: tipId,
    },
  ]);
});

test('what isn’t there is refused plainly', async () => {
  assert.equal((await get('/v1/ops/transactions?kind=coins')).status, 400);
  assert.equal((await get(`/v1/ops/transactions/coins/${tipId}`)).status, 404);
  for (const id of ['nope', randomUUID()]) {
    assert.equal((await get(`/v1/ops/transactions/tips/${id}`)).status, 404);
    assert.equal((await get(`/v1/ops/users/${id}/money`)).status, 404);
    assert.equal((await get(`/v1/ops/users/${id}/money/partner`)).status, 404);
    assert.equal((await get(`/v1/ops/businesses/${id}/money`)).status, 404);
  }
  assert.deepEqual(await looks('money.viewed'), []);
});

test('one person’s money, then the payment partner’s side of it; both looks are written down', async () => {
  const path = `/v1/ops/users/${ADA.userId}/money`;
  const money = await data(path);
  assert.equal(money.owner.handle, 'ada');
  assert.equal(
    money.readyMinor,
    (await ops.balanceOf(database.db, ADA.id)).availableMinor.toString(),
  );
  assert.equal(money.latest[0].id, tipId);
  const mock = createMockProvider({ redis, prefix: stack.prefix });
  await mock.markPayoutBalance(ADA.id, BigInt(money.readyMinor) - 120_000n);
  const before = await q(`SELECT count(*)::int AS n FROM outbox_events`);
  const { reading } = await data(`${path}/partner`);
  assert.equal(reading.gapMinor, '120000');
  assert.equal(reading.matches, false);
  assert.deepEqual(
    await q(`SELECT count(*)::int AS n FROM outbox_events`),
    before,
  );
  const row = {
    staff_user_id: staffId,
    permission: 'private.view',
    subject_type: 'user',
    subject_id: ADA.userId,
  };
  assert.deepEqual(await looks('money.viewed'), [row]);
  assert.deepEqual(await looks('money.partner_read'), [row]);
});

test('a business’s money', async () => {
  const money = await data(`/v1/ops/businesses/${businessId}/money`);
  assert.equal(money.owner.kind, 'business');
  assert.equal(money.readyMinor, '0');
  const [row] = await looks('money.viewed');
  assert.equal(row.subject_type, 'business');
  assert.equal(row.subject_id, businessId);
});
