import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { startTelemetry } from '../../packages/observability/dist/index.js';
import { InMemorySpanExporter } from '../../packages/observability/dist/testing.js';
import { openTestDatabase } from '../../packages/database/dist/test-support.js';
import * as ops from '../../packages/database/dist/index.js';
import {
  createMockProvider,
  signWebhook,
  SIGNATURE_HEADER,
} from '../../packages/payments/dist/index.js';
import { giftTokenOf } from '../../apps/api/dist/giving/gift-token.js';
import {
  seedOrganisation,
  seedOrganisationAccount,
  seedOrganisationBank,
  seedUser,
} from '../../packages/database/test/integration/giving-fixtures.mjs';
import {
  REDIS_URL,
  setSwitch,
  Redis,
  STATUS_TOKEN_SECRET,
  WEB,
  WEBHOOK_SECRET,
  startStack,
} from './helpers.mjs';

// TipMe Giving, Task 18 (spec §4.2, §6.1, §8, §9a): `POST /v1/gifts` on the pretend provider, with
// the `giving` switch on. A guest's gift: no session, no CSRF, never cached. The server checks the
// address, the amount and the fields again; only a read-back makes a gift successful; one church
// Wi-Fi address can start a whole congregation's gifts, one device only so many.
startTelemetry({
  serviceName: 'tipme-integration',
  sampleRatio: 1,
  spanExporter: new InMemorySpanExporter(),
});

let database;
let stack;
let redis;
let mock;
let org;
const q = (text, values = []) =>
  database.pool.query(text, values).then((result) => result.rows);

before(async () => {
  database = await openTestDatabase();
  await database.reset();
  await ops.seedDemoProfiles(database.db);
  // The worker's own reconciliation stays out of the way: these tests drive every read-back.
  stack = await startStack({
    databaseUrl: database.url,
    apiEnv: { WEB_ORIGIN: WEB, GIVING: 'on' },
    workerEnv: {
      RECONCILE_INTERVAL_MS: '600000',
      RECONCILE_MIN_AGE_MS: '600000',
    },
  });
  redis = new Redis(REDIS_URL);
  mock = createMockProvider({
    redis,
    secret: WEBHOOK_SECRET,
    prefix: stack.prefix,
  });
  const ownerId = await seedUser(database.pool);
  await q(
    `UPDATE users SET email = 'owner.example@example.com', email_verified_at = now() WHERE id = $1`,
    [ownerId],
  );
  org = await seedOrganisation(database.pool, { ownerId, slug: 'grace' });
});
after(async () => {
  await stack.stop();
  await redis.quit();
  await database.close();
});

const body = (extra = {}) => ({
  organisation: 'grace',
  category: 'offering',
  amountMinor: '500000',
  shareContact: false,
  source: 'qr',
  idempotencyKey: randomUUID(),
  ...extra,
  // The summary's total: the amount, as the giver pays no fee (P2-5).
  totalMinor: extra.totalMinor ?? extra.amountMinor ?? '500000',
});
const give = async (payload, headers = {}) => {
  const response = await fetch(`${stack.api}/v1/gifts`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin: WEB,
      'x-tipme-device': `device-${randomUUID()}`,
      ...headers,
    },
    body: JSON.stringify(payload),
  });
  const text = await response.text();
  return {
    status: response.status,
    cache: response.headers.get('cache-control'),
    text,
    body: text ? JSON.parse(text) : null,
  };
};
const giftsTo = (organisationId) =>
  q(`SELECT * FROM giving_gifts WHERE organisation_id = $1`, [organisationId]);
