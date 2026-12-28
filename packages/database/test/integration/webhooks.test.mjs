import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { test } from 'node:test';
import { publicApiEventSchema } from '@tipme/contracts';
import {
  apiCheckoutPage,
  claimApiCheckout,
  claimDueWebhookDeliveries,
  createPaymentIntent,
  createQuote,
  createApiCheckout,
  createApiKey,
  createTestCheckout,
  createWebhookEndpoint,
  decideTestCheckout,
  deleteWebhookEndpoint,
  expireApiCheckouts,
  expireTestCheckouts,
  fanOutWebhookEvents,
  fillWebhookSecretLast4,
  findApiKeyByHash,
  hashApiKey,
  listApiEvents,
  listTestEvents,
  listWebhookDeliveries,
  listWebhookEndpoints,
  mailSealing,
  markAttemptInitiated,
  purgeWebhookDeliveries,
  recordPayoutOutcome,
  recordProviderEvent,
  recordTipEvent,
  recordWebhookAttempt,
  renderLiveEvents,
  renderTestEvents,
  resendWebhookDelivery,
  rollWebhookSecret,
  sendWebhookTestEvent,
  testCheckoutPage,
  updateWebhookEndpoint,
} from '../../dist/index.js';
import { createPayout } from '../../dist/test-support.js';
import { ADA, TOBI, useDatabase } from './helpers.mjs';

// Outgoing webhooks (public API step 5; spec "Webhooks (outgoing, new)"): endpoints per account and
// mode, the event tables as the outbox, one delivery per endpoint per event, retries, turning off a
// failing endpoint, the log, Resend and the 30-day purge. No HTTP here: the worker's tests send.

const sealing = mailSealing(Buffer.alloc(32, 7));
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const URL_A = 'https://hooks.example.com/tipme';
const WEB = 'https://usetipme.xyz';
const ALL_TYPES = [
  'checkout.expired',
  'checkout.paid',
  'tip.paid',
  'tip.refunded',
  'tip.reversed',
  'payout.paid',
  'payout.failed',
];
/** A body may carry no message, and never an email address or a phone number. */
const LEAKS = /private note|email|phone|@example/i;
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/;
const rows = async (pool, text, values = []) =>
  (await pool.query(text, values)).rows;

async function setup(t) {
  const database = await useDatabase(t);
  await database.fresh();
  const [ada] = await rows(
    database.pool,
    'SELECT user_id FROM profiles WHERE id = $1',
    [ADA],
  );
  // The owner's verified address: where a turned-off endpoint is reported.
  await database.pool.query(
    `UPDATE users SET email = 'ada.dev@example.com', email_verified_at = now() WHERE id = $1`,
    [ada.user_id],
  );
  const [tobi] = await rows(
    database.pool,
    'SELECT user_id FROM profiles WHERE id = $1',
    [TOBI],
  );
  const keys = {};
  for (const mode of ['test', 'live']) {
    const { key } = await createApiKey(database.db, {
      userId: ada.user_id,
      name: `${mode} server`,
      mode,
      kind: 'secret',
      scopes: ['checkouts:write'],
    });
    keys[mode] = await findApiKeyByHash(database.db, hashApiKey(key));
  }
  const endpoint = (input = {}) =>
    createWebhookEndpoint(database.db, sealing, {
      userId: ada.user_id,
      mode: 'test',
      url: URL_A,
      events: ['*'],
      ...input,
    });
  /** A test checkout that expires at `at` + 1 h: its `checkout.expired` is a test event. */
  const testEvent = async (at = new Date()) => {
    const page = await testCheckoutPage(database.db, ada.user_id, 'ada');
    const made = await createTestCheckout(database.db, {
      userId: ada.user_id,
      keyUuid: keys.test.uuid,
      profileId: page.profileId,
      amountMinor: 500_000n,
      supporterName: null,
      message: null,
      returnUrl: null,
      metadata: {},
      now: new Date(at.getTime() - 2 * HOUR),
    });
    await expireTestCheckouts(database.db, at, { publicId: made.publicId });
    return made;
  };
  const liveEvent = async (at = new Date()) => {
    const page = await apiCheckoutPage(database.db, ada.user_id, 'ada');
    const made = await createApiCheckout(database.db, {
      userId: ada.user_id,
      keyUuid: keys.live.uuid,
      profileId: page.profileId,
      amountMinor: 500_000n,
      supporterName: null,
      message: null,
      returnUrl: null,
      metadata: {},
      now: new Date(at.getTime() - 2 * HOUR),
    });
    await expireApiCheckouts(database.db, at, { publicId: made.publicId });
    return made;
  };
  const claim = (now = new Date(), modes = ['test', 'live']) =>
    claimDueWebhookDeliveries(database.db, sealing, {
      modes,
      now,
      limit: 50,
      leaseMs: 5 * MIN,
    });
  return {
    database,
    ada,
    tobi,
    keys,
    endpoint,
    testEvent,
    liveEvent,
    claim,
  };
}

