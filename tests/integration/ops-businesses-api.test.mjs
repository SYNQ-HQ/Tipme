import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { after, before, test } from 'node:test';
import { startTelemetry } from '../../packages/observability/dist/index.js';
import { InMemorySpanExporter } from '../../packages/observability/dist/testing.js';
import { openTestDatabase } from '../../packages/database/dist/test-support.js';
import * as ops from '../../packages/database/dist/index.js';
import {
  payAtBusiness,
  seedBusiness,
  seedMember,
} from '../../packages/database/test/integration/business-fixtures.mjs';
import {
  MAIL_SEAL_KEY,
  WEB,
  browserHeaders,
  opsSignIn,
  setSwitch,
  signIn,
  startStack,
} from './helpers.mjs';

// TipMe for businesses, PR B2: the Businesses routes under /v1/ops, with the flag on.

startTelemetry({
  serviceName: 'tipme-integration',
  sampleRatio: 1,
  spanExporter: new InMemorySpanExporter(),
});

const REASON = 'Checked the business on a call today';
const [, TOBI] = ops.DEMO_PROFILES;
let database;
let stack;
let owner;
let ownerId;
let searcher;
let plain;
let revalidateServer;
const revalidated = [];

const q = (text, values = []) =>
  database.pool.query(text, values).then((result) => result.rows);
const idOf = async (phone) =>
  (await q(`SELECT id FROM users WHERE phone_e164 = $1`, [phone]))[0].id;
const roleWith = async (permissions) => {
  const id = `role_${randomUUID().slice(0, 8)}`;
  await q(`INSERT INTO roles (id, name) VALUES ($1, $1)`, [id]);
  for (const permission of permissions)
    await q(
      `INSERT INTO role_permissions (role_id, permission) VALUES ($1, $2)`,
      [id, permission],
    );
  return id;
};

before(async () => {
  database = await openTestDatabase();
  await database.reset();
  await ops.seedDemoProfiles(database.db);
  await ops.ensureOwnerRole(database.db);
  revalidateServer = createServer((request, response) => {
    let raw = '';
    request.on('data', (chunk) => (raw += chunk));
    request.on('end', () => {
      revalidated.push(JSON.parse(raw).business);
      response.writeHead(200).end('{}');
    });
  });
  await new Promise((resolve) =>
    revalidateServer.listen(0, '127.0.0.1', resolve),
  );
  stack = await startStack({
    databaseUrl: database.url,
    apiEnv: {
      WEB_ORIGIN: WEB,
      BUSINESS_ENABLED: 'true',
      RATE_LIMIT_AUTH_PER_HOUR: '1000',
      RATE_LIMIT_QUOTES_PER_MIN: '1000',
      RATE_LIMIT_INTENTS_PER_MIN: '1000',
      RATE_LIMIT_OPS_REQUEST_PER_HOUR: '10000',
      WEB_REVALIDATE_URL: `http://127.0.0.1:${revalidateServer.address().port}/api/revalidate`,
    },
  });
  owner = await opsSignIn(stack.api, database.db, '+2348037771001');
  ownerId = await idOf('+2348037771001');
  // Staff who may search but not reveal or manage.
  searcher = await opsSignIn(stack.api, database.db, '+2348037771002');
  await q(`UPDATE staff SET role_id = $2 WHERE user_id = $1`, [
    await idOf('+2348037771002'),
    await roleWith(['search.view']),
  ]);
  // Staff with neither.
  plain = await opsSignIn(stack.api, database.db, '+2348037771003');
  await q(`UPDATE staff SET role_id = $2 WHERE user_id = $1`, [
    await idOf('+2348037771003'),
    await roleWith(['analytics.view']),
  ]);
});
after(async () => {
  await stack?.stop();
  await database?.close();
  revalidateServer?.close();
});
const revalidatedSoon = async (slug) => {
  for (let i = 0; i < 50 && !revalidated.includes(slug); i += 1)
    await new Promise((resolve) => setTimeout(resolve, 50));
  return revalidated.includes(slug);
};