const referenceOf = (url) => decodeURIComponent(url.split('/').pop());
const hook = async (event, { signed = true } = {}) => {
  const raw = JSON.stringify(event);
  const response = await fetch(`${stack.api}/v1/webhooks/mock`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(signed
        ? { [SIGNATURE_HEADER]: signWebhook(raw, WEBHOOK_SECRET, new Date()) }
        : {}),
    },
    body: raw,
  });
  return response.status;
};
const paidEvent = (reference, id = `evt_${randomUUID()}`) => ({
  id,
  type: 'payment.succeeded',
  data: {
    reference,
    amountMinor: '500000',
    currency: 'NGN',
    feeMinor: '7500',
  },
});
const statusOf = async (giftId) =>
  (
    await q(`SELECT status, failure, method FROM giving_gifts WHERE id = $1`, [
      giftId,
    ])
  )[0];

test('a guest starts a gift: no session, no-store, the pretend checkout and its token', async () => {
  const answer = await give(
    body({ email: 'Giver.Example@Example.com', shareContact: true }),
  );
  assert.equal(answer.status, 201, answer.text);
  assert.equal(answer.cache, 'no-store');
  const { giftId, receiptToken, checkoutUrl } = answer.body.data;
  assert.equal(receiptToken, giftTokenOf(STATUS_TOKEN_SECRET, giftId));
  assert.match(
    checkoutUrl,
    new RegExp(`^${WEB}/mock-checkout/mock_gift_[0-9a-f-]{36}$`),
  );
  const [row] = await q(`SELECT * FROM giving_gifts WHERE id = $1`, [giftId]);
  assert.equal(row.status, 'pending');
  assert.equal(row.source, 'qr');
  assert.equal(row.provider, 'mock');
  // Copied from its organisation, which is on the default direct route here.
  assert.equal(row.route, 'direct');
  assert.equal(row.provider_reference, referenceOf(checkoutUrl));
  assert.ok(!JSON.stringify(row).toLowerCase().includes('giver.example'));
  // The pretend checkout offers what the server chose: bank transfer only while TipMe takes nothing (G12).
  assert.deepEqual(await mock.giftCheckoutMethods(row.provider_reference), [
    'bank_transfer',
  ]);
  const summary = await fetch(
    `${stack.api}/v1/mock-provider/checkout/${row.provider_reference}`,
  ).then((r) => r.json());
  assert.deepEqual(summary.data, {
    amountMinor: '500000',
    currency: 'NGN',
    recipientDisplayName: 'Grace Assembly',
    methods: ['bank_transfer'],
  });
  // The receipt is readable with the token, and pending.
  const receipt = await fetch(`${stack.api}/v1/gifts/${giftId}/receipt`, {
    headers: { authorization: `Bearer ${receiptToken}` },
  }).then((r) => r.json());
  assert.equal(receipt.data.status, 'pending');
});

test('the web app may start a gift from the browser: its origin, the device header, no credentials', async () => {
  const preflight = await fetch(`${stack.api}/v1/gifts`, {
    method: 'OPTIONS',
    headers: {
      origin: WEB,
      'access-control-request-method': 'POST',
      'access-control-request-headers': 'content-type,x-tipme-device',
    },
  });
  assert.equal(preflight.headers.get('access-control-allow-origin'), WEB);
  assert.match(
    preflight.headers.get('access-control-allow-headers') ?? '',
    /x-tipme-device/,
  );
  assert.equal(preflight.headers.get('access-control-allow-credentials'), null);
});

test('an unverified organisation never starts a checkout (Review Focus 5)', async () => {
  const pending = await seedOrganisation(database.pool, {
    status: 'pending',
    slug: 'grace-pending',
  });
  const suspended = await seedOrganisation(database.pool, {
    slug: 'grace-suspended',
  });
  await q(
    `UPDATE giving_organisations SET status = 'suspended', suspended_at = now(), suspended_reason = 'Test suspension' WHERE id = $1`,
    [suspended.organisationId],
  );
  for (const [slug, target] of [
    ['grace-pending', pending],
    ['grace-suspended', suspended],
  ]) {
    const answer = await give(body({ organisation: slug }));
    assert.equal(answer.status, 409, answer.text);
    assert.equal(answer.body.error.code, 'GIVING_NOT_TAKING_GIFTS');
    assert.equal((await giftsTo(target.organisationId)).length, 0);
  }
  // Nothing reached the pretend provider for either.
  const claims = await redis.keys(
    `mockprovider:${stack.prefix}:attempt:gift:*`,
  );
  const ours = await q(`SELECT id FROM giving_gifts`);
  assert.equal(claims.length, ours.length);
});

