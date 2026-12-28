import assert from 'node:assert/strict';
import { test } from 'node:test';
import { publicApiEventSchema } from '@tipme/contracts';
import {
  appEventScope,
  claimDueWebhookDeliveries,
  createPaymentIntent,
  createQuote,
  failAppDeliveries,
  markAttemptInitiated,
  recordPayoutOutcome,
  recordProviderEvent,
  createApiKey,
  createOAuthApp,
  createTestCheckout,
  createWebhookEndpoint,
  decideTestCheckout,
  fanOutWebhookEvents,
  findApiKeyByHash,
  findAppByClientId,
  hashApiKey,
  mailSealing,
  revokeGrant,
  startGrant,
  testCheckoutPage,
} from '../../dist/index.js';
import { createPayout } from '../../dist/test-support.js';
import { ADA, TOBI, useDatabase } from './helpers.mjs';
import { appInput } from './oauth-helpers.mjs';

// Public API step 8, Task 8: app webhooks follow the grant's scopes (decision 16, Review Focus 4).
// An app's endpoint gets an event only if its grant's token could read it; a checkout's events only
// if that grant made the checkout. The owner's own endpoints get what they always got.

const sealing = mailSealing(Buffer.alloc(32, 7));
const WEB = 'https://usetipme.xyz';
const MIN = 60_000;
const rows = async (pool, text, values = []) =>
  (await pool.query(text, values)).rows;
const userOf = async (pool, profileId) =>
  (
    await rows(pool, 'SELECT user_id FROM profiles WHERE id = $1', [profileId])
  )[0].user_id;

async function setup(
  t,
  scopes = ['pages:read', 'tips:read', 'checkouts:write'],
) {
  const database = await useDatabase(t);
  await database.fresh();
  const ada = await userOf(database.pool, ADA);
  const tobi = await userOf(database.pool, TOBI);
  const past = new Date(Date.now() - 10 * MIN);
  // Tobi makes the app; Ada connects it in test mode.
  const made = await createOAuthApp(database.db, sealing, {
    ownerUserId: tobi,
    input: appInput({
      scopes: ['pages:read', 'tips:read', 'checkouts:write', 'payouts:read'],
      webhookUrlTest: 'https://books.example.com/test-hooks',
    }),
    now: past,
  });
  const app = await findAppByClientId(database.db, made.app.clientId);
  const grant = await startGrant(database.db, {
    app,
    userId: ada,
    mode: 'test',
    scopes,
    now: past,
  });
  const { key } = await createApiKey(database.db, {
    userId: ada,
    name: 'Ada server',
    mode: 'test',
    kind: 'secret',
    scopes: ['checkouts:write'],
  });
  const apiKey = await findApiKeyByHash(database.db, hashApiKey(key));
  const page = await testCheckoutPage(database.db, ada, 'ada');
  /** A paid test checkout (checkout.paid and tip.paid), made by the key or by the grant. */
  const paid = async ({ byGrant = false } = {}) => {
    const now = new Date();
    const checkout = await createTestCheckout(database.db, {
      userId: ada,
      keyUuid: byGrant ? null : apiKey.uuid,
      grantUuid: byGrant ? grant.uuid : undefined,
      profileId: page.profileId,
      amountMinor: 500_000n,
      supporterName: 'Bola',
      message: 'A private note',
      returnUrl: null,
      metadata: {},
      now,
    });
    await decideTestCheckout(database.db, checkout.publicId, 'pay', now);
    return checkout;
  };
  const fanOut = () =>
    fanOutWebhookEvents(database.db, { webOrigin: WEB, modes: ['test'] });
  const appDeliveries = () =>
    rows(
      database.pool,
      `SELECT d.event_type, d.body FROM webhook_deliveries d
         JOIN webhook_endpoints e ON e.id = d.endpoint_id
        WHERE e.app_id IS NOT NULL ORDER BY d.event_type`,
    );
  return { database, ada, tobi, app, grant, paid, fanOut, appDeliveries };
}

test('the scope each event type needs', () => {
  assert.equal(appEventScope('tip.paid'), 'tips:read');
  assert.equal(appEventScope('tip.refunded'), 'tips:read');
  assert.equal(appEventScope('payout.paid'), 'payouts:read');
  assert.equal(appEventScope('payout.failed'), 'payouts:read');
  assert.equal(appEventScope('checkout.paid'), 'checkouts:write');
  assert.equal(appEventScope('checkout.expired'), 'checkouts:write');
  assert.equal(appEventScope('app.authorization.revoked'), null);
});

test('a tip goes to the app with tips:read: no message, the account named', async (t) => {
  const { database, ada, paid, fanOut, appDeliveries } = await setup(t);
  // The owner's own endpoint, to prove it still gets exactly its body.
  await createWebhookEndpoint(database.db, sealing, {
    userId: ada,
    mode: 'test',
    url: 'https://hooks.example.com/tipme',
    events: ['*'],
  });
  await paid();
  await fanOut();
  const delivered = await appDeliveries();
  // The key made the checkout: only the tip goes to the app, not the checkout's event.
  assert.deepEqual(
    delivered.map((d) => d.event_type),
    ['tip.paid'],
  );
  const body = JSON.parse(delivered[0].body);
  assert.ok(publicApiEventSchema.safeParse(body).success);
  assert.match(body.account, /^acct_[0-9A-Za-z]{24}$/);
  assert.equal(body.data.object.supporter_name, 'Bola');
  assert.doesNotMatch(delivered[0].body, /private note/i);
  const own = await rows(
    database.pool,
    `SELECT d.event_type, d.body FROM webhook_deliveries d
       JOIN webhook_endpoints e ON e.id = d.endpoint_id
      WHERE e.app_id IS NULL ORDER BY d.event_type`,
  );
  assert.deepEqual(
    own.map((d) => d.event_type),
    ['checkout.paid', 'tip.paid'],
  );
  const ownTip = JSON.parse(own[1].body);
  assert.equal('account' in ownTip, false);
  const { account: _account, ...appTip } = body;
  assert.deepEqual(appTip, ownTip);
});

