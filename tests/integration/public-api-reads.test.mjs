import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, test } from 'node:test';
import {
  createPayout,
  openTestDatabase,
} from '../../packages/database/dist/test-support.js';
import {
  createApiKey,
  createPaymentIntent,
  createQuote,
  createTestCheckout,
  createWebhookEndpoint,
  decideTestCheckout,
  DEMO_PROFILES,
  fanOutWebhookEvents,
  findApiKeyByHash,
  hashApiKey,
  mailSealing,
  markAttemptInitiated,
  recordPayoutOutcome,
  recordProviderEvent,
  seedDemoProfiles,
  testCheckoutPage,
} from '../../packages/database/dist/index.js';
import { setSwitch, startPublicStack, WEB } from './helpers.mjs';

// Public developer API step 4 (spec 2026-12-16-public-api-design, "First public routes"): secret keys
// read their own tips, balance, payouts and events. Live keys read live data only, test keys test
// data only. Pretend partner only; no payment partner.

const [ADA, TOBI] = DEMO_PROFILES;
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/;
const TIP = 500_000n;
const READ_ALL = [
  'tips:read',
  'balance:read',
  'payouts:read',
  'events:read',
  'checkouts:write',
];

let database;
let stack;
before(async () => {
  database = await openTestDatabase();
  await database.reset();
  await seedDemoProfiles(database.db);
  stack = await startPublicStack({
    databaseUrl: database.url,
    apiEnv: { WEB_ORIGIN: WEB },
  });
});
after(async () => {
  await stack.stop();
  await database.close();
});
beforeEach(async () => {
  // Each test starts from an empty database; the reset clears the switches too.
  await database.reset();
  await seedDemoProfiles(database.db);
  await setSwitch(database.pool, 'developer_api', true);
  await setSwitch(database.pool, 'developer_test_mode', true);
});

const keyFor = (profile, extra = {}) =>
  createApiKey(database.db, {
    userId: profile.userId,
    name: 'Reader',
    mode: 'live',
    kind: 'secret',
    scopes: READ_ALL,
    ...extra,
  });

async function freshUser() {
  const id = randomUUID();
  await database.pool.query(
    'INSERT INTO users (id, email, email_verified_at) VALUES ($1, $2, now())',
    [id, `dev.${id.slice(0, 8)}@example.com`],
  );
  return { userId: id };
}

const get = (path, key, headers = {}) =>
  fetch(`${stack.api}${path}`, {
    headers: { authorization: `Bearer ${key}`, ...headers },
  });

async function ok(response) {
  assert.equal(response.status, 200, await response.clone().text());
  const text = await response.text();
  assert.doesNotMatch(text, UUID);
  assert.doesNotMatch(text, /email|phone|operation_key|bank/i);
  return JSON.parse(text);
}

async function refused(response, status, code) {
  assert.equal(response.status, status, code);
  const { error } = await response.json();
  assert.equal(error.code, code);
  return error;
}

/** A tip on `handle`, paid on the pretend partner's verified event. */
async function paidTip(handle, message) {
  const { quoteId } = await createQuote(database.db, {
    handle,
    tipMinor: TIP,
    currency: 'NGN',
  });
  const intent = await createPaymentIntent(database.db, {
    quoteId,
    idempotencyKey: randomUUID(),
  });
  if (message)
    await database.pool.query(
      'INSERT INTO tip_messages (tip_id, body) VALUES ($1, $2)',
      [intent.tipId, message],
    );
  const reference = `mock_pay_${randomUUID()}`;
  await markAttemptInitiated(database.db, {
    attemptId: intent.attemptId,
    provider: 'mock',
    providerReference: reference,
  });
  await recordProviderEvent(database.db, {
    provider: 'mock',
    providerEventId: `evt_${randomUUID()}`,
    eventType: 'payment.succeeded',
    attemptId: intent.attemptId,
    providerReference: reference,
    amountMinor: TIP,
    currency: 'NGN',
    providerFeeMinor: 10_000n,
    signatureVerified: true,
    payload: {},
  });
  return intent.tipId;
}