test('categories, branches, amounts and fields are the server’s to check', async () => {
  const branchy = await seedOrganisation(database.pool, {
    slug: 'grace-free-branches',
    plan: 'free',
    branchesOn: true,
    branches: [{ slug: 'ikeja', name: 'Ikeja' }],
  });
  await q(`UPDATE giving_categories SET hidden = true WHERE id = $1`, [
    org.categories.tithe,
  ]);
  await q(`UPDATE giving_categories SET archived_at = now() WHERE id = $1`, [
    org.categories.welfare,
  ]);
  const before = (await giftsTo(org.organisationId)).length;
  const expect = async (payload, status, code, fields) => {
    const answer = await give(body(payload));
    assert.equal(
      answer.status,
      status,
      `${JSON.stringify(payload)} ${answer.text}`,
    );
    assert.equal(answer.body.error.code, code, JSON.stringify(payload));
    if (fields) assert.deepEqual(answer.body.error.fields, fields);
  };
  await expect({ category: 'tithe' }, 404, 'GIVING_CATEGORY_NOT_FOUND');
  await expect({ category: 'welfare' }, 404, 'GIVING_CATEGORY_NOT_FOUND');
  await expect({ amountMinor: '199999' }, 400, 'GIVING_AMOUNT_TOO_SMALL');
  await expect({ name: 'Example Giver' }, 400, 'VALIDATION_FAILED', ['name']);
  await expect(
    { category: 'other', purposeNote: 'Choir robes' },
    400,
    'VALIDATION_FAILED',
    ['purposeNote'],
  );
  await expect({ shareContact: true }, 400, 'VALIDATION_FAILED', ['email']);
  await expect({ note: 'x'.repeat(141) }, 400, 'VALIDATION_FAILED', ['note']);
  await expect(
    { amountMinor: '5000.50', totalMinor: '500000' },
    400,
    'VALIDATION_FAILED',
    ['amountMinor'],
  );
  await expect({ surprise: true }, 400, 'VALIDATION_FAILED');
  await expect(
    { organisation: 'no-such-organisation' },
    404,
    'GIVING_ORGANISATION_NOT_FOUND',
  );
  // The staff maximum (Task 16's setting), enforced here before any provider call.
  await q(
    `INSERT INTO giving_settings (id, grace_days, max_gift_minor, required_documents, effective_from, reason)
     VALUES (gen_random_uuid(), 14, 2000000, '{registration_certificate,proof_of_authority}', now() - interval '1 minute', 'Test maximum')`,
  );
  await expect({ amountMinor: '2000001' }, 400, 'GIVING_AMOUNT_TOO_LARGE');
  assert.equal((await giftsTo(org.organisationId)).length, before);
  assert.equal((await give(body({ amountMinor: '2000000' }))).status, 201);
  // Settings are history: a newer row with no maximum takes over.
  await q(
    `INSERT INTO giving_settings (id, grace_days, max_gift_minor, required_documents, effective_from, reason)
     VALUES (gen_random_uuid(), 14, NULL, '{registration_certificate,proof_of_authority}', now(), 'Test: no maximum')`,
  );
  // A branch while branches are not in force: unbranched, as the page.
  const answer = await give(
    body({ organisation: 'grace-free-branches', branch: 'ikeja' }),
  );
  assert.equal(answer.status, 201, answer.text);
  const [row] = await giftsTo(branchy.organisationId);
  assert.equal(row.branch_id, null);
});

