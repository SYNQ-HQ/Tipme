import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { openTestDatabase } from '../../packages/database/dist/test-support.js';
import {
  apiCheckoutPage,
  createApiCheckout,
  createApiKey,
  createPaymentIntent,
  createQuote,
  DEMO_PROFILES,
  findApiCheckout,
  findApiKeyByHash,
  hashApiKey,
  seedDemoProfiles,
} from '../../packages/database/dist/index.js';
import { setSwitch, startStack, WEB } from './helpers.mjs';

// Review of #526: two Pay presses on one hosted checkout must never make two tips. Press A claims a
// quote and its intent then fails before anything is written (an address cap, a database error),
// while press B, which read the checkout as paying with A's quote, is inside the intent step. Without
// Pay serialised per checkout, A gives the claim back before B writes its intent, and a later press
// claims a second quote: two payable tips, the checkout tracking only one. The checkout service here
// is a stand-in that forces exactly that order; the quotes and intents are the real operations.

const [ADA] = DEMO_PROFILES;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

let database;
let stack;
let controllerFor;
let make;
before(async () => {
  database = await openTestDatabase();
  await database.reset();
  await seedDemoProfiles(database.db);
  stack = await startStack({
    databaseUrl: database.url,
    apiEnv: { WEB_ORIGIN: WEB },
  });
  await setSwitch(database.pool, 'developer_api', true);
  const { key } = await createApiKey(database.db, {
    userId: ADA.userId,
    name: 'Shop',
    mode: 'live',
    kind: 'secret',
    scopes: ['checkouts:write'],
    returnUrls: [],
  });
  const keyUuid = (await findApiKeyByHash(database.db, hashApiKey(key))).uuid;
  const page = await apiCheckoutPage(database.db, ADA.userId, 'ada');
  make = () =>
    createApiCheckout(database.db, {
      userId: ADA.userId,
      keyUuid,
      profileId: page.profileId,
      amountMinor: 500_000n,
      supporterName: null,
      message: null,
      returnUrl: null,
      metadata: {},
      now: new Date(),
    });
  const { HostedCheckoutController } =
    await import('../../apps/api/dist/api-checkout/hosted-checkout.controller.js');
  const { DatabaseProvider } =
    await import('../../apps/api/dist/infra/database.js');
  const { REDIS } = await import('../../apps/api/dist/infra/infra.module.js');
  const { API_CONFIG } = await import('../../apps/api/dist/config.js');
  controllerFor = (checkout) =>
    new HostedCheckoutController(
      stack.app.get(DatabaseProvider),
      checkout,
      stack.app.get(REDIS),
      stack.app.get(API_CONFIG),
    );
});
after(async () => {
  await stack.stop();
  await database.close();
});

/** A stand-in for the checkout service: real quotes; the first intent fails, later ones are real. */
function racingCheckout() {
  let calls = 0;
  let firstSettled;
  const firstDone = new Promise((resolve) => (firstSettled = resolve));
  return {
    async quote(request) {
      const quote = await createQuote(database.db, {
        handle: request.handle,
        tipMinor: BigInt(request.amountMinor),
        currency: 'NGN',
      });
      return {
        quoteId: quote.quoteId,
        tipMinor: quote.breakdown.tipMinor.toString(),
        payerTotalMinor: quote.breakdown.payerTotalMinor.toString(),
      };
    },
    async createIntent(request, idempotencyKey) {
      calls += 1;
      if (calls === 1) {
        // Press A: still working when B arrives, then refused before anything is written.
        await sleep(150);
        firstSettled();
        throw new Error('refused before any intent was written');
      }
      // Press B (and later ones): writes its intent only after A has failed and had its chance to
      // give the claim back.
      await firstDone;
      await sleep(100);
      const intent = await createPaymentIntent(database.db, {
        quoteId: request.quoteId,
        idempotencyKey,
      });
      return {
        tipId: intent.tipId,
        statusToken: 'token',
        checkoutUrl: `${WEB}/mock-checkout/x`,
      };
    },
  };
}

const intentsFor = async (publicId, since) =>
  Number(
    (
      await database.pool.query(
        `SELECT count(*)::int AS n FROM payment_intents i
           JOIN tip_quotes q ON q.id = i.quote_id
          WHERE q.created_at >= $1`,
        [since],
      )
    ).rows[0].n,
  );

test('two presses racing a failed press still make one tip for the checkout', async () => {
  const checkout = await make();
  const started = new Date();
  const controller = controllerFor(racingCheckout());
  const request = { ip: '127.0.0.1' };
  const pressA = controller.pay(checkout.publicId, request);
  await sleep(50);
  const pressB = controller.pay(checkout.publicId, request);
  const [a, b] = await Promise.allSettled([pressA, pressB]);
  assert.equal(a.status, 'rejected');
  // A later press (the supporter tries again).
  const pressC = await controller
    .pay(checkout.publicId, request)
    .catch((error) => error);
  assert.equal(await intentsFor(checkout.publicId, started), 1);
  const record = await findApiCheckout(database.db, checkout.publicId);
  assert.equal(record.status, 'paying');
  // Whatever answered, it was the checkout's one tip.
  const tips = [b, { status: 'fulfilled', value: pressC }]
    .filter((r) => r.status === 'fulfilled' && r.value?.data)
    .map((r) => r.value.data.tipId);
  assert.ok(tips.length > 0);
  assert.equal(new Set(tips).size, 1);
});

test('a quote that doesn’t match the checkout’s amount is refused before any claim', async () => {
  const checkout = await make();
  const controller = controllerFor({
    async quote() {
      const quote = await createQuote(database.db, {
        handle: 'ada',
        tipMinor: 600_000n,
        currency: 'NGN',
      });
      return {
        quoteId: quote.quoteId,
        tipMinor: '600000',
        payerTotalMinor: '600000',
      };
    },
    async createIntent() {
      throw new Error('never reached');
    },
  });
  await assert.rejects(controller.pay(checkout.publicId, { ip: '127.0.0.1' }), {
    code: 'TIP_NOT_PAYABLE',
  });
  assert.equal(
    (await findApiCheckout(database.db, checkout.publicId)).status,
    'pending',
  );
});

test('a revoked key’s checkouts take no Pay', async () => {
  const checkout = await make();
  await database.pool.query(
    'UPDATE api_keys SET revoked_at = now() WHERE id = $1',
    [checkout.keyUuid],
  );
  const response = await fetch(
    `${stack.api}/v1/hosted-checkouts/${checkout.publicId}/pay`,
    { method: 'POST', headers: { origin: WEB } },
  );
  assert.equal(response.status, 409);
  assert.equal((await response.json()).error.code, 'TIPPING_NOT_OPEN');
  assert.equal(
    (await findApiCheckout(database.db, checkout.publicId)).status,
    'pending',
  );
});