test('an endpoint is made with a we_ id and a tm_whsec_ secret shown once and stored sealed', async (t) => {
  const { database, ada, endpoint } = await setup(t);
  const { endpoint: view, secret } = await endpoint();
  assert.match(view.id, /^we_[0-9A-Za-z]{24}$/);
  assert.match(secret, /^tm_whsec_[0-9A-Za-z]{43}$/);
  assert.equal(view.mode, 'test');
  assert.equal(view.url, URL_A);
  assert.deepEqual(view.events, ['*']);
  assert.equal(view.enabled, true);
  assert.equal('secret' in view, false);
  const [stored] = await rows(
    database.pool,
    'SELECT secret_sealed FROM webhook_endpoints',
  );
  assert.doesNotMatch(stored.secret_sealed, /tm_whsec_/);
  const listed = await listWebhookEndpoints(database.db, ada.user_id, 'test');
  assert.equal(listed.length, 1);
  assert.doesNotMatch(JSON.stringify(listed), /tm_whsec_|secret"/);
  assert.doesNotMatch(JSON.stringify(listed), UUID);
  assert.deepEqual(
    await listWebhookEndpoints(database.db, ada.user_id, 'live'),
    [],
  );
});

test('an endpoint shows its secret’s last 4 and when it was turned off (review of #545)', async (t) => {
  const { database, ada, endpoint } = await setup(t);
  const { endpoint: made, secret } = await endpoint();
  assert.equal(made.secretLast4, secret.slice(-4));
  assert.equal(made.disabledAt, null);
  const list = (withSealing = true) =>
    listWebhookEndpoints(
      database.db,
      ada.user_id,
      'test',
      ...(withSealing ? [sealing] : []),
    );
  assert.equal((await list())[0].secretLast4, secret.slice(-4));

  // Turned off by its owner: the moment is kept; turning it off again, or editing it, keeps it.
  const off = new Date(Date.now() - HOUR);
  const turnedOff = await updateWebhookEndpoint(
    database.db,
    ada.user_id,
    made.id,
    { enabled: false },
    off,
  );
  assert.equal(turnedOff.disabledAt, off.toISOString());
  await updateWebhookEndpoint(
    database.db,
    ada.user_id,
    made.id,
    { enabled: false },
    new Date(off.getTime() + MIN),
  );
  await updateWebhookEndpoint(
    database.db,
    ada.user_id,
    made.id,
    { description: 'Orders' },
    new Date(off.getTime() + 2 * MIN),
  );
  assert.equal((await list())[0].disabledAt, off.toISOString());
  // On again: nothing to say.
  const on = await updateWebhookEndpoint(database.db, ada.user_id, made.id, {
    enabled: true,
  });
  assert.equal(on.disabledAt, null);
  assert.equal((await list())[0].disabledAt, null);

  // A roll shows the new secret's last 4.
  const rolled = await rollWebhookSecret(
    database.db,
    sealing,
    ada.user_id,
    made.id,
  );
  assert.equal(rolled.endpoint.secretLast4, rolled.secret.slice(-4));
  assert.equal((await list())[0].secretLast4, rolled.secret.slice(-4));
});

test('endpoints from before migration 0172: last 4 filled from the sealed secret, no turned-off time', async (t) => {
  const { database, ada, endpoint } = await setup(t);
  const { endpoint: made, secret } = await endpoint();
  // As a row turned off before migration 0172 is left: no last 4, and off with no moment (the
  // moment cleared apart, as no trigger was there to set it then).
  await database.pool.query(
    `UPDATE webhook_endpoints SET secret_last4 = NULL, enabled = false`,
  );
  await database.pool.query(`UPDATE webhook_endpoints SET disabled_at = NULL`);
  const [plain] = await listWebhookEndpoints(database.db, ada.user_id, 'test');
  assert.equal(plain.secretLast4, null, 'no sealing: nothing is opened');
  assert.equal(plain.disabledAt, null);
  const [filled] = await listWebhookEndpoints(
    database.db,
    ada.user_id,
    'test',
    sealing,
  );
  assert.equal(filled.secretLast4, secret.slice(-4));
  assert.equal(filled.enabled, false);
  assert.equal(filled.disabledAt, null);
  const [stored] = await rows(
    database.pool,
    'SELECT secret_last4 FROM webhook_endpoints',
  );
  assert.equal(stored.secret_last4, secret.slice(-4), 'stored once opened');
  // The previous release turns a row back on without clearing disabled_at: on, so nothing shows.
  await database.pool.query(
    `UPDATE webhook_endpoints SET enabled = true, disabled_at = now()`,
  );
  const [back] = await listWebhookEndpoints(database.db, ada.user_id, 'test');
  assert.equal(back.disabledAt, null);
  const [{ disabled_at: cleared }] = await rows(
    database.pool,
    'SELECT disabled_at FROM webhook_endpoints',
  );
  assert.equal(
    cleared,
    null,
    'turned on: the moment is cleared (0172 trigger)',
  );
  assert.equal(made.id, back.id);
  // The previous release rolls the secret without knowing its last 4: the stale one is dropped
  // (migration 0172's trigger) and the next list shows the new secret's.
  const [{ secret_sealed: sealedBefore }] = await rows(
    database.pool,
    'SELECT secret_sealed FROM webhook_endpoints',
  );
  const other = await endpoint();
  const [{ secret_sealed: otherSealed }] = await rows(
    database.pool,
    'SELECT secret_sealed FROM webhook_endpoints WHERE public_id = $1',
    [other.endpoint.id],
  );
  await database.pool.query(
    `UPDATE webhook_endpoints SET previous_secret_sealed = secret_sealed, secret_sealed = $2 WHERE public_id = $1`,
    [made.id, otherSealed],
  );
  const [{ secret_last4: dropped }] = await rows(
    database.pool,
    'SELECT secret_last4 FROM webhook_endpoints WHERE public_id = $1',
    [made.id],
  );
  assert.equal(dropped, null);
  const relisted = await listWebhookEndpoints(
    database.db,
    ada.user_id,
    'test',
    sealing,
  );
  assert.equal(
    relisted.find((e) => e.id === made.id).secretLast4,
    other.secret.slice(-4),
  );
  assert.notEqual(sealedBefore, otherSealed);
});

test('blue/green: the previous release turning an endpoint on and off keeps the moment right (review of #554, M1)', async (t) => {
  const { database, ada, endpoint } = await setup(t);
  const { endpoint: made } = await endpoint();
  const list = async () =>
    (await listWebhookEndpoints(database.db, ada.user_id, 'test'))[0];
  // This release turns it off at 10:00.
  const ten = new Date(Date.now() - 4 * HOUR);
  await updateWebhookEndpoint(
    database.db,
    ada.user_id,
    made.id,
    { enabled: false },
    ten,
  );
  assert.equal((await list()).disabledAt, ten.toISOString());
  // The previous release turns it on (knowing nothing of disabled_at)...
  await database.pool.query(`UPDATE webhook_endpoints SET enabled = true`);
  const [{ disabled_at: on }] = await rows(
    database.pool,
    'SELECT disabled_at FROM webhook_endpoints',
  );
  assert.equal(on, null);
  // ...and its worker turns it off for failures, later: the moment is that one, not 10:00.
  const before = Date.now();
  await database.pool.query(
    `UPDATE webhook_endpoints SET enabled = false, disabled_reason = 'failing'`,
  );
  const off = Date.parse((await list()).disabledAt);
  assert.ok(
    off >= before - 5_000,
    `${new Date(off).toISOString()} is the new moment`,
  );
  // This release turning it off again keeps that moment.
  await updateWebhookEndpoint(database.db, ada.user_id, made.id, {
    enabled: false,
  });
  assert.equal(Date.parse((await list()).disabledAt), off);
});

test('the last-4 fill writes only over the secret it opened (review of #554, M2)', async (t) => {
  const { database, ada, endpoint } = await setup(t);
  const { endpoint: made } = await endpoint();
  const other = await endpoint();
  await database.pool.query(`UPDATE webhook_endpoints SET secret_last4 = NULL`);
  const [{ id, secret_sealed: seen }] = await rows(
    database.pool,
    'SELECT id, secret_sealed FROM webhook_endpoints WHERE public_id = $1',
    [made.id],
  );
  // Between the list's read and its write, the previous release rolls the secret (last 4 null).
  const [{ secret_sealed: rolled }] = await rows(
    database.pool,
    'SELECT secret_sealed FROM webhook_endpoints WHERE public_id = $1',
    [other.endpoint.id],
  );
  await database.pool.query(
    `UPDATE webhook_endpoints SET secret_sealed = $2 WHERE id = $1`,
    [id, rolled],
  );
  // The write for what was read: it finds the secret changed and leaves the row.
  assert.equal(
    await fillWebhookSecretLast4(database.db, sealing, id, seen),
    null,
  );
  const [{ secret_last4: kept }] = await rows(
    database.pool,
    'SELECT secret_last4 FROM webhook_endpoints WHERE id = $1',
    [id],
  );
  assert.equal(
    kept,
    null,
    'the old secret’s last 4 is never written over the new one',
  );
  // For the secret now there, it writes.
  assert.equal(
    await fillWebhookSecretLast4(database.db, sealing, id, rolled),
    other.secret.slice(-4),
  );
  const [view] = (
    await listWebhookEndpoints(database.db, ada.user_id, 'test', sealing)
  ).filter((e) => e.id === made.id);
  assert.equal(view.secretLast4, other.secret.slice(-4));
});

test('endpoint limits: live by plan (Free 1, a stored limit wins), test 5 for everyone', async (t) => {
  const { database, endpoint } = await setup(t);
  await endpoint({ mode: 'live' });
  await assert.rejects(endpoint({ mode: 'live' }), {
    code: 'WEBHOOK_ENDPOINT_LIMIT',
  });
  await database.pool.query(
    `INSERT INTO developer_limits (plan, name, value, reason) VALUES ('free', 'webhook_endpoints', 2, 'Test')`,
  );
  await endpoint({ mode: 'live' });
  for (let i = 0; i < 5; i++) await endpoint({ mode: 'test' });
  await assert.rejects(endpoint({ mode: 'test' }), {
    code: 'WEBHOOK_ENDPOINT_LIMIT',
  });
});

test('the store refuses a URL that is not https or names a local host, whatever the caller checked', async (t) => {
  const { endpoint } = await setup(t);
  for (const url of [
    'http://hooks.example.com',
    'https://localhost/hook',
    'https://10.0.0.1/hook',
  ])
    await assert.rejects(endpoint({ url }), { code: 'INVALID_INPUT' }, url);
});

test('update, roll and delete are the owner’s only; a roll keeps the old secret for 24 hours', async (t) => {
  const { database, ada, tobi, endpoint } = await setup(t);
  const { endpoint: made, secret } = await endpoint();
  await assert.rejects(
    updateWebhookEndpoint(database.db, tobi.user_id, made.id, {
      enabled: false,
    }),
    { code: 'WEBHOOK_ENDPOINT_NOT_FOUND' },
  );
  const updated = await updateWebhookEndpoint(
    database.db,
    ada.user_id,
    made.id,
    { url: 'https://other.example.com/x', events: ['checkout.expired'] },
  );
  assert.equal(updated.url, 'https://other.example.com/x');
  assert.deepEqual(updated.events, ['checkout.expired']);

  const now = new Date();
  const rolled = await rollWebhookSecret(
    database.db,
    sealing,
    ada.user_id,
    made.id,
    now,
  );
  assert.notEqual(rolled.secret, secret);
  assert.equal(
    new Date(rolled.endpoint.previousSecretUntil).getTime(),
    now.getTime() + DAY,
  );
  await assert.rejects(
    rollWebhookSecret(database.db, sealing, tobi.user_id, made.id, now),
    { code: 'WEBHOOK_ENDPOINT_NOT_FOUND' },
  );

  await assert.rejects(
    deleteWebhookEndpoint(database.db, tobi.user_id, made.id),
    {
      code: 'WEBHOOK_ENDPOINT_NOT_FOUND',
    },
  );
  await deleteWebhookEndpoint(database.db, ada.user_id, made.id);
  assert.deepEqual(
    await listWebhookEndpoints(database.db, ada.user_id, 'test'),
    [],
  );
  const [gone] = await rows(
    database.pool,
    'SELECT secret_sealed, previous_secret_sealed, deleted_at FROM webhook_endpoints',
  );
  assert.equal(gone.secret_sealed, null);
  assert.equal(gone.previous_secret_sealed, null);
  assert.ok(gone.deleted_at);
  await assert.rejects(
    updateWebhookEndpoint(database.db, ada.user_id, made.id, { enabled: true }),
    { code: 'WEBHOOK_ENDPOINT_NOT_FOUND' },
  );
});

test('fan-out: test endpoints get test events only, live endpoints live events only, once each', async (t) => {
  const { database, ada, endpoint, testEvent, liveEvent, claim } =
    await setup(t);
  const { endpoint: testEp, secret: testSecret } = await endpoint({
    mode: 'test',
  });
  const { endpoint: liveEp } = await endpoint({ mode: 'live' });
  const at = new Date(Date.now() + MIN);
  const testCheckout = await testEvent(at);
  const liveCheckout = await liveEvent(at);
  const first = await fanOutWebhookEvents(database.db, {
    webOrigin: WEB,
    modes: ['test', 'live'],
    now: at,
  });
  assert.deepEqual(first, { events: 2, deliveries: 2, missing: [] });
  assert.deepEqual(
    await fanOutWebhookEvents(database.db, {
      webOrigin: WEB,
      modes: ['test', 'live'],
      now: at,
    }),
    { events: 0, deliveries: 0, missing: [] },
  );
  const testLog = await listWebhookDeliveries(
    database.db,
    ada.user_id,
    testEp.id,
  );
  const liveLog = await listWebhookDeliveries(
    database.db,
    ada.user_id,
    liveEp.id,
  );
  assert.equal(testLog.length, 1);
  assert.equal(liveLog.length, 1);
  assert.equal(testLog[0].eventType, 'checkout.expired');
  assert.match(testLog[0].id, /^whd_[0-9A-Za-z]{24}$/);
  assert.match(testLog[0].eventId, /^evt_/);

  const claimed = await claim(at);
  assert.equal(claimed.length, 2);
  const testOne = claimed.find((d) => d.mode === 'test');
  const body = publicApiEventSchema.parse(JSON.parse(testOne.body));
  assert.deepEqual(Object.keys(JSON.parse(testOne.body)), [
    'object',
    'id',
    'mode',
    'type',
    'created_at',
    'data',
  ]);
  assert.equal(body.object, 'event');
  assert.equal(body.mode, 'test');
  assert.equal(body.data.object.id, testCheckout.publicId);
  assert.equal(body.data.object.status, 'expired');
  assert.equal('object_id' in body.data, false);
  assert.deepEqual(testOne.secrets, [testSecret]);
  const liveOne = claimed.find((d) => d.mode === 'live');
  const liveBody = publicApiEventSchema.parse(JSON.parse(liveOne.body));
  assert.equal(liveBody.data.object.id, liveCheckout.publicId);
  assert.equal(liveBody.data.object.mode, 'live');
  assert.doesNotMatch(testOne.body + liveOne.body, UUID);
  // Claimed: not due again until the lease ends.
  assert.equal((await claim(at)).length, 0);
  assert.equal((await claim(new Date(at.getTime() + 6 * MIN))).length, 2);
});

test('a secret that can’t be opened fails its own delivery and the others are still claimed', async (t) => {
  const { database, endpoint, testEvent, claim } = await setup(t);
  const { endpoint: broken } = await endpoint();
  const { secret } = await endpoint({ url: 'https://two.example.com/hook' });
  await testEvent();
  const at = new Date();
  await fanOutWebhookEvents(database.db, {
    webOrigin: WEB,
    modes: ['test', 'live'],
    now: at,
  });
  await database.pool.query(
    `UPDATE webhook_endpoints SET secret_sealed = 'not-a-sealed-secret' WHERE public_id = $1`,
    [broken.id],
  );
  const claimed = await claim(at);
  assert.equal(claimed.length, 1);
  assert.deepEqual(claimed[0].secrets, [secret]);
  const [failed] = await rows(
    database.pool,
    `SELECT d.status, d.attempts, d.last_error, d.next_attempt_at FROM webhook_deliveries d
       JOIN webhook_endpoints e ON e.id = d.endpoint_id WHERE e.public_id = $1`,
    [broken.id],
  );
  assert.equal(failed.status, 'pending');
  assert.equal(failed.attempts, 1);
  assert.equal(failed.last_error, 'connection_failed');
  assert.ok(failed.next_attempt_at > at, 'waits for its next try');
});

test('fan-out skips a mode not asked for, other accounts, events before the endpoint and unchosen types', async (t) => {
  const { database, ada, tobi, endpoint, testEvent, liveEvent } =
    await setup(t);
  const past = await testEvent(new Date(Date.now() - HOUR));
  await createWebhookEndpoint(database.db, sealing, {
    userId: tobi.user_id,
    mode: 'test',
    url: URL_A,
    events: ['*'],
  });
  const { endpoint: only } = await endpoint({ events: ['tip.paid'] });
  const { endpoint: all } = await endpoint();
  const at = new Date(Date.now() + MIN);
  await testEvent(at);
  await liveEvent(at);
  const done = await fanOutWebhookEvents(database.db, {
    webOrigin: WEB,
    modes: ['test'],
    now: at,
  });
  assert.deepEqual(done, { events: 2, deliveries: 1, missing: [] });
  assert.equal(
    (await listWebhookDeliveries(database.db, ada.user_id, only.id)).length,
    0,
  );
  const log = await listWebhookDeliveries(database.db, ada.user_id, all.id);
  assert.equal(log.length, 1);
  assert.notEqual(
    JSON.parse(
      (await rows(database.pool, 'SELECT body FROM webhook_deliveries'))[0]
        .body,
    ).data.object.id,
    past.publicId,
  );
  // The live event waits for its mode.
  assert.equal(
    (
      await rows(
        database.pool,
        'SELECT count(*)::int AS n FROM api_events WHERE fanned_out_at IS NULL',
      )
    )[0].n,
    1,
  );
});

test('a test tip.paid reaches the endpoint that chose it', async (t) => {
  const { database, ada, keys, endpoint } = await setup(t);
  const { endpoint: paid } = await endpoint({ events: ['tip.paid'] });
  const page = await testCheckoutPage(database.db, ada.user_id, 'ada');
  const now = new Date(Date.now() + MIN);
  const made = await createTestCheckout(database.db, {
    userId: ada.user_id,
    keyUuid: keys.test.uuid,
    profileId: page.profileId,
    amountMinor: 500_000n,
    supporterName: null,
    message: null,
    returnUrl: null,
    metadata: {},
    now,
  });
  await decideTestCheckout(database.db, made.publicId, 'pay', now);
  await fanOutWebhookEvents(database.db, {
    webOrigin: WEB,
    modes: ['test'],
    now,
  });
  const [delivery] = await listWebhookDeliveries(
    database.db,
    ada.user_id,
    paid.id,
  );
  assert.equal(delivery.eventType, 'tip.paid');
});

test('an event type the code never names reaches every-event endpoints (no code change for new types)', async (t) => {
  const { database, ada, endpoint, liveEvent } = await setup(t);
  const { endpoint: all } = await endpoint({ mode: 'live' });
  const at = new Date(Date.now() + MIN);
  const checkout = await liveEvent(at);
  await fanOutWebhookEvents(database.db, {
    webOrigin: WEB,
    modes: ['live'],
    now: at,
  });
  const [definition] = await rows(
    database.pool,
    `SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conname = 'api_events_type'`,
  );
  await database.pool.query(
    'ALTER TABLE api_events DROP CONSTRAINT api_events_type',
  );
  try {
    await database.pool.query(
      `INSERT INTO api_events (id, public_id, user_id, checkout_id, type, object_id, created_at)
       SELECT gen_random_uuid(), 'evt_newtypenewtypenewtype1', user_id, id, 'checkout.someday', 'chk_x', $1
       FROM api_checkouts WHERE public_id = $2`,
      [new Date(at.getTime() + 1), checkout.publicId],
    );
    await fanOutWebhookEvents(database.db, {
      webOrigin: WEB,
      modes: ['live'],
      now: at,
    });
    const log = await listWebhookDeliveries(database.db, ada.user_id, all.id);
    assert.deepEqual(log.map((d) => d.eventType).sort(), [
      'checkout.expired',
      'checkout.someday',
    ]);
  } finally {
    await database.pool.query(
      `DELETE FROM webhook_deliveries WHERE event_type = 'checkout.someday'`,
    );
    await database.pool.query(
      `DELETE FROM api_events WHERE type = 'checkout.someday'`,
    );
    await database.pool.query(
      `ALTER TABLE api_events ADD CONSTRAINT api_events_type ${definition.def}`,
    );
  }
});

test('retries follow the schedule, a 2xx succeeds and clears the failure clock, the ninth failure is final', async (t) => {
  const { database, ada, endpoint, testEvent, claim } = await setup(t);
  const { endpoint: ep } = await endpoint();
  let now = new Date(Date.now() + MIN);
  await testEvent(now);
  await fanOutWebhookEvents(database.db, {
    webOrigin: WEB,
    modes: ['test'],
    now,
  });
  const fail = {
    ok: false,
    statusCode: 500,
    error: 'http_status',
    response: 'oops',
  };
  const expected = [1, 5, 30, 120, 360, 720, 1440, 1440];
  for (const [index, minutes] of expected.entries()) {
    const [delivery] = await claim(now);
    assert.ok(delivery, `try ${index + 1}`);
    const result = await recordWebhookAttempt(database.db, sealing, {
      deliveryUuid: delivery.uuid,
      outcome: fail,
      now,
    });
    assert.equal(result.status, 'pending');
    const [row] = await rows(
      database.pool,
      'SELECT next_attempt_at, attempts FROM webhook_deliveries',
    );
    assert.equal(row.attempts, index + 1);
    assert.equal(row.next_attempt_at.getTime(), now.getTime() + minutes * MIN);
    // Not due a moment before.
    assert.equal(
      (await claim(new Date(now.getTime() + minutes * MIN - 1))).length,
      0,
    );
    now = new Date(now.getTime() + minutes * MIN);
  }
  const [last] = await claim(now);
  const final = await recordWebhookAttempt(database.db, sealing, {
    deliveryUuid: last.uuid,
    outcome: fail,
    now,
  });
  assert.equal(final.status, 'failed');
  const [log] = await listWebhookDeliveries(database.db, ada.user_id, ep.id);
  assert.equal(log.status, 'failed');
  assert.equal(log.attempts, 9);
  assert.equal(log.lastStatusCode, 500);
  assert.equal(log.lastError, 'http_status');
  assert.equal(log.lastResponse, 'oops');
  assert.equal(log.nextAttemptAt, null);
  // Under three days of failures: still on.
  assert.equal(
    (await listWebhookEndpoints(database.db, ada.user_id, 'test'))[0].enabled,
    true,
  );

  // A later success clears the clock.
  const later = new Date(now.getTime() + MIN);
  await testEvent(later);
  await fanOutWebhookEvents(database.db, {
    webOrigin: WEB,
    modes: ['test'],
    now: later,
  });
  const [next] = await claim(later);
  const ok = await recordWebhookAttempt(database.db, sealing, {
    deliveryUuid: next.uuid,
    outcome: { ok: true, statusCode: 204, error: null, response: '' },
    now: later,
  });
  assert.equal(ok.status, 'succeeded');
  const [endpointRow] = await rows(
    database.pool,
    'SELECT failing_since FROM webhook_endpoints',
  );
  assert.equal(endpointRow.failing_since, null);
});

test('an endpoint failing every delivery for three days is turned off once, its pending deliveries fail and its owner is emailed', async (t) => {
  const { database, ada, endpoint, testEvent, claim } = await setup(t);
  const { endpoint: ep } = await endpoint();
  const start = new Date(Date.now() + MIN);
  const fail = {
    ok: false,
    statusCode: null,
    error: 'timeout',
    response: null,
  };
  await testEvent(start);
  await fanOutWebhookEvents(database.db, {
    webOrigin: WEB,
    modes: ['test'],
    now: start,
  });
  const [first] = await claim(start);
  // Its tries keep failing, never more than a day apart.
  for (const days of [0, 1, 2])
    await recordWebhookAttempt(database.db, sealing, {
      deliveryUuid: first.uuid,
      outcome: fail,
      now: new Date(start.getTime() + days * DAY),
    });
  // Another event arrives and keeps failing; one still waits when the three days are up.
  const later = new Date(start.getTime() + 3 * DAY);
  await testEvent(new Date(later.getTime() - 2 * MIN));
  await testEvent(new Date(later.getTime() - MIN));
  await fanOutWebhookEvents(database.db, {
    webOrigin: WEB,
    modes: ['test'],
    now: later,
  });
  const due = await claim(later);
  const result = await recordWebhookAttempt(database.db, sealing, {
    deliveryUuid: due[0].uuid,
    outcome: fail,
    now: later,
  });
  assert.equal(result.disabled, true);
  const [view] = await listWebhookEndpoints(database.db, ada.user_id, 'test');
  assert.equal(view.enabled, false);
  assert.equal(view.disabledReason, 'failing');
  // When TipMe turned it off (review of #545): the endpoint page says so.
  assert.equal(view.disabledAt, later.toISOString());
  const statuses = (
    await listWebhookDeliveries(database.db, ada.user_id, ep.id)
  ).map((d) => d.status);
  assert.ok(
    statuses.every((status) => status === 'failed'),
    statuses.join(),
  );
  // The other claimed one is recorded after the endpoint went off: still failed, no second email.
  const again = await recordWebhookAttempt(database.db, sealing, {
    deliveryUuid: due[1].uuid,
    outcome: fail,
    now: later,
  });
  assert.equal(again.disabled, false);
  const mail = await rows(
    database.pool,
    `SELECT type, user_id FROM mail_messages WHERE type = 'webhook_endpoint_disabled'`,
  );
  assert.equal(mail.length, 1);
  assert.equal(mail[0].user_id, ada.user_id);
  // Nothing is claimed for an endpoint that is off; turning it on clears the clock.
  assert.equal((await claim(new Date(later.getTime() + DAY))).length, 0);
  const on = await updateWebhookEndpoint(database.db, ada.user_id, ep.id, {
    enabled: true,
  });
  assert.equal(on.enabled, true);
  assert.equal(on.disabledReason, null);
  const [row] = await rows(
    database.pool,
    'SELECT failing_since FROM webhook_endpoints',
  );
  assert.equal(row.failing_since, null);
});

test('resend puts a logged delivery back in the queue; not for another account, an off or deleted endpoint', async (t) => {
  const { database, ada, tobi, endpoint, testEvent, claim } = await setup(t);
  const { endpoint: ep } = await endpoint();
  const now = new Date(Date.now() + MIN);
  await testEvent(now);
  await fanOutWebhookEvents(database.db, {
    webOrigin: WEB,
    modes: ['test'],
    now,
  });
  const [claimed] = await claim(now);
  await recordWebhookAttempt(database.db, sealing, {
    deliveryUuid: claimed.uuid,
    outcome: { ok: true, statusCode: 200, error: null, response: 'ok' },
    now,
  });
  const [delivery] = await listWebhookDeliveries(
    database.db,
    ada.user_id,
    ep.id,
  );
  await assert.rejects(
    resendWebhookDelivery(database.db, tobi.user_id, delivery.id, now),
    {
      code: 'WEBHOOK_ENDPOINT_NOT_FOUND',
    },
  );
  const later = new Date(now.getTime() + HOUR);
  const resent = await resendWebhookDelivery(
    database.db,
    ada.user_id,
    delivery.id,
    later,
  );
  assert.equal(resent.status, 'pending');
  assert.equal(resent.attempts, 0);
  assert.equal(new Date(resent.nextAttemptAt).getTime(), later.getTime());
  const [again] = await claim(later);
  assert.equal(again.publicId, delivery.id);
  await updateWebhookEndpoint(database.db, ada.user_id, ep.id, {
    enabled: false,
  });
  await assert.rejects(
    resendWebhookDelivery(database.db, ada.user_id, delivery.id, later),
    {
      code: 'WEBHOOK_ENDPOINT_DISABLED',
    },
  );
  await deleteWebhookEndpoint(database.db, ada.user_id, ep.id);
  await assert.rejects(
    resendWebhookDelivery(database.db, ada.user_id, delivery.id, later),
    {
      code: 'WEBHOOK_ENDPOINT_DISABLED',
    },
  );
});

test('deliveries older than 30 days are purged; newer ones stay', async (t) => {
  const { database, ada, endpoint, testEvent } = await setup(t);
  const { endpoint: ep } = await endpoint();
  const now = new Date(Date.now() + MIN);
  await testEvent(now);
  await testEvent(new Date(now.getTime() + 1));
  await fanOutWebhookEvents(database.db, {
    webOrigin: WEB,
    modes: ['test'],
    now,
  });
  await database.pool.query(
    `UPDATE webhook_deliveries SET created_at = now() - interval '31 days'
     WHERE id = (SELECT id FROM webhook_deliveries ORDER BY created_at LIMIT 1)`,
  );
  assert.equal(
    await purgeWebhookDeliveries(database.db, new Date(Date.now() - 30 * DAY)),
    1,
  );
  assert.equal(
    (await listWebhookDeliveries(database.db, ada.user_id, ep.id)).length,
    1,
  );
});

test('the signing secrets a claim returns sign as receivers check: the new one first while rolling', async (t) => {
  const { database, ada, endpoint, testEvent, claim } = await setup(t);
  const { endpoint: ep, secret: old } = await endpoint();
  const now = new Date(Date.now() + MIN);
  const { secret: fresh } = await rollWebhookSecret(
    database.db,
    sealing,
    ada.user_id,
    ep.id,
    now,
  );
  await testEvent(now);
  await fanOutWebhookEvents(database.db, {
    webOrigin: WEB,
    modes: ['test'],
    now,
  });
  const [delivery] = await claim(now);
  assert.deepEqual(delivery.secrets, [fresh, old]);
  const v1 = createHmac('sha256', delivery.secrets[0])
    .update(`1.${delivery.body}`)
    .digest('hex');
  assert.match(v1, /^[0-9a-f]{64}$/);
  // After the overlap only the new one.
  await database.pool.query(
    `UPDATE webhook_deliveries SET next_attempt_at = $1`,
    [new Date(now.getTime() + DAY + MIN)],
  );
  const [later] = await claim(new Date(now.getTime() + DAY + MIN));
  assert.deepEqual(later.secrets, [fresh]);
});

test('a receiver answer with NUL bytes or broken text is stored cleaned, and the try is recorded', async (t) => {
  const { database, ada, endpoint, testEvent, claim } = await setup(t);
  const { endpoint: ep } = await endpoint();
  const now = new Date(Date.now() + MIN);
  await testEvent(now);
  await fanOutWebhookEvents(database.db, {
    webOrigin: WEB,
    modes: ['test'],
    now,
  });
  const [claimed] = await claim(now);
  const result = await recordWebhookAttempt(database.db, sealing, {
    deliveryUuid: claimed.uuid,
    outcome: {
      ok: false,
      statusCode: 500,
      error: 'http_status',
      response: 'bad\u0000answer\uD800!',
    },
    now,
  });
  assert.equal(result.status, 'pending');
  const [logged] = await listWebhookDeliveries(database.db, ada.user_id, ep.id);
  assert.equal(logged.attempts, 1);
  assert.equal(logged.lastResponse, 'badanswer�!');
});

test('an endpoint with weeks between failures is not turned off: only three days failing with no break counts', async (t) => {
  const { database, ada, endpoint, testEvent } = await setup(t);
  const { endpoint: ep } = await endpoint();
  const fail = {
    ok: false,
    statusCode: 503,
    error: 'http_status',
    response: null,
  };
  const failEveryTry = async (at) => {
    await testEvent(at);
    await fanOutWebhookEvents(database.db, {
      webOrigin: WEB,
      modes: ['test'],
      now: at,
    });
    const [{ id }] = await rows(
      database.pool,
      `SELECT id FROM webhook_deliveries WHERE status = 'pending' ORDER BY created_at DESC LIMIT 1`,
    );
    let when = at;
    let last;
    for (;;) {
      last = await recordWebhookAttempt(database.db, sealing, {
        deliveryUuid: id,
        outcome: fail,
        now: when,
      });
      if (last.status !== 'pending') return last;
      const [row] = await rows(
        database.pool,
        'SELECT next_attempt_at FROM webhook_deliveries WHERE id = $1',
        [id],
      );
      when = row.next_attempt_at;
    }
  };
  const start = new Date(Date.now() + MIN);
  // One event fails all nine tries (about 2.9 days): failing, not yet three days.
  assert.equal((await failEveryTry(start)).disabled, false);
  // Three weeks of nothing, then one more failure: a new failing spell, not three weeks of failing.
  const weeksLater = new Date(start.getTime() + 21 * DAY);
  await testEvent(weeksLater);
  await fanOutWebhookEvents(database.db, {
    webOrigin: WEB,
    modes: ['test'],
    now: weeksLater,
  });
  const [{ id }] = await rows(
    database.pool,
    `SELECT id FROM webhook_deliveries WHERE status = 'pending'`,
  );
  const once = await recordWebhookAttempt(database.db, sealing, {
    deliveryUuid: id,
    outcome: fail,
    now: weeksLater,
  });
  assert.equal(once.disabled, false);
  const [view] = await listWebhookEndpoints(database.db, ada.user_id, 'test');
  assert.equal(view.enabled, true);
  const [row] = await rows(
    database.pool,
    'SELECT failing_since FROM webhook_endpoints WHERE public_id = $1',
    [ep.id],
  );
  assert.equal(row.failing_since.getTime(), weeksLater.getTime());
});

test('resend leaves a delivery that is due or being sent as it is; one waiting for a later retry is due now', async (t) => {
  const { database, ada, endpoint, testEvent, claim } = await setup(t);
  const { endpoint: ep } = await endpoint();
  const now = new Date(Date.now() + MIN);
  await testEvent(now);
  await fanOutWebhookEvents(database.db, {
    webOrigin: WEB,
    modes: ['test'],
    now,
  });
  const state = async () =>
    (
      await rows(
        database.pool,
        'SELECT status, attempts, next_attempt_at, window_started_at FROM webhook_deliveries',
      )
    )[0];
  const [delivery] = await listWebhookDeliveries(
    database.db,
    ada.user_id,
    ep.id,
  );
  // Pending and due: nothing changes.
  const due = await state();
  const resentDue = await resendWebhookDelivery(
    database.db,
    ada.user_id,
    delivery.id,
    new Date(now.getTime() + 1_000),
  );
  assert.equal(resentDue.status, 'pending');
  assert.deepEqual(await state(), due);
  // Claimed (in flight, under its lease): nothing changes, so it can't be sent twice at once.
  const [claimed] = await claim(now);
  const leased = await state();
  await resendWebhookDelivery(
    database.db,
    ada.user_id,
    delivery.id,
    new Date(now.getTime() + 2_000),
  );
  assert.deepEqual(await state(), leased);
  // Failed six times, its next try 12 hours away: Resend makes it due now, tries from zero.
  let when = now;
  for (let i = 0; i < 6; i += 1) {
    await recordWebhookAttempt(database.db, sealing, {
      deliveryUuid: claimed.uuid,
      outcome: {
        ok: false,
        statusCode: 500,
        error: 'http_status',
        response: null,
      },
      now: when,
    });
    when = (await state()).next_attempt_at;
  }
  const waiting = await state();
  assert.equal(waiting.attempts, 6);
  const at = new Date(waiting.next_attempt_at.getTime() - 11 * HOUR);
  const resent = await resendWebhookDelivery(
    database.db,
    ada.user_id,
    delivery.id,
    at,
  );
  assert.equal(resent.attempts, 0);
  assert.equal(new Date(resent.nextAttemptAt).getTime(), at.getTime());
});

test('an endpoint is stamped made by the database clock, not the API host clock', async (t) => {
  const { database, endpoint } = await setup(t);
  // The API host's clock is a year behind.
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() - 365 * DAY });
  try {
    await endpoint();
  } finally {
    t.mock.timers.reset();
  }
  const [row] = await rows(
    database.pool,
    `SELECT abs(extract(epoch FROM now() - created_at)) AS skew FROM webhook_endpoints`,
  );
  assert.ok(Number(row.skew) < 60, String(row.skew));
});