test('reads with a live key: tips, one tip, balance, payouts and events, no test data', async () => {
  const { key } = await keyFor(ADA);
  const { key: messages } = await keyFor(ADA, {
    scopes: [...READ_ALL, 'tips.messages:read'],
  });
  const first = await paidTip('ada', 'Lovely stream');
  await paidTip('ada');
  await paidTip('tobi');
  const payout = await createPayout(database.db, {
    profileId: ADA.id,
    tipIds: [first],
    idempotencyKey: randomUUID(),
  });
  await recordPayoutOutcome(database.db, {
    payoutId: payout.payoutId,
    provider: 'mock',
    providerEventId: randomUUID(),
    providerReference: `out-${payout.payoutId}`,
    outcome: 'paid',
    signatureVerified: true,
    payload: {},
  });
  // A test tip on the same account, which live reads never show.
  const { key: testKey } = await keyFor(ADA, { mode: 'test' });
  const testKeyRecord = await findApiKeyByHash(
    database.db,
    hashApiKey(testKey),
  );
  const page = await testCheckoutPage(database.db, ADA.userId, 'ada');
  const testCheckout = await createTestCheckout(database.db, {
    userId: ADA.userId,
    keyUuid: testKeyRecord.uuid,
    profileId: page.profileId,
    amountMinor: TIP,
    supporterName: 'Test',
    message: null,
    returnUrl: null,
    metadata: {},
    now: new Date(),
  });
  const testPaid = await decideTestCheckout(
    database.db,
    testCheckout.publicId,
    'pay',
  );

  const tips = await ok(await get('/v1/tips?limit=1', key));
  assert.equal(tips.data.length, 1);
  assert.match(tips.next_cursor, /^tip_[0-9A-Za-z]{24}$/);
  const tip = tips.data[0];
  assert.equal(tip.object, 'tip');
  assert.equal(tip.mode, 'live');
  assert.equal(tip.status, 'paid');
  assert.equal(tip.page, 'ada');
  assert.equal(tip.amount, TIP.toString());
  assert.equal(
    BigInt(tip.fee) + BigInt(tip.business_share) + BigInt(tip.net),
    TIP,
  );
  assert.equal(tip.source, 'tipme');
  assert.equal('message' in tip, false, 'no message without the scope');
  const rest = await ok(
    await get(`/v1/tips?limit=5&cursor=${tips.next_cursor}`, key),
  );
  assert.equal(rest.data.length, 1);
  assert.equal(rest.next_cursor, null);
  assert.ok(
    ![tip.id, rest.data[0].id].includes(testPaid.tipPublicId),
    'no test tip',
  );
  // Messages only with tips.messages:read.
  const withNotes = await ok(await get('/v1/tips', messages));
  assert.deepEqual(
    withNotes.data.map((t) => t.message).sort(),
    ['Lovely stream', null].sort(),
  );
  const one = await ok(await get(`/v1/tips/${rest.data[0].id}`, key));
  assert.equal(one.data.id, rest.data[0].id);
  await refused(
    await get(`/v1/tips/${testPaid.tipPublicId}`, key),
    404,
    'NOT_FOUND',
  );

  const balance = await ok(await get('/v1/balance', key));
  assert.equal(balance.data.object, 'balance');
  assert.equal(balance.data.mode, 'live');
  assert.match(balance.data.available, /^-?\d+$/);

  const payouts = await ok(await get('/v1/payouts', key));
  assert.equal(payouts.data.length, 1);
  assert.equal(payouts.data[0].status, 'paid');
  assert.match(payouts.data[0].id, /^po_[0-9A-Za-z]{24}$/);

  const events = await ok(await get('/v1/events?limit=100', key));
  assert.deepEqual(events.data.map((e) => e.type).sort(), [
    'payout.paid',
    'tip.paid',
    'tip.paid',
  ]);
  const payoutEvent = events.data.find((e) => e.type === 'payout.paid');
  assert.equal(payoutEvent.data.object.id, payouts.data[0].id);
  assert.equal(payoutEvent.mode, 'live');
  const byId = await ok(await get(`/v1/events/${payoutEvent.id}`, key));
  assert.equal(byId.data.id, payoutEvent.id);
  // An event's tip carries no message without the scope.
  const tipEvent = events.data.find((e) => e.type === 'tip.paid');
  assert.equal('message' in tipEvent.data.object, false);
});

