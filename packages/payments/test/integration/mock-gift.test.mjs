import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, test } from 'node:test';
import { Redis } from 'ioredis';
import { createMockProvider } from '../../dist/index.js';

// TipMe Giving, Task 18: the pretend provider's gift checkout. One `mock_gift_<uuid>` per gift
// however often it is asked (as a partner's idempotency key would), read back like any payment, and
// it keeps the methods the server chose so the pretend checkout offers only those.

const redis = new Redis(process.env.REDIS_URL ?? 'redis://127.0.0.1:6379');
after(() => redis.quit());
const provider = () =>
  createMockProvider({
    redis,
    secret: 'test-secret-that-is-at-least-32-chars!!',
    prefix: `t-${randomUUID().slice(0, 8)}`,
  });
const start = (mock, giftId, extra = {}) =>
  mock.initializeGiftCheckout({
    giftId,
    amountMinor: 500_000n,
    currency: 'NGN',
    paymentMethods: ['bank_transfer'],
    successUrl: 'http://localhost:3000/gift/x',
    cancelUrl: 'http://localhost:3000/gift/x',
    idempotencyKey: `tipme-gift-${giftId}`,
    ...extra,
  });

test('two starts for one gift return one mock_gift_ reference, read back as pending', async () => {
  const mock = provider();
  const giftId = randomUUID();
  const [first, second] = await Promise.all([
    start(mock, giftId),
    start(mock, giftId),
  ]);
  assert.match(first.providerReference, /^mock_gift_[0-9a-f-]{36}$/);
  assert.equal(second.providerReference, first.providerReference);
  assert.equal(first.checkoutUrl, `/mock-checkout/${first.providerReference}`);
  assert.ok(first.expiresAt.getTime() > Date.now());
  const read = await mock.verifyTransaction(first.providerReference);
  assert.equal(read.status, 'pending');
  assert.equal(read.amountMinor, 500_000n);
  assert.equal(read.currency, 'NGN');
  // Another gift gets its own reference.
  const other = await start(mock, randomUUID());
  assert.notEqual(other.providerReference, first.providerReference);
});

test('the methods the server chose are kept with the payment; settled, it reads succeeded', async () => {
  const mock = provider();
  const { providerReference } = await start(mock, randomUUID());
  assert.deepEqual(await mock.giftCheckoutMethods(providerReference), [
    'bank_transfer',
  ]);
  const card = await start(mock, randomUUID(), {
    paymentMethods: ['bank_transfer', 'card'],
  });
  assert.deepEqual(await mock.giftCheckoutMethods(card.providerReference), [
    'bank_transfer',
    'card',
  ]);
  assert.equal(await mock.giftCheckoutMethods('mock_gift_nope'), null);
  await mock.chooseScenario(providerReference, 'succeed');
  await mock.markMethod(providerReference, 'NGN_BANK_TRANSFER');
  await mock.settle(providerReference);
  const read = await mock.verifyTransaction(providerReference);
  assert.equal(read.status, 'succeeded');
  assert.equal(read.method, 'NGN_BANK_TRANSFER');
});

test('an empty, unknown or repeated method list is refused', async () => {
  const mock = provider();
  for (const paymentMethods of [[], ['cash'], ['card', 'card']])
    await assert.rejects(
      start(mock, randomUUID(), { paymentMethods }),
      /payment methods/,
      JSON.stringify(paymentMethods),
    );
});

// Phase 2 slice 1 (Task 6): You collect gifts start on TipMe's own pretend account.
const collectStart = (mock, attemptId, extra = {}) =>
  mock.initializeCollectCheckout({
    attemptId,
    amountMinor: 600_000n,
    currency: 'NGN',
    successUrl: 'http://localhost:3000/gift/x',
    cancelUrl: 'http://localhost:3000/gift/x',
    idempotencyKey: `tipme-gift-${attemptId}`,
    ...extra,
  });

test("a collect checkout keeps the gift's methods", async () => {
  const mock = provider();
  const giftId = randomUUID();
  const first = await collectStart(mock, giftId, {
    paymentMethods: ['bank_transfer', 'card'],
  });
  assert.match(
    first.providerReference,
    /^platform:mock_collect_[0-9a-f-]{36}$/,
  );
  assert.deepEqual(await mock.giftCheckoutMethods(first.providerReference), [
    'bank_transfer',
    'card',
  ]);
  // The same attempt twice gives the same reference.
  const again = await collectStart(mock, giftId, {
    paymentMethods: ['bank_transfer', 'card'],
  });
  assert.equal(again.providerReference, first.providerReference);
  for (const paymentMethods of [[], ['cash'], ['card', 'card']])
    await assert.rejects(
      collectStart(mock, randomUUID(), { paymentMethods }),
      /payment methods/,
    );
});

test("a tip's collect checkout, with no methods given, still verifies as card", async () => {
  const mock = provider();
  const { providerReference } = await collectStart(mock, randomUUID());
  assert.equal(await mock.giftCheckoutMethods(providerReference), null);
  await mock.chooseScenario(providerReference, 'succeed');
  await mock.settle(providerReference);
  const read = await mock.verifyTransaction(providerReference);
  assert.equal(read.status, 'succeeded');
  assert.equal(read.method, 'NGN_CARD');
});

test("a gift checkout on an organisation's account reads back TipMe's platform fee", async () => {
  const mock = provider();
  const withFee = await start(mock, randomUUID(), {
    accountReference: 'mock_acct_0b9f3c1e-0000-4000-8000-000000000001',
    platformFeeMinor: 30_000n,
  });
  const read = await mock.verifyTransaction(withFee.providerReference);
  assert.equal(read.platformFeeMinor, 30_000n);
  // Without them (phase 1) there is no platformFeeMinor key at all.
  const plain = await start(mock, randomUUID());
  const plainRead = await mock.verifyTransaction(plain.providerReference);
  assert.equal('platformFeeMinor' in plainRead, false);
});