test('a Resend never restarts the endpoint’s failing clock: only a success clears it', async (t) => {
  const { database, ada, endpoint, testEvent } = await setup(t);
  const { endpoint: ep } = await endpoint();
  const fail = {
    ok: false,
    statusCode: 503,
    error: 'http_status',
    response: null,
  };
  const start = new Date(Date.now() + MIN);
  await testEvent(start);
  await fanOutWebhookEvents(database.db, {
    webOrigin: WEB,
    modes: ['test'],
    now: start,
  });
  const [{ id, public_id: deliveryId }] = await rows(
    database.pool,
    'SELECT id, public_id FROM webhook_deliveries',
  );
  const record = (now) =>
    recordWebhookAttempt(database.db, sealing, {
      deliveryUuid: id,
      outcome: fail,
      now,
    });
  // Failing since `start`, tried again within a day each time.
  await record(start);
  await record(new Date(start.getTime() + 20 * HOUR));
  // As if it had run out of tries: Resend puts it back with tries from zero.
  await database.pool.query(
    `UPDATE webhook_deliveries SET status = 'failed', next_attempt_at = NULL WHERE id = $1`,
    [id],
  );
  const resentAt = new Date(start.getTime() + 40 * HOUR);
  const resent = await resendWebhookDelivery(
    database.db,
    ada.user_id,
    deliveryId,
    resentAt,
  );
  assert.equal(resent.attempts, 0);
  await record(resentAt);
  await record(new Date(start.getTime() + 60 * HOUR));
  const [clock] = await rows(
    database.pool,
    'SELECT failing_since FROM webhook_endpoints WHERE public_id = $1',
    [ep.id],
  );
  assert.equal(clock.failing_since.getTime(), start.getTime());
  // Three days after the first failure, the endpoint is turned off as usual.
  const off = await record(new Date(start.getTime() + 3 * DAY));
  assert.equal(off.disabled, true);
});