// Task 19 (as WITHDRAWAL_FEE_CHANGED, Ruling R6): the start carries the total the summary showed, and
// a total the server doesn't charge now is refused before anything is stored.
test('a gift start needs the total the giver saw, and refuses one it would not charge: 409, nothing stored', async () => {
  const before = (await giftsTo(org.organisationId)).length;
  const { totalMinor, ...noTotal } = body();
  assert.equal(totalMinor, '500000');
  const missing = await give(noTotal);
  assert.equal(missing.status, 400, missing.text);
  assert.equal(missing.body.error.code, 'VALIDATION_FAILED');
  assert.deepEqual(missing.body.error.fields, ['totalMinor']);
  const changed = await give(body({ totalMinor: '507500' }));
  assert.equal(changed.status, 409, changed.text);
  assert.equal(changed.body.error.code, 'GIVING_TOTAL_CHANGED');
  assert.equal(
    changed.body.error.message,
    'The total for this gift changed. No money was taken. Check the new total, then give again.',
  );
  // The total the server charges now, so the summary shows it without another request.
  assert.equal(changed.body.error.giverTotalMinor, '500000');
  assert.equal((await giftsTo(org.organisationId)).length, before);
});

test('the same idempotency key twice in parallel is one gift with one checkout', async () => {
  const payload = body();
  const [a, b] = await Promise.all([give(payload), give(payload)]);
  assert.equal(a.status, 201, a.text);
  assert.equal(b.status, 201, b.text);
  assert.equal(a.body.data.giftId, b.body.data.giftId);
  assert.equal(a.body.data.checkoutUrl, b.body.data.checkoutUrl);
  const rows = await q(
    `SELECT id FROM giving_gifts WHERE idempotency_key = $1`,
    [payload.idempotencyKey],
  );
  assert.equal(rows.length, 1);
});

test('a webhook for a gift only triggers a read-back (Review Focus 3)', async () => {
  const started = await give(body());
  const { giftId, checkoutUrl } = started.body.data;
  const reference = referenceOf(checkoutUrl);
  // Unsigned: refused before anything is read or stored.
  assert.equal(await hook(paidEvent(reference), { signed: false }), 401);
  assert.equal(
    (await q(`SELECT 1 FROM giving_gift_events WHERE gift_id = $1`, [giftId]))
      .length,
    0,
  );
  // Signed, but the pretend provider still says pending: the body proves nothing.
  const event = paidEvent(reference);
  assert.equal(await hook(event), 200);
  assert.equal((await statusOf(giftId)).status, 'pending');
  // Paid at the provider: the next delivery's read-back decides. The same event id is stored once.
  await mock.chooseScenario(reference, 'succeed');
  await mock.markMethod(reference, 'NGN_BANK_TRANSFER');
  await mock.settle(reference);
  assert.equal(await hook(event), 200);
  assert.deepEqual(await statusOf(giftId), {
    status: 'successful',
    failure: null,
    method: 'bank_transfer',
  });
  const events = await q(
    `SELECT event_type FROM giving_gift_events WHERE gift_id = $1`,
    [giftId],
  );
  assert.deepEqual(events, [{ event_type: 'payment.succeeded' }]);
  // A forged amount in a body changes nothing either: only the read-back counts.
  assert.equal(
    await hook({
      ...paidEvent(reference),
      data: { reference, amountMinor: '1', currency: 'NGN', feeMinor: '0' },
    }),
    200,
  );
  assert.equal((await statusOf(giftId)).status, 'successful');
});

