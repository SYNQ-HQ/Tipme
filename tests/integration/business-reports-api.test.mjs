import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, test } from 'node:test';
import { startTelemetry } from '../../packages/observability/dist/index.js';
import { InMemorySpanExporter } from '../../packages/observability/dist/testing.js';
import { openTestDatabase } from '../../packages/database/dist/test-support.js';
import {
  DEMO_PROFILES,
  seedDemoProfiles,
} from '../../packages/database/dist/index.js';
import {
  seedBusiness,
  seedManager,
  seedMember,
} from '../../packages/database/test/integration/business-fixtures.mjs';
import {
  WEB,
  browserHeaders,
  setSwitch,
  signIn,
  startStack,
} from './helpers.mjs';

// Business Pro's reports through the API (ADR-0027). The database tests prove what a report may say;
// this proves the routes: who may open one, the switch, the two files, and the email choice.
startTelemetry({
  serviceName: 'tipme-integration',
  sampleRatio: 1,
  spanExporter: new InMemorySpanExporter(),
});

const [ADA, TOBI] = DEMO_PROFILES;
const SWITCHES = ['business', 'business_pro', 'business_pro_extras'];
let database;
let stack;
let ada;
let tobi;
let business;
let month;
const q = (text, values = []) =>
  database.pool.query(text, values).then((result) => result.rows);

before(async () => {
  database = await openTestDatabase();
  await database.reset();
  await seedDemoProfiles(database.db);
  stack = await startStack({
    databaseUrl: database.url,
    apiEnv: {
      WEB_ORIGIN: WEB,
      RATE_LIMIT_AUTH_PER_HOUR: '1000',
      RATE_LIMIT_QUOTES_PER_MIN: '1000',
      RATE_LIMIT_INTENTS_PER_MIN: '1000',
    },
  });
  ada = await signIn(stack.api, ADA.phone);
  tobi = await signIn(stack.api, TOBI.phone);
  for (const key of SWITCHES) await setSwitch(database.pool, key, true);
  business = await seedBusiness(database, {
    locations: [
      { slug: 'vi', name: 'Victoria Island' },
      { slug: 'ikoyi', name: 'Ikoyi' },
    ],
  });
  const { memberId } = await seedMember(database, {
    locationId: business.locations[0].id,
    profileId: TOBI.id,
  });
  for (let i = 0; i < 3; i += 1) await pay(memberId);
  // Into the middle of last month, which is over.
  const [row] = await q(
    `UPDATE tips SET completed_at =
       (date_trunc('month', now() AT TIME ZONE 'Africa/Lagos' - interval '4 hours') - interval '15 days')
         AT TIME ZONE 'Africa/Lagos'
      WHERE business_member_id = $1
      RETURNING to_char(completed_at AT TIME ZONE 'Africa/Lagos', 'YYYY-MM') AS month`,
    [memberId],
  );
  month = row.month;
});
beforeEach(async () => {
  for (const key of SWITCHES) await setSwitch(database.pool, key, true);
  await q(`UPDATE businesses SET plan = 'pro' WHERE id = $1`, [
    business.businessId,
  ]);
});
after(async () => {
  await stack.stop();
  await database.close();
});

/** A paid pretend tip, with a supporter's name and message. */
async function pay(businessMemberId) {
  const post = async (path, body, headers = {}) =>
    (
      await fetch(`${stack.api}${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...headers },
        body: JSON.stringify(body),
      })
    ).json();
  const quote = await post('/v1/tip-quotes', {
    handle: 'tobi',
    amountMinor: '234500',
    currency: 'NGN',
  });
  const intent = await post(
    '/v1/tip-intents',
    {
      quoteId: quote.data.quoteId,
      businessMemberId,
      payerDisplayLabel: 'Chioma Secretname',
      message: 'secret private words',
    },
    { 'idempotency-key': randomUUID() },
  );
  const reference = intent.data.checkoutUrl.split('/mock-checkout/')[1];
  await post(`/v1/mock-provider/checkout/${reference}`, { outcome: 'succeed' });
}

const open = (cookie, file = 'report', query = '', id = business.businessId) =>
  fetch(`${stack.api}/v1/me/businesses/${id}/${file}${query}`, {
    headers: cookie ? { cookie } : {},
  });
const FILES = ['report', 'report.pdf', 'report.xlsx'];
const code = async (response) => (await response.json()).error.code;
const detail = async () => (await (await open(ada.cookie, '')).json()).data;

test('the owner opens last month: counts, no amount for one person, never cached', async () => {
  const response = await open(ada.cookie);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  const { data } = await response.json();
  assert.equal(data.emailMe, true);
  assert.equal(data.report.from, month);
  assert.deepEqual(data.report.tips, { n: 3 });
  // Every tip is one person's, so what was kept would be theirs.
  assert.deepEqual(data.report.amount, { hidden: true });
  const text = JSON.stringify(data);
  assert.doesNotMatch(text, /Secretname|secret private words|234500/);
});

test('the PDF and the spreadsheet come as files named for the business and the month', async () => {
  const pdf = await open(ada.cookie, 'report.pdf', `?month=${month}`);
  assert.equal(pdf.status, 200);
  assert.equal(pdf.headers.get('content-type'), 'application/pdf');
  assert.equal(pdf.headers.get('cache-control'), 'private, no-store');
  assert.match(
    pdf.headers.get('content-disposition'),
    new RegExp(`^attachment; filename="tipme-[a-z0-9-]+-${month}\\.pdf"$`),
  );
  const bytes = Buffer.from(await pdf.arrayBuffer());
  assert.equal(bytes.subarray(0, 5).toString(), '%PDF-');
  const sheet = await open(ada.cookie, 'report.xlsx', '?period=quarter');
  assert.equal(sheet.status, 200);
  assert.match(sheet.headers.get('content-type'), /spreadsheetml\.sheet/);
  assert.match(
    sheet.headers.get('content-disposition'),
    new RegExp(`-\\d{4}-\\d{2}-to-${month}\\.xlsx"$`),
  );
  assert.equal(
    Buffer.from(await sheet.arrayBuffer())
      .subarray(0, 2)
      .toString(),
    'PK',
  );
});