test('a test event is one ping to that test endpoint alone, never in the events table', async (t) => {
  const { database, ada, tobi, endpoint, claim } = await setup(t);
  const chosen = await endpoint({ events: ['tip.paid'] });
  const other = await endpoint();
  const now = new Date();
  const sent = await sendWebhookTestEvent(
    database.db,
    ada.user_id,
    chosen.endpoint.id,
    now,
  );
  assert.equal(sent.eventType, 'ping');
  assert.equal(sent.status, 'pending');
  assert.match(sent.eventId, /^evt_[0-9A-Za-z]{24}$/);
  const [stored] = await rows(
    database.pool,
    'SELECT body, endpoint_id FROM webhook_deliveries',
  );
  assert.deepEqual(JSON.parse(stored.body), {
    id: sent.eventId,
    object: 'event',
    type: 'ping',
    mode: 'test',
    created_at: now.toISOString(),
    data: { object: null },
  });
  // The same envelope as every event, its keys in the same order.
  assert.deepEqual(Object.keys(JSON.parse(stored.body)), [
    'object',
    'id',
    'mode',
    'type',
    'created_at',
    'data',
  ]);
  assert.equal(
    (await listWebhookDeliveries(database.db, ada.user_id, other.endpoint.id))
      .length,
    0,
  );
  assert.equal(await database.count('dev_test_events'), 0);
  const claimed = await claim(now);
  assert.equal(claimed.length, 1);
  // Live endpoints, turned-off ones and other people's are refused.
  const live = await endpoint({ mode: 'live' });
  await assert.rejects(
    sendWebhookTestEvent(database.db, ada.user_id, live.endpoint.id),
    (e) => e.code === 'WEBHOOK_TEST_ONLY',
  );
  await updateWebhookEndpoint(database.db, ada.user_id, other.endpoint.id, {
    enabled: false,
  });
  await assert.rejects(
    sendWebhookTestEvent(database.db, ada.user_id, other.endpoint.id),
    (e) => e.code === 'WEBHOOK_ENDPOINT_DISABLED',
  );
  await assert.rejects(
    sendWebhookTestEvent(database.db, tobi.user_id, chosen.endpoint.id),
    (e) => e.code === 'WEBHOOK_ENDPOINT_NOT_FOUND',
  );
});