test('without tips:read the app gets no tip', async (t) => {
  const { paid, fanOut, appDeliveries } = await setup(t, ['pages:read']);
  await paid();
  await fanOut();
  assert.deepEqual(await appDeliveries(), []);
});

test("a checkout's events go to the app only when its grant made it", async (t) => {
  const { paid, fanOut, appDeliveries } = await setup(t, ['checkouts:write']);
  await paid({ byGrant: true });
  await fanOut();
  assert.deepEqual(
    (await appDeliveries()).map((d) => d.event_type),
    ['checkout.paid'],
  );
});

test('a revoked grant gets nothing after the revoke', async (t) => {
  const { database, grant, paid, fanOut, appDeliveries } = await setup(t);
  await revokeGrant(database.db, { grantUuid: grant.uuid, reason: 'user' });
  await paid();
  await fanOut();
  // Only the revoked notice (queued at the revoke), never the tip.
  assert.deepEqual(
    (await appDeliveries()).map((d) => d.event_type),
    ['app.authorization.revoked'],
  );
});

// Fix round 1 (review of #558).

test('I-2: with apps off, fan-out sends apps nothing, the claim skips their deliveries, and queued ones fail', async (t) => {
  const { database, ada, grant, paid, appDeliveries } = await setup(t);
  // One already queued to the app (as a revoke would queue it), and one to the owner's own endpoint.
  await revokeGrant(database.db, { grantUuid: grant.uuid, reason: 'user' });
  await createWebhookEndpoint(database.db, sealing, {
    userId: ada,
    mode: 'test',
    url: 'https://hooks.example.com/tipme',
    events: ['*'],
  });
  const app2 = await startGrant(database.db, {
    app: await findAppByClientId(
      database.db,
      (await rows(database.pool, 'SELECT client_id FROM oauth_apps LIMIT 1'))[0]
        .client_id,
    ),
    userId: ada,
    mode: 'test',
    scopes: ['tips:read'],
    now: new Date(Date.now() - 5 * MIN),
  });
  void app2;
  await paid();
  await fanOutWebhookEvents(database.db, {
    webOrigin: WEB,
    modes: ['test'],
    apps: false,
  });
  assert.deepEqual(
    (await appDeliveries()).map((d) => d.event_type),
    ['app.authorization.revoked'],
    'no new app delivery while apps are off',
  );
  const claimed = await claimDueWebhookDeliveries(database.db, sealing, {
    modes: ['test'],
    apps: false,
  });
  assert.ok(claimed.length >= 1, 'the owner’s own still go');
  assert.ok(
    claimed.every((d) => !d.url.startsWith('https://books.example.com')),
    'no app delivery is claimed while off',
  );
  assert.equal(await failAppDeliveries(database.db), 1);
  const [failed] = await rows(
    database.pool,
    `SELECT status, last_error FROM webhook_deliveries WHERE event_type = 'app.authorization.revoked'`,
  );
  assert.deepEqual(failed, {
    status: 'failed',
    last_error: 'endpoint_disabled',
  });
});

/** A live tip on Ada's page, paid on the pretend partner's verified event. */
async function livePaidTip(database) {
  const { quoteId } = await createQuote(database.db, {
    handle: 'ada',
    tipMinor: 500_000n,
    currency: 'NGN',
  });
  const intent = await createPaymentIntent(database.db, {
    quoteId,
    idempotencyKey: `intent-${quoteId}`,
    payerDisplayLabel: 'Bola',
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

for (const [scopes, expected] of [
  [['payouts:read'], ['payout.paid']],
  [['tips:read'], ['tip.paid']],
])
  test(`M-12: live payouts go to the app only with payouts:read (${scopes})`, async (t) => {
    const database = await useDatabase(t);
    await database.fresh();
    const ada = await userOf(database.pool, ADA);
    const past = new Date(Date.now() - 10 * MIN);
    // Ada's own app on her own live account (allowed unreviewed, decision 3).
    const made = await createOAuthApp(database.db, sealing, {
      ownerUserId: ada,
      input: appInput({
        scopes: ['tips:read', 'payouts:read'],
        webhookUrlLive: 'https://books.example.com/hooks',
      }),
      now: past,
    });
    await startGrant(database.db, {
      app: await findAppByClientId(database.db, made.app.clientId),
      userId: ada,
      mode: 'live',
      scopes,
      now: past,
    });
    const tipId = await livePaidTip(database);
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
      outcome: 'paid',
      signatureVerified: true,
      payload: {},
    });
    await fanOutWebhookEvents(database.db, { webOrigin: WEB, modes: ['live'] });
    const delivered = await rows(
      database.pool,
      `SELECT d.event_type FROM webhook_deliveries d JOIN webhook_endpoints e ON e.id = d.endpoint_id
       WHERE e.app_id IS NOT NULL ORDER BY d.event_type`,
    );
    assert.deepEqual(
      delivered.map((d) => d.event_type),
      expected,
    );
  });