const call = (method, path, cookie, body) =>
  fetch(`${stack.api}${path}`, {
    method,
    headers: method === 'GET' ? { cookie } : browserHeaders(cookie),
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const json = async (response) => ({
  status: response.status,
  body: await response.json(),
});

test('the list masks email and phone; a reveal needs private.view and a reason, and is audited', async () => {
  const { businessId } = await seedBusiness(database, {
    status: 'pending',
    slug: `masked-${randomUUID().slice(0, 6)}`,
  });
  await q(
    `UPDATE businesses SET contact_phone = '+2348039998877' WHERE id = $1`,
    [businessId],
  );
  const list = await json(
    await call('GET', '/v1/ops/businesses?status=pending', searcher.cookie),
  );
  assert.equal(list.status, 200);
  const row = list.body.data.find((entry) => entry.id === businessId);
  assert.equal(row.contactEmailMasked, 'f•••@example.com');
  assert.equal(row.contactPhoneLast4, '8877');
  assert.doesNotMatch(JSON.stringify(list.body), /funke@|2348039998877/);
  const detail = await json(
    await call('GET', `/v1/ops/businesses/${businessId}`, searcher.cookie),
  );
  assert.equal(detail.status, 200);
  assert.equal(detail.body.data.locationList.length, 1);
  assert.doesNotMatch(JSON.stringify(detail.body), /funke@|2348039998877/);

  // search.view alone can't reveal.
  const refused = await call(
    'POST',
    `/v1/ops/businesses/${businessId}/reveal`,
    searcher.cookie,
    { reason: REASON },
  );
  assert.equal(refused.status, 403);
  const noReason = await call(
    'POST',
    `/v1/ops/businesses/${businessId}/reveal`,
    owner.cookie,
    {},
  );
  assert.equal(noReason.status, 400);
  const revealed = await json(
    await call(
      'POST',
      `/v1/ops/businesses/${businessId}/reveal`,
      owner.cookie,
      { reason: REASON },
    ),
  );
  assert.equal(revealed.status, 200);
  assert.equal(revealed.body.data.contactEmail, 'funke@example.com');
  assert.equal(revealed.body.data.contactPhone, '+2348039998877');
  const audit = await q(
    `SELECT staff_user_id, reason FROM audit_events WHERE action = 'business.reveal' AND subject_id = $1`,
    [businessId],
  );
  assert.deepEqual(audit, [{ staff_user_id: ownerId, reason: REASON }]);
});

test('without search.view the list is 403; non-staff get 404', async () => {
  assert.equal(
    (await call('GET', '/v1/ops/businesses', plain.cookie)).status,
    403,
  );
  const person = await signIn(stack.api, TOBI.phone);
  assert.equal(
    (await call('GET', '/v1/ops/businesses', person.cookie)).status,
    404,
  );
  assert.equal(
    (
      await call(
        'GET',
        '/v1/ops/businesses/00000000-0000-4000-8000-000000000000',
        owner.cookie,
      )
    ).status,
    404,
  );
  assert.equal(
    (await call('GET', '/v1/ops/businesses?status=nope', owner.cookie)).status,
    400,
  );
});

test('suspend needs businesses.manage and a reason; it ends open shifts and stops attribution', async () => {
  const { businessId, slug, locations } = await seedBusiness(database);
  const { memberId } = await seedMember(database, {
    locationId: locations[0].id,
    profileId: TOBI.id,
    onShift: true,
  });
  const path = `/v1/ops/businesses/${businessId}/suspend`;
  assert.equal(
    (await call('POST', path, searcher.cookie, { reason: REASON })).status,
    403,
  );
  assert.equal((await call('POST', path, owner.cookie, {})).status, 400);
  const suspended = await json(
    await call('POST', path, owner.cookie, { reason: REASON }),
  );
  assert.equal(suspended.status, 200, JSON.stringify(suspended.body));
  assert.equal(suspended.body.data.status, 'suspended');
  assert.equal(suspended.body.data.suspendedReason, REASON);
  assert.ok(await revalidatedSoon(slug), 'the /b/ pages are refreshed');
  assert.deepEqual(
    await q(`SELECT ended_by FROM business_shifts WHERE member_id = $1`, [
      memberId,
    ]),
    [{ ended_by: 'expired' }],
  );
  const { tipId } = await payAtBusiness(stack.api, {
    handle: 'tobi',
    memberId,
  });
  const [tip] = await q(
    `SELECT profile_id, business_member_id FROM tips WHERE id = $1`,
    [tipId],
  );
  assert.equal(tip.profile_id, TOBI.id, 'the tip still credits the person');
  assert.equal(tip.business_member_id, null, 'and is not attributed');
});

test('restore brings the business back, and attribution with it', async () => {
  const { businessId, locations } = await seedBusiness(database, {
    status: 'suspended',
  });
  const { memberId } = await seedMember(database, {
    locationId: locations[0].id,
    profileId: TOBI.id,
  });
  const restored = await json(
    await call(
      'POST',
      `/v1/ops/businesses/${businessId}/restore`,
      owner.cookie,
      {
        reason: REASON,
      },
    ),
  );
  assert.equal(restored.status, 200);
  assert.equal(restored.body.data.status, 'verified');
  assert.equal(restored.body.data.suspendedReason, undefined);
  const { tipId } = await payAtBusiness(stack.api, {
    handle: 'tobi',
    memberId,
  });
  const [tip] = await q(`SELECT business_member_id FROM tips WHERE id = $1`, [
    tipId,
  ]);
  assert.equal(tip.business_member_id, memberId);
});

test('verify through the API: alone it runs and says so; a verified business is refused', async () => {
  const { businessId, slug } = await seedBusiness(database, {
    status: 'pending',
  });
  const path = `/v1/ops/businesses/${businessId}/verify`;
  assert.equal(
    (await call('POST', path, searcher.cookie, { reason: REASON })).status,
    403,
  );
  // Only the owner holds businesses.manage, so nobody else can approve.
  const ran = await json(
    await call('POST', path, owner.cookie, { reason: REASON }),
  );
  assert.equal(ran.status, 200, JSON.stringify(ran.body));
  assert.equal(ran.body.data.status, 'verified');
  assert.equal(ran.body.data.actedAlone, true);
  assert.ok(await revalidatedSoon(slug));
  const again = await json(
    await call('POST', path, owner.cookie, { reason: REASON }),
  );
  assert.equal(again.status, 400);
  assert.equal(again.body.error.code, 'VALIDATION_FAILED');
});

test('a business’s daily withdrawal limit: staff see it, raise it with a reason, and put it back', async () => {
  const { businessId } = await seedBusiness(database);
  const path = `/v1/ops/businesses/${businessId}/daily-limit`;
  const limit = async () =>
    (
      await json(
        await call('GET', `/v1/ops/businesses/${businessId}`, searcher.cookie),
      )
    ).body.data.withdrawalLimit;
  const usual = {
    dailyMinor: '200000000',
    usualMinor: '200000000',
    mostMinor: '5000000000',
    own: false,
  };
  assert.deepEqual(await limit(), usual);
  const set = (dailyLimitMinor, cookie = owner.cookie, reason = REASON) =>
    call('POST', path, cookie, { reason, dailyLimitMinor }).then(json);
  assert.equal((await set('500000000', searcher.cookie)).status, 403);
  assert.equal((await set('500000000', owner.cookie, '')).status, 400);
  // Not a plain amount, lower than everyone's, or past the most: nothing changes.
  for (const wrong of ['5,000', '-1', 500000000, '100000000', '5000000100'])
    assert.equal((await set(wrong)).status, 400, String(wrong));
  // Already the usual one.
  assert.equal((await set(null)).status, 400);
  assert.deepEqual(await limit(), usual);

  // Only the owner holds businesses.manage here, so it runs alone and says so.
  const raised = await set('500000000');
  assert.equal(raised.status, 200, JSON.stringify(raised.body));
  assert.equal(raised.body.data.actedAlone, true);
  assert.deepEqual(raised.body.data.withdrawalLimit, {
    ...usual,
    dailyMinor: '500000000',
    own: true,
  });
  const back = await set(null);
  assert.equal(back.status, 200, JSON.stringify(back.body));
  assert.deepEqual(await limit(), usual);
  const audit = await q(
    `SELECT reason FROM audit_events WHERE action = 'business.daily_limit_changed' AND subject_id = $1 ORDER BY created_at`,
    [businessId],
  );
  assert.equal(audit.length, 2);
  assert.match(audit[0].reason, /Checked the business on a call today/);
});

test('staff with search.view see a business’s logo whatever its status, never cached; without one it is 404', async () => {
  const [ADA] = ops.DEMO_PROFILES;
  const { businessId } = await seedBusiness(database, { status: 'pending' });
  const path = `/v1/ops/businesses/${businessId}/logo`;
  assert.equal((await call('GET', path, searcher.cookie)).status, 404);
  const before = await json(
    await call('GET', `/v1/ops/businesses/${businessId}`, searcher.cookie),
  );
  assert.equal(before.body.data.hasLogo, false);

  const bytes = Buffer.from('RIFF0000WEBPVP8 logo');
  await ops.setBusinessLogo(database.db, ADA.userId, businessId, bytes);
  const after = await json(
    await call('GET', `/v1/ops/businesses/${businessId}`, searcher.cookie),
  );
  assert.equal(after.body.data.hasLogo, true);
  const served = await call('GET', path, searcher.cookie);
  assert.equal(served.status, 200);
  assert.equal(served.headers.get('content-type'), 'image/webp');
  assert.equal(served.headers.get('cache-control'), 'private, no-store');
  assert.deepEqual(Buffer.from(await served.arrayBuffer()), bytes);
  assert.equal((await call('GET', path, plain.cookie)).status, 403);
});

/** A business whose owner paid a month of Business Pro now. */
async function paidBusiness() {
  const [ADA] = ops.DEMO_PROFILES;
  const { businessId } = await seedBusiness(database, { owner: ADA.userId });
  const now = new Date();
  const { amountMinor } = await ops.currentProPrice(
    database.db,
    now,
    'business',
  );
  const { purchase } = await ops.requestProPurchase(database.db, {
    subject: { businessId },
    boughtBy: ADA.userId,
    method: 'card',
    expectedAmountMinor: amountMinor,
    idempotencyKey: randomUUID(),
    now,
  });
  await ops.confirmProCheckout(database.db, {
    purchaseId: purchase.id,
    verified: {
      status: 'succeeded',
      amountMinor,
      currency: 'NGN',
      feeMinor: 10_500n,
      method: 'NGN_CARD',
      chargeReference: `ch_${purchase.id.slice(0, 8)}`,
    },
    now,
    sealing: ops.mailSealing(Buffer.from(MAIL_SEAL_KEY, 'base64')),
  });
  return { businessId, purchaseId: purchase.id, amountMinor };
}

test('the detail shows the plan, what it uses and how long Business Pro is paid for', async () => {
  const free = await seedBusiness(database);
  const detail = async (id) =>
    (await json(await call('GET', `/v1/ops/businesses/${id}`, searcher.cookie)))
      .body.data;
  const before = await detail(free.businessId);
  assert.equal(before.plan, 'free');
  assert.equal(before.paidUntil, null);
  assert.deepEqual(before.usage, {
    plan: 'free',
    staff: { used: 0, limit: 3 },
    locations: { used: 1, limit: 1 },
  });

  const { businessId, purchaseId } = await paidBusiness();
  const [{ ends_at: endsAt }] = await q(
    `SELECT ends_at FROM pro_periods WHERE purchase_id = $1`,
    [purchaseId],
  );
  const paid = await detail(businessId);
  assert.equal(paid.plan, 'pro');
  assert.equal(paid.paidUntil, endsAt.toISOString());
  assert.equal(paid.usage.plan, 'pro');
  assert.equal(paid.usage.staff.limit, 25);
});

test('payments.repair lists a business’s Pro payments with its name; a refund waits for the pro_refunds switch', async () => {
  const { businessId, purchaseId, amountMinor } = await paidBusiness();
  const path = `/v1/ops/pro/businesses/${businessId}/payments`;
  assert.equal((await call('GET', path, searcher.cookie)).status, 403);
  await setSwitch(database.pool, 'pro_refunds', false);
  const listed = await json(await call('GET', path, owner.cookie));
  assert.equal(listed.status, 200, JSON.stringify(listed.body));
  const [{ name }] = await q(`SELECT name FROM businesses WHERE id = $1`, [
    businessId,
  ]);
  const { data } = listed.body;
  assert.equal(data.businessName, name);
  assert.equal(data.refundsOn, false);
  assert.equal(data.payments.length, 1);
  assert.equal(data.payments[0].purchaseId, purchaseId);
  assert.equal(data.payments[0].amountMinor, String(amountMinor));
  assert.equal(data.payments[0].refundable, true);
  assert.ok(data.payments[0].period.endsAt);
  for (const id of [randomUUID(), 'not-an-id'])
    assert.equal(
      (await call('GET', `/v1/ops/pro/businesses/${id}/payments`, owner.cookie))
        .status,
      404,
    );
  const refund = () =>
    call('POST', `/v1/ops/pro/purchases/${purchaseId}/refund`, owner.cookie, {
      reason: REASON,
    });
  const off = await json(await refund());
  assert.equal(off.status, 404);
  assert.equal(off.body.error.code, 'PRO_REFUNDS_OFF');
  await setSwitch(database.pool, 'pro_refunds', true);
  const asked = await json(await refund());
  await setSwitch(database.pool, 'pro_refunds', false);
  assert.ok([200, 202].includes(asked.status), JSON.stringify(asked.body));
});