test('a test ping is never retried, and an account sends at most 200 a UTC day', async (t) => {
  const { database, ada, endpoint, claim } = await setup(t);
  const chosen = await endpoint();
  const now = new Date('2026-12-18T10:00:00Z');
  await sendWebhookTestEvent(database.db, ada.user_id, chosen.endpoint.id, now);
  const [delivery] = await claim(now);
  const result = await recordWebhookAttempt(database.db, sealing, {
    deliveryUuid: delivery.uuid,
    outcome: {
      ok: false,
      statusCode: 500,
      error: 'http_status',
      response: 'oops',
    },
    now,
  });
  assert.equal(result.status, 'failed', 'one try only');
  const [row] = await rows(
    database.pool,
    'SELECT next_attempt_at FROM webhook_deliveries',
  );
  assert.equal(row.next_attempt_at, null);
  // 198 more today (any of the account's test endpoints, counted per account and UTC day).
  await database.pool.query(
    `UPDATE webhook_test_sends SET sends = sends + 198 WHERE user_id = $1`,
    [ada.user_id],
  );
  // Resending a ping counts too (re-review note): the 200th send, then nothing more today.
  const [ping] = await rows(
    database.pool,
    `SELECT public_id FROM webhook_deliveries WHERE event_type = 'ping'`,
  );
  await resendWebhookDelivery(database.db, ada.user_id, ping.public_id, now);
  const [{ sends }] = await rows(
    database.pool,
    'SELECT sends FROM webhook_test_sends WHERE user_id = $1',
    [ada.user_id],
  );
  assert.equal(sends, 200);
  await database.pool.query(
    `UPDATE webhook_deliveries SET status = 'failed', next_attempt_at = NULL WHERE public_id = $1`,
    [ping.public_id],
  );
  await assert.rejects(
    resendWebhookDelivery(database.db, ada.user_id, ping.public_id, now),
    (e) => e.code === 'WEBHOOK_TEST_LIMIT',
  );
  const other = await endpoint();
  await assert.rejects(
    sendWebhookTestEvent(database.db, ada.user_id, other.endpoint.id, now),
    (e) => e.code === 'WEBHOOK_TEST_LIMIT',
  );
  await sendWebhookTestEvent(
    database.db,
    ada.user_id,
    other.endpoint.id,
    new Date('2026-12-19T00:00:01Z'),
  );
});