test('test keys read test data only, and live keys never see it', async () => {
  await keyFor(ADA); // a live key, so live events are recorded
  await paidTip('ada');
  const { key: testKey } = await keyFor(ADA, { mode: 'test' });
  const record = await findApiKeyByHash(database.db, hashApiKey(testKey));
  const page = await testCheckoutPage(database.db, ADA.userId, 'ada');
  const checkout = await createTestCheckout(database.db, {
    userId: ADA.userId,
    keyUuid: record.uuid,
    profileId: page.profileId,
    amountMinor: TIP,
    supporterName: 'Bola',
    message: 'Test note',
    returnUrl: null,
    metadata: {},
    now: new Date(),
  });
  const paid = await decideTestCheckout(database.db, checkout.publicId, 'pay');

  const tips = await ok(await get('/v1/tips', testKey));
  assert.deepEqual(
    tips.data.map((t) => t.id),
    [paid.tipPublicId],
  );
  assert.equal(tips.data[0].mode, 'test');
  assert.equal(tips.data[0].source, 'api_key');
  assert.equal(tips.data[0].checkout, checkout.publicId);
  assert.equal(tips.data[0].key, record.publicId);
  assert.equal(tips.data[0].supporter_name, 'Bola');

  const balance = await ok(await get('/v1/balance', testKey));
  assert.equal(balance.data.mode, 'test');
  assert.equal(balance.data.available, tips.data[0].net);
  assert.equal(balance.data.waiting, '0');

  const payouts = await ok(await get('/v1/payouts', testKey));
  assert.deepEqual(payouts, { data: [], next_cursor: null });

  const events = await ok(await get('/v1/events', testKey));
  assert.deepEqual(events.data.map((e) => e.type).sort(), [
    'checkout.paid',
    'tip.paid',
  ]);
  const checkoutEvent = events.data.find((e) => e.type === 'checkout.paid');
  assert.equal(checkoutEvent.data.object.id, checkout.publicId);
  assert.equal(checkoutEvent.data.object.status, 'paid');
  assert.equal(checkoutEvent.data.object.message, null);

  // Each mode's ids are unknown to the other.
  const { key: liveKey } = await keyFor(ADA, { name: 'Second' });
  const liveEvents = await ok(await get('/v1/events', liveKey));
  assert.deepEqual(
    liveEvents.data.map((e) => e.type),
    ['tip.paid'],
  );
  await refused(
    await get(`/v1/events/${checkoutEvent.id}`, liveKey),
    404,
    'NOT_FOUND',
  );
  await refused(
    await get(`/v1/events/${liveEvents.data[0].id}`, testKey),
    404,
    'NOT_FOUND',
  );
  await refused(
    await get(`/v1/tips?cursor=${paid.tipPublicId}`, liveKey),
    400,
    'VALIDATION_FAILED',
  );
});