test('nobody else: signed out 401, someone who isn’t a manager 404, a business on Free 403', async () => {
  for (const file of FILES) {
    assert.equal((await open(null, file)).status, 401, file);
    const stranger = await open(tobi.cookie, file);
    assert.equal(stranger.status, 404, file);
    assert.equal(await code(stranger), 'BUSINESS_NOT_FOUND');
  }
  await q(`UPDATE businesses SET plan = 'free' WHERE id = $1`, [
    business.businessId,
  ]);
  for (const file of FILES) {
    const free = await open(ada.cookie, file);
    assert.equal(free.status, 403, file);
    assert.equal(await code(free), 'BUSINESS_PRO_REQUIRED');
  }
});

test('a month or a period that isn’t one is refused; an id of no shape is not found', async () => {
  for (const query of ['?month=2026-13', '?month=last', '?period=week'])
    for (const file of FILES) {
      const response = await open(ada.cookie, file, query);
      assert.equal(response.status, 400, `${file}${query}`);
      assert.equal(await code(response), 'VALIDATION_FAILED');
    }
  assert.equal((await open(ada.cookie, 'report', '', 'nope')).status, 404);
});

test('with any of its switches off every route is an unknown path, and the business says nothing of it', async () => {
  assert.equal((await detail()).extras, true);
  for (const key of SWITCHES) {
    await setSwitch(database.pool, key, false);
    for (const file of FILES) {
      const response = await open(ada.cookie, file);
      assert.equal(response.status, 404, `${file} without ${key}`);
      assert.equal(await code(response), 'NOT_FOUND');
    }
    assert.equal((await email(ada.cookie, { on: false })).status, 404);
    await setSwitch(database.pool, key, true);
  }
  await setSwitch(database.pool, 'business_pro_extras', false);
  assert.equal('extras' in (await detail()), false);
});

const email = (cookie, body, headers) =>
  fetch(`${stack.api}/v1/me/businesses/${business.businessId}/report/email`, {
    method: 'PATCH',
    headers: headers ?? browserHeaders(cookie),
    body: JSON.stringify(body),
  });

test('“Email me when it’s ready” is the owner’s own, and needs the browser’s check', async () => {
  const bare = await email(
    ada.cookie,
    { on: false },
    { origin: WEB, 'content-type': 'application/json', cookie: ada.cookie },
  );
  assert.equal(bare.status, 403);
  assert.equal((await email(ada.cookie, { on: 'no' })).status, 400);
  const off = await email(ada.cookie, { on: false });
  assert.equal(off.status, 200);
  assert.deepEqual(await off.json(), { data: { emailMe: false } });
  const read = await (await open(ada.cookie)).json();
  assert.equal(read.data.emailMe, false);
  assert.equal((await email(ada.cookie, { on: true })).status, 200);
});

test('a manager of one place gets that place alone, and no email choice', async () => {
  await seedManager(database, {
    businessId: business.businessId,
    userId: TOBI.userId,
    locationId: business.locations[1].id,
  });
  const { data } = await (await open(tobi.cookie)).json();
  assert.equal(data.emailMe, null);
  assert.equal(JSON.stringify(data).includes('Victoria Island'), false);
  assert.notEqual((await email(tobi.cookie, { on: false })).status, 200);
});