test('the purge also deletes test-send counts older than two days', async (t) => {
  const { database, ada } = await setup(t);
  const day = (ago) =>
    new Date(Date.now() - ago * DAY).toISOString().slice(0, 10);
  await database.pool.query(
    `INSERT INTO webhook_test_sends (user_id, day, sends) VALUES ($1, $2, 5), ($1, $3, 7), ($1, $4, 9)`,
    [ada.user_id, day(3), day(2), day(0)],
  );
  await purgeWebhookDeliveries(database.db, new Date(Date.now() - 30 * DAY));
  const left = await rows(
    database.pool,
    `SELECT to_char(day, 'YYYY-MM-DD') AS day FROM webhook_test_sends ORDER BY day`,
  );
  assert.deepEqual(
    left.map((r) => r.day),
    [day(2), day(0)],
  );
});

// --- Full-object bodies (owner, 18 Dec 2026) ------------------------------------------------------
// Each delivery's body is rendered once, at fan-out, by the same view `GET /v1/events/{id}` uses (for
// a key without `tips.messages:read`), and stored: what is signed, sent and resent is those bytes.

/** A live tip on Ada's page, paid on the pretend partner's verified event, optionally via a checkout. */
async function livePaidTip(database, { checkout } = {}) {
  const now = new Date();
  const { quoteId } = await createQuote(database.db, {
    handle: 'ada',
    tipMinor: 500_000n,
    currency: 'NGN',
  });
  if (checkout)
    assert.equal(
      (await claimApiCheckout(database.db, checkout, quoteId, now)).claimed,
      true,
    );
  const intent = await createPaymentIntent(database.db, {
    quoteId,
    idempotencyKey: `intent-${quoteId}`,
    payerDisplayLabel: 'Bola',
    message: 'A private note',
  });
  const reference = `mock_pay_${quoteId}`;
  await markAttemptInitiated(database.db, {
    attemptId: intent.attemptId,
    provider: 'mock',
    providerReference: reference,
  });
  await recordProviderEvent(database.db, {
    provider: 'mock',
    providerEventId: `evt_${quoteId}`,
    eventType: 'payment.succeeded',
    attemptId: intent.attemptId,
    providerReference: reference,
    amountMinor: 500_000n,
    currency: 'NGN',
    providerFeeMinor: 10_000n,
    signatureVerified: true,
    payload: {},
  });
  return intent.tipId;
}