test('scopes, key kinds, cursors, other accounts and the switch', async () => {
  // The key first: live events are kept only for accounts that hold a live key.
  const { key } = await keyFor(ADA);
  await paidTip('ada');
  // Test keys here: an account holds at most two live secret keys on Free.
  const { key: narrow } = await keyFor(ADA, {
    mode: 'test',
    scopes: ['pages:read'],
  });
  const { key: publishable } = await keyFor(ADA, {
    kind: 'publishable',
    scopes: ['pages:read'],
    allowedOrigins: ['https://shop.example.com'],
  });
  for (const path of [
    '/v1/tips',
    '/v1/tips/tip_000000000000000000000000',
    '/v1/balance',
    '/v1/payouts',
    '/v1/events',
    '/v1/events/evt_000000000000000000000000',
  ]) {
    await refused(await get(path, narrow), 403, 'INSUFFICIENT_SCOPE');
    await refused(
      await get(path, publishable, { origin: 'https://shop.example.com' }),
      403,
      'KEY_KIND_NOT_ALLOWED',
    );
  }
  // events:read alone lists no tip or payout events (their objects need their own scopes).
  const { key: eventsOnly } = await keyFor(ADA, {
    mode: 'test',
    scopes: ['events:read'],
  });
  const onlyEvents = await ok(await get('/v1/events', eventsOnly));
  assert.deepEqual(onlyEvents.data, []);

  await refused(await get('/v1/tips?limit=0', key), 400, 'VALIDATION_FAILED');
  await refused(await get('/v1/tips?limit=101', key), 400, 'VALIDATION_FAILED');
  await refused(await get('/v1/tips?page=2', key), 400, 'VALIDATION_FAILED');
  await refused(
    await get('/v1/tips?cursor=tip_000000000000000000000000', key),
    400,
    'VALIDATION_FAILED',
  );

  // Another account: none of Ada's tips or events, and her ids are not found.
  const ada = await ok(await get('/v1/tips', key));
  const adaEvents = await ok(await get('/v1/events', key));
  const other = await freshUser();
  const { key: otherKey } = await keyFor(other);
  const otherTips = await ok(await get('/v1/tips', otherKey));
  assert.deepEqual(otherTips, { data: [], next_cursor: null });
  await refused(
    await get(`/v1/tips/${ada.data[0].id}`, otherKey),
    404,
    'NOT_FOUND',
  );
  await refused(
    await get(`/v1/events/${adaEvents.data[0].id}`, otherKey),
    404,
    'NOT_FOUND',
  );
  const otherBalance = await ok(await get('/v1/balance', otherKey));
  assert.equal(otherBalance.data.available, '0');

  await setSwitch(database.pool, 'developer_api', false);
  await refused(await get('/v1/tips', key), 503, 'API_CLOSED');
  void TOBI;
});

test('a webhook body is byte for byte what GET /v1/events/{id} answers, live and test', async () => {
  // Webhook bodies are rendered for a key without tips.messages:read.
  const { key } = await keyFor(ADA);
  const { key: testKey } = await keyFor(ADA, { mode: 'test' });
  const sealing = mailSealing(Buffer.alloc(32, 7));
  for (const mode of ['live', 'test'])
    await createWebhookEndpoint(database.db, sealing, {
      userId: ADA.userId,
      mode,
      url: 'https://hooks.example.com/tipme',
      events: ['*'],
      now: new Date(Date.now() - 60_000),
    });
  const first = await paidTip('ada', 'Lovely stream');
  const payout = await createPayout(database.db, {
    profileId: ADA.id,
    tipIds: [first],
    idempotencyKey: randomUUID(),
  });
  await recordPayoutOutcome(database.db, {
    payoutId: payout.payoutId,
    provider: 'mock',
    providerEventId: randomUUID(),
    providerReference: `out-${payout.payoutId}`,
    outcome: 'paid',
    signatureVerified: true,
    payload: {},
  });
  const record = await findApiKeyByHash(database.db, hashApiKey(testKey));
  const page = await testCheckoutPage(database.db, ADA.userId, 'ada');
  const checkout = await createTestCheckout(database.db, {
    userId: ADA.userId,
    keyUuid: record.uuid,
    profileId: page.profileId,
    amountMinor: TIP,
    supporterName: 'Bola',
    message: 'Test note',
    returnUrl: null,
    metadata: {},
    now: new Date(),
  });
  await decideTestCheckout(database.db, checkout.publicId, 'pay');
  await fanOutWebhookEvents(database.db, {
    modes: ['live', 'test'],
    webOrigin: WEB,
  });
  const { rows } = await database.pool.query(
    'SELECT mode, event_id, event_type, body FROM webhook_deliveries ORDER BY event_type',
  );
  assert.deepEqual(rows.map((row) => `${row.mode} ${row.event_type}`).sort(), [
    'live payout.paid',
    'live tip.paid',
    'test checkout.paid',
    'test tip.paid',
  ]);
  for (const row of rows) {
    const answer = await get(
      `/v1/events/${row.event_id}`,
      row.mode === 'live' ? key : testKey,
    );
    const { data } = await ok(answer);
    assert.equal(row.body, JSON.stringify(data), row.event_type);
    assert.doesNotMatch(row.body, /Lovely stream|Test note/);
  }
});