test('paying the pretend checkout: back to the receipt, successful by bank transfer, one receipt email', async () => {
  const started = await give(body({ email: 'giver.example@example.com' }));
  const { giftId, receiptToken, checkoutUrl } = started.body.data;
  const reference = referenceOf(checkoutUrl);
  const pay = (payload) =>
    fetch(`${stack.api}/v1/mock-provider/checkout/${reference}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: WEB },
      body: JSON.stringify(payload),
    });
  // Card isn't offered on this gift.
  const card = await pay({ outcome: 'succeed', method: 'card' });
  assert.equal(card.status, 400);
  const answer = await pay({ outcome: 'succeed', method: 'bank_transfer' });
  assert.equal(answer.status, 201);
  assert.deepEqual((await answer.json()).data, {
    returnUrl: `${WEB}/gift/${giftId}`,
  });
  assert.deepEqual(await statusOf(giftId), {
    status: 'successful',
    failure: null,
    method: 'bank_transfer',
  });
  const receipt = await fetch(`${stack.api}/v1/gifts/${giftId}/receipt`, {
    headers: { authorization: `Bearer ${receiptToken}` },
  }).then((r) => r.json());
  assert.equal(receipt.data.status, 'successful');
  assert.equal(receipt.data.paidVia, 'Paid via TipMe for Grace Assembly');
  // Paying again (back button) plays nothing new; one receipt email either way.
  await pay({ outcome: 'succeed', method: 'bank_transfer' });
  const mails = await q(
    `SELECT dedupe_key FROM mail_messages WHERE type = 'gift_receipt' AND dedupe_key = $1`,
    [`gift_receipt:${giftId}`],
  );
  assert.equal(mails.length, 1);
  const firsts = await q(
    `SELECT 1 FROM mail_messages WHERE type = 'giving_first_gift' AND dedupe_key = $1`,
    [`giving_first_gift:${org.organisationId}`],
  );
  assert.equal(firsts.length, 1);
});

// Live payments hold (spec 2026-12-14): off, no new gift starts (nothing stored, the partner never
// asked), in words that don't blame the organisation; a retry of a gift started before (its key)
// gets the same gift and checkout back, and it still finishes; on, gifts start again.
test('with live payments held, a new gift is 409 GIVING_NOT_OPEN; a retry by its key gets the started gift, which still finishes', async (t) => {
  t.after(() => setSwitch(database.pool, 'live_payments', true));
  const first = body();
  const started = await give(first);
  assert.equal(started.status, 201, started.text);
  const reference = referenceOf(started.body.data.checkoutUrl);
  const before = (await giftsTo(org.organisationId)).length;

  await setSwitch(database.pool, 'live_payments', false);
  const retried = await give(first);
  assert.equal(retried.status, 201, retried.text);
  assert.equal(retried.body.data.giftId, started.body.data.giftId);
  assert.equal(retried.body.data.checkoutUrl, started.body.data.checkoutUrl);
  const refused = await give(body());
  assert.equal(refused.status, 409, refused.text);
  assert.equal(refused.body.error.code, 'GIVING_NOT_OPEN');
  assert.doesNotMatch(refused.text, /bachs/i);
  assert.equal((await giftsTo(org.organisationId)).length, before);
  // The gift started before the hold: its webhook and read-back still settle it.
  await mock.chooseScenario(reference, 'succeed');
  await mock.markMethod(reference, 'NGN_BANK_TRANSFER');
  await mock.settle(reference);
  assert.equal(await hook(paidEvent(reference)), 200);
  assert.equal((await statusOf(started.body.data.giftId)).status, 'successful');

  await setSwitch(database.pool, 'live_payments', true);
  const again = await give(body());
  assert.equal(again.status, 201, again.text);
});

test('a declined pretend checkout fails the gift', async () => {
  const started = await give(body());
  const { giftId, checkoutUrl } = started.body.data;
  const reference = referenceOf(checkoutUrl);
  const answer = await fetch(
    `${stack.api}/v1/mock-provider/checkout/${reference}`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: WEB },
      body: JSON.stringify({ outcome: 'decline' }),
    },
  );
  assert.equal(answer.status, 201);
  assert.deepEqual(await statusOf(giftId), {
    status: 'failed',
    failure: 'declined',
    method: null,
  });
  // A decided gift's checkout is closed, like an expired hosted session.
  const again = await fetch(
    `${stack.api}/v1/mock-provider/checkout/${reference}`,
  );
  assert.equal(again.status, 404);
});

test('500 gift starts from one address with distinct device keys all succeed; the 31st from one device in a minute is 429', async () => {
  // A fixed one-minute window: start with time to spare in it.
  const intoMinute = Date.now() % 60_000;
  if (intoMinute > 20_000)
    await new Promise((resolve) =>
      setTimeout(resolve, 60_000 - intoMinute + 50),
    );
  const statuses = [];
  for (let batch = 0; batch < 10; batch += 1) {
    const answers = await Promise.all(
      Array.from({ length: 50 }, () => give(body())),
    );
    statuses.push(...answers.map((a) => a.status));
  }
  assert.equal(statuses.length, 500);
  assert.deepEqual(
    [...new Set(statuses)],
    [201],
    `refused: ${statuses.filter((s) => s !== 201).length}`,
  );
  const device = { 'x-tipme-device': `device-${randomUUID()}` };
  for (let i = 0; i < 30; i += 1)
    assert.equal((await give(body(), device)).status, 201, `start ${i + 1}`);
  const thirtyFirst = await give(body(), device);
  assert.equal(thirtyFirst.status, 429);
  assert.equal(thirtyFirst.body.error.code, 'RATE_LIMITED');
  // Another device on the same address still can.
  assert.equal((await give(body())).status, 201);
});

test("a You collect gift starts on TipMe's own pretend checkout", async (t) => {
  await setSwitch(database.pool, 'giving_collect', true);
  t.after(() => setSwitch(database.pool, 'giving_collect', false));
  const collect = await seedOrganisation(database.pool, {
    slug: 'grace-collect',
    route: 'collect',
  });
  // A You collect organisation takes gifts only with a checked bank.
  await seedOrganisationBank(database.pool, collect.organisationId);
  const answer = await give(
    body({
      organisation: 'grace-collect',
      amountMinor: '600000',
      totalMinor: '600000',
    }),
  );
  assert.equal(answer.status, 201, answer.text);
  const { giftId, checkoutUrl } = answer.body.data;
  assert.match(
    decodeURIComponent(checkoutUrl),
    new RegExp(`^${WEB}/mock-checkout/platform:mock_collect_[0-9a-f-]{36}$`),
  );
  const [row] = await q(`SELECT * FROM giving_gifts WHERE id = $1`, [giftId]);
  assert.equal(row.organisation_id, collect.organisationId);
  assert.equal(row.route, 'collect');
  assert.equal(row.provider, 'mock');
  assert.equal(row.provider_reference, referenceOf(checkoutUrl));
  const summary = await fetch(
    `${stack.api}/v1/mock-provider/checkout/${encodeURIComponent(row.provider_reference)}`,
  ).then((r) => r.json());
  assert.deepEqual(summary.data, {
    amountMinor: '600000',
    currency: 'NGN',
    recipientDisplayName: 'Grace Assembly',
    methods: ['bank_transfer', 'card'],
  });
});

test('a sandbox copy charges a direct gift on the organisation’s account, and a collect gift on TipMe’s', async (t) => {
  // The no-real-provider stand-in: Bachs sandbox settings with made-up keys. Any call to the
  // partner's hosts fails this test (none may be made).
  // The stub answers one kind of request only: a gift's checkout (the fixture is copied from
  // packages/payments/test/bachs-collect.test.mjs). Every other partner URL fails, and nothing
  // falls through to the real fetch.
  const partnerCalls = [];
  const partnerRequests = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = (input, init) => {
    const url = String(input instanceof Request ? input.url : input);
    if (/bachs\.io/.test(url)) {
      partnerCalls.push(url);
      if (
        url === 'https://sandbox-api.bachs.io/v1/checkout-sessions' &&
        init?.method === 'POST'
      ) {
        partnerRequests.push({
          headers: init.headers,
          body: JSON.parse(init.body),
        });
        return Promise.resolve(
          new Response(
            JSON.stringify({
              checkout_id: 'cs_collect_7f2a',
              checkout_url: 'https://checkout.bachs.io/session/cs_collect_7f2a',
              status: 'open',
              expires_at: '2026-11-19T21:45:00Z',
            }),
            { status: 201, headers: { 'content-type': 'application/json' } },
          ),
        );
      }
      return Promise.reject(
        new Error(`the partner must not be called: ${url}`),
      );
    }
    return realFetch(input, init);
  };
  t.after(() => {
    globalThis.fetch = realFetch;
  });
  const { createApp } = await import('../../apps/api/dist/app.factory.js');
  const { loadApiConfig } = await import('../../apps/api/dist/config.js');
  const { MAIL_SEAL_KEY, OPS_TOTP_KEY, AUTH_CODE_SECRET } =
    await import('./helpers.mjs');
  const app = await createApp(
    loadApiConfig({
      NODE_ENV: 'test',
      REDIS_URL,
      QUEUE_PREFIX: `${stack.prefix}-bachs`,
      LOG_LEVEL: 'error',
      MAIL_SEAL_KEY,
      DATABASE_URL: database.url,
      PAYMENT_PROVIDER: 'bachs-sandbox',
      BACHS_SANDBOX_API_KEY: 'sk_sandbox_made_up_for_this_test',
      BACHS_WEBHOOK_SECRET: 'b'.repeat(32),
      MOCK_PROVIDER_WEBHOOK_SECRET: WEBHOOK_SECRET,
      WEB_ORIGIN: 'https://tipme-tunnel.example.com',
      STATUS_TOKEN_SECRET,
      AUTH_CODE_SECRET,
      WEB_REVALIDATE_SECRET: 'integration-revalidate-secret-32-characters',
      OPS_TOTP_KEY,
      GIVING: 'on',
    }),
    { logDestination: { write: () => true } },
  );
  await app.listen(0, '127.0.0.1');
  t.after(() => app.close());
  const api = await app.getUrl();
  assert.equal((await realFetch(`${api}/health/live`)).status, 200);
  // The page says so up front: verified, but this copy can't collect, so no form and no Give.
  const pageResponse = await realFetch(`${api}/v1/give/grace`);
  assert.equal(pageResponse.status, 200);
  const page = await pageResponse.json();
  assert.equal(page.data.organisation.takingGifts, false);
  assert.equal(page.data.organisation.verified, true);
  // An unverified organisation gets the "not taking gifts" answer, not the "not chosen" one.
  const unverified = await seedOrganisation(database.pool, {
    status: 'pending',
    slug: 'grace-unverified',
  });
  const refusedGift = await realFetch(`${api}/v1/gifts`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body({ organisation: 'grace-unverified' })),
  });
  const refusedAnswer = await refusedGift.json();
  assert.equal(refusedGift.status, 409, JSON.stringify(refusedAnswer));
  assert.equal(refusedAnswer.error.code, 'GIVING_NOT_TAKING_GIFTS');
  assert.equal((await giftsTo(unverified.organisationId)).length, 0);
  // A direct organisation whose account is at the partner: the gift is charged on that account,
  // with TipMe's fee (3% of ₦10,000, ₦300) as the platform fee.
  const ACCOUNT = 'acct_ada_okafor_7f2a';
  await seedOrganisationAccount(database.pool, org.organisationId, {
    provider: 'bachs',
    environment: 'sandbox',
    reference: ACCOUNT,
  });
  const directKey = randomUUID();
  const response = await realFetch(`${api}/v1/gifts`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(
      body({
        amountMinor: '1000000',
        totalMinor: '1000000',
        idempotencyKey: directKey,
      }),
    ),
  });
  const answer = await response.json();
  assert.equal(response.status, 201, JSON.stringify(answer));
  assert.equal(partnerRequests.length, 1);
  assert.deepEqual(partnerCalls, [
    'https://sandbox-api.bachs.io/v1/checkout-sessions',
  ]);
  // Earlier tests gave to this organisation too, and an unordered read can return any of its gifts:
  // this one is found by its key.
  const [direct] = await q(
    `SELECT * FROM giving_gifts WHERE idempotency_key = $1`,
    [directKey],
  );
  assert.equal(partnerRequests[0].headers['X-Account-Id'], ACCOUNT);
  assert.equal(
    partnerRequests[0].headers['Idempotency-Key'],
    `tipme-gift-${direct.id}`,
  );
  assert.equal(partnerRequests[0].body.reference, direct.id);
  assert.equal(partnerRequests[0].body.pricing.amount, '10000.00');
  assert.equal(partnerRequests[0].body.platform_fee, '300.00');
  assert.equal(direct.route, 'direct');
  assert.equal(direct.provider, 'bachs');
  assert.equal(direct.provider_reference, `${ACCOUNT}:cs_collect_7f2a`);
  // A verified You collect organisation, with giving_collect on, starts on TipMe's own account.
  await setSwitch(database.pool, 'giving_collect', true);
  t.after(() => setSwitch(database.pool, 'giving_collect', false));
  const collect = await seedOrganisation(database.pool, {
    slug: 'grace-collect-sandbox',
    route: 'collect',
  });
  // On the real partner: an active receive-only account and a checked bank registered on it.
  const receiveOnly = await seedOrganisationAccount(
    database.pool,
    collect.organisationId,
    { receiveOnly: true, provider: 'bachs' },
  );
  await seedOrganisationBank(database.pool, collect.organisationId, {
    provider: 'bachs',
    paymentAccountId: receiveOnly,
  });
  const started = await realFetch(`${api}/v1/gifts`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(
      body({
        organisation: 'grace-collect-sandbox',
        amountMinor: '600000',
        totalMinor: '600000',
      }),
    ),
  });
  const startedAnswer = await started.json();
  assert.equal(started.status, 201, JSON.stringify(startedAnswer));
  assert.equal(partnerRequests.length, 2);
  const [{ headers, body: sent }] = partnerRequests.slice(1);
  const [row] = await giftsTo(collect.organisationId);
  assert.equal(headers['Idempotency-Key'], `tipme-gift-${row.id}`);
  assert.equal(Object.hasOwn(headers, 'X-Account-Id'), false);
  assert.equal(sent.reference, row.id);
  assert.equal(sent.pricing.amount, '6000.00');
  assert.deepEqual(sent.payment_method_types, [
    'NGN_BANK_TRANSFER',
    'NGN_CARD',
  ]);
  assert.equal(sent.customer_bears_fee, false);
  assert.equal(row.route, 'collect');
  assert.equal(row.provider, 'bachs');
  assert.equal(row.provider_reference, 'platform:cs_collect_7f2a');
  assert.equal(partnerCalls.length, 2);
});

test('a live copy takes no direct gift: 503 GIVING_COLLECTION_NOT_CHOSEN, nothing sent to the partner', async () => {
  const { giftCollectionsFor } =
    await import('../../apps/api/dist/giving/gift-collection.provider.js');
  const { startGift, mailSealing } =
    await import('../../packages/database/dist/index.js');
  const live = await seedOrganisation(database.pool, {
    slug: 'grace-live-copy',
  });
  await seedOrganisationAccount(database.pool, live.organisationId, {
    provider: 'bachs',
    environment: 'live',
    reference: 'acct_tobi_adeyemi_1',
  });
  const never = () => {
    throw new Error('a live copy must never reach the partner');
  };
  const collections = giftCollectionsFor('bachs-live', {
    mock,
    bachs: {
      name: 'bachs-live',
      initializePayment: never,
      initializeCollectCheckout: never,
      verifyTransaction: never,
    },
    db: database.db,
  });
  await assert.rejects(
    startGift(database.db, collections, mailSealing(Buffer.alloc(32, 7)), {
      ...body({ organisation: 'grace-live-copy' }),
      collectOn: true,
      urls: { webOrigin: WEB },
      receiptTokenOf: (id) => `token-for-${id}-padded-to-twenty`,
    }),
    (error) => error.code === 'GIVING_COLLECTION_NOT_CHOSEN',
  );
  assert.equal((await giftsTo(live.organisationId)).length, 0);
});