async function livePayout(database, tipId, outcome) {
  const payout = await createPayout(database.db, {
    profileId: ADA,
    tipIds: [tipId],
    idempotencyKey: `payout-${tipId}`,
  });
  await recordPayoutOutcome(database.db, {
    payoutId: payout.payoutId,
    provider: 'mock',
    providerEventId: `po-${tipId}`,
    providerReference: `out-${payout.payoutId}`,
    outcome,
    signatureVerified: true,
    payload: {},
  });
}

/** Each stored body, by its event id. */
const storedBodies = async (database) =>
  new Map(
    (
      await rows(
        database.pool,
        'SELECT event_id, event_type, body FROM webhook_deliveries',
      )
    ).map((row) => [row.event_id, row]),
  );

test('every live type: the body is the GET /v1/events view, parses as an event, and has no message, email or phone', async (t) => {
  const { database, ada, keys, endpoint } = await setup(t);
  await endpoint({ mode: 'live' });
  const page = await apiCheckoutPage(database.db, ada.user_id, 'ada');
  const viaCheckout = await createApiCheckout(database.db, {
    userId: ada.user_id,
    keyUuid: keys.live.uuid,
    profileId: page.profileId,
    amountMinor: 500_000n,
    supporterName: 'Bola',
    message: 'A private note',
    returnUrl: null,
    metadata: { order: '42' },
    now: new Date(),
  });
  const tipped = await livePaidTip(database, {
    checkout: viaCheckout.publicId,
  });
  const second = await livePaidTip(database);
  const third = await livePaidTip(database);
  await livePayout(database, second, 'paid');
  await livePayout(database, third, 'failed');
  // Refunds and chargebacks record their events where their reversals post; the event alone is
  // enough here, as the body is the tip as it stands.
  await database.db.transaction(async (tx) => {
    await recordTipEvent(tx, { tipId: tipped, type: 'tip.refunded' });
    await recordTipEvent(tx, { tipId: second, type: 'tip.reversed' });
  });
  const expired = await createApiCheckout(database.db, {
    userId: ada.user_id,
    keyUuid: keys.live.uuid,
    profileId: page.profileId,
    amountMinor: 500_000n,
    supporterName: 'Bola',
    message: 'A private note',
    returnUrl: null,
    metadata: {},
    now: new Date(Date.now() - 2 * HOUR),
  });
  await expireApiCheckouts(database.db, new Date(), {
    publicId: expired.publicId,
  });

  await fanOutWebhookEvents(database.db, {
    webOrigin: WEB,
    modes: ['live'],
    now: new Date(Date.now() + MIN),
  });
  const page1 = await listApiEvents(database.db, ada.user_id, {
    types: ALL_TYPES,
    since: new Date(Date.now() - DAY),
    limit: 100,
  });
  const views = await renderLiveEvents(database.db, ada.user_id, page1.items, {
    withMessages: false,
    webOrigin: WEB,
  });
  // The tips do have a message: a key with `tips.messages:read` reads it; a body never carries it.
  const withNotes = await renderLiveEvents(
    database.db,
    ada.user_id,
    page1.items,
    { withMessages: true, webOrigin: WEB },
  );
  assert.match(JSON.stringify(withNotes), /A private note/);
  const stored = await storedBodies(database);
  assert.deepEqual(
    [...new Set(page1.items.map((e) => e.type))].sort(),
    [...ALL_TYPES].sort(),
  );
  assert.equal(stored.size, page1.items.length);
  for (const [index, view] of views.entries()) {
    const event = page1.items[index];
    const { body } = stored.get(event.publicId);
    assert.ok(view, event.type);
    assert.equal(body, JSON.stringify(view), event.type);
    const parsed = publicApiEventSchema.parse(JSON.parse(body));
    assert.equal(parsed.type, event.type);
    assert.equal(parsed.data.object.id, event.objectId);
    assert.doesNotMatch(body, LEAKS, event.type);
    assert.doesNotMatch(body, UUID, event.type);
  }
  const payoutPaid = JSON.parse(
    [...stored.values()].find((d) => d.event_type === 'payout.paid').body,
  );
  assert.equal(payoutPaid.data.object.status, 'paid');
  const checkoutPaid = JSON.parse(
    [...stored.values()].find((d) => d.event_type === 'checkout.paid').body,
  );
  assert.equal(checkoutPaid.data.object.message, null);
  assert.equal(checkoutPaid.data.object.metadata.order, '42');
  assert.equal(
    checkoutPaid.data.object.url,
    `${WEB}/checkout/${viaCheckout.publicId}`,
  );
});

test('every test type: the body is the GET /v1/events view and has no message', async (t) => {
  const { database, ada, keys, endpoint } = await setup(t);
  await endpoint();
  const page = await testCheckoutPage(database.db, ada.user_id, 'ada');
  const now = new Date();
  const paid = await createTestCheckout(database.db, {
    userId: ada.user_id,
    keyUuid: keys.test.uuid,
    profileId: page.profileId,
    amountMinor: 500_000n,
    supporterName: 'Bola',
    message: 'A private note',
    returnUrl: null,
    metadata: {},
    now,
  });
  await decideTestCheckout(database.db, paid.publicId, 'pay', now);
  const expired = await createTestCheckout(database.db, {
    userId: ada.user_id,
    keyUuid: keys.test.uuid,
    profileId: page.profileId,
    amountMinor: 500_000n,
    supporterName: 'Bola',
    message: 'A private note',
    returnUrl: null,
    metadata: {},
    now: new Date(now.getTime() - 2 * HOUR),
  });
  await expireTestCheckouts(database.db, now, { publicId: expired.publicId });
  await fanOutWebhookEvents(database.db, {
    webOrigin: WEB,
    modes: ['test'],
    now: new Date(now.getTime() + MIN),
  });
  const events = await listTestEvents(database.db, ada.user_id, {
    types: ALL_TYPES,
    since: new Date(now.getTime() - DAY),
    limit: 100,
  });
  const views = await renderTestEvents(database.db, ada.user_id, events.items, {
    withMessages: false,
    webOrigin: WEB,
  });
  const stored = await storedBodies(database);
  assert.deepEqual(events.items.map((e) => e.type).sort(), [
    'checkout.expired',
    'checkout.paid',
    'tip.paid',
  ]);
  assert.equal(stored.size, 3);
  for (const [index, view] of views.entries()) {
    const event = events.items[index];
    const { body } = stored.get(event.publicId);
    assert.equal(body, JSON.stringify(view), event.type);
    const parsed = publicApiEventSchema.parse(JSON.parse(body));
    assert.equal(parsed.mode, 'test');
    assert.equal(parsed.data.object.id, event.objectId);
    assert.doesNotMatch(body, LEAKS, event.type);
  }
});

test('an event whose object is gone at fan-out gets no delivery, is named in the result, and is not tried again', async (t) => {
  const { database, ada, endpoint, testEvent } = await setup(t);
  const { endpoint: ep } = await endpoint();
  const at = new Date(Date.now() + MIN);
  const gone = await testEvent(at);
  const kept = await testEvent(at);
  const [goneEvent] = await rows(
    database.pool,
    'SELECT public_id FROM dev_test_events WHERE object_id = $1',
    [gone.publicId],
  );
  // The event names an object that can no longer be read (deleting the checkout would take its
  // event with it).
  await database.pool.query(
    `UPDATE dev_test_events SET object_id = 'chk_gonegonegonegonegonegone' WHERE object_id = $1`,
    [gone.publicId],
  );
  const done = await fanOutWebhookEvents(database.db, {
    webOrigin: WEB,
    modes: ['test'],
    now: at,
  });
  assert.deepEqual(done, {
    events: 2,
    deliveries: 1,
    missing: [goneEvent.public_id],
  });
  const log = await listWebhookDeliveries(database.db, ada.user_id, ep.id);
  assert.equal(log.length, 1);
  const [stored] = await rows(
    database.pool,
    'SELECT body FROM webhook_deliveries',
  );
  assert.equal(JSON.parse(stored.body).data.object.id, kept.publicId);
  // Fanned out all the same: the next run doesn't look at it again.
  assert.deepEqual(
    await fanOutWebhookEvents(database.db, {
      webOrigin: WEB,
      modes: ['test'],
      now: at,
    }),
    { events: 0, deliveries: 0, missing: [] },
  );
});

test('the body is fixed at fan-out: a later change to the object, a retry and a Resend all send the stored bytes', async (t) => {
  const { database, ada, endpoint, testEvent, claim } = await setup(t);
  const { endpoint: ep } = await endpoint();
  const now = new Date(Date.now() + MIN);
  const checkout = await testEvent(now);
  await fanOutWebhookEvents(database.db, {
    webOrigin: WEB,
    modes: ['test'],
    now,
  });
  const [{ body: stored }] = await rows(
    database.pool,
    'SELECT body FROM webhook_deliveries',
  );
  await database.pool.query(
    `UPDATE dev_test_checkouts SET metadata = '{"changed":"yes"}' WHERE public_id = $1`,
    [checkout.publicId],
  );
  const [first] = await claim(now);
  assert.equal(first.body, stored);
  await recordWebhookAttempt(database.db, sealing, {
    deliveryUuid: first.uuid,
    outcome: { ok: true, statusCode: 200, error: null, response: 'ok' },
    now,
  });
  const [logged] = await listWebhookDeliveries(database.db, ada.user_id, ep.id);
  await resendWebhookDelivery(
    database.db,
    ada.user_id,
    logged.id,
    new Date(now.getTime() + HOUR),
  );
  const [again] = await claim(new Date(now.getTime() + HOUR));
  assert.equal(again.body, stored);
  assert.doesNotMatch(again.body, /changed/);
});
