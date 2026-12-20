import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  CHECKOUT_TTL_MS,
  FEATURE_SWITCH_CATALOGUE,
  PUBLIC_API_ERRORS,
  PUBLIC_CHECKOUT_STATUSES,
  publicApiCheckoutSchema,
  publicApiCreateCheckoutSchema,
  returnUrlProblem,
} from '../dist/index.js';

// Public developer API, step 2 (test mode): the switch, the new codes, checkout shapes and the return
// URL rule (spec 2026-12-16-public-api-design, "Test and live isolation", "Checkouts").

test('developer_test_mode is off by default, not money, and has no variable', () => {
  const entry = FEATURE_SWITCH_CATALOGUE.developer_test_mode;
  assert.equal(entry.default, false);
  assert.equal(entry.money, false);
  assert.equal(entry.env, null);
  assert.match(FEATURE_SWITCH_CATALOGUE.developer_api.description, /live/i);
});

test('the test mode error codes have their statuses and name no partner', () => {
  const expected = {
    IDEMPOTENCY_KEY_REQUIRED: 400,
    RETURN_URL_NOT_ALLOWED: 400,
    AMOUNT_BELOW_MINIMUM: 400,
    IDEMPOTENCY_CONFLICT: 409,
    TOO_MANY_OPEN_CHECKOUTS: 429,
  };
  for (const [code, status] of Object.entries(expected)) {
    assert.equal(PUBLIC_API_ERRORS[code].status, status, code);
    assert.ok(PUBLIC_API_ERRORS[code].message.length > 10);
    assert.doesNotMatch(PUBLIC_API_ERRORS[code].message, /bachs/i);
  }
});

test('a pending checkout lasts 60 minutes; statuses are the spec’s five', () => {
  assert.equal(CHECKOUT_TTL_MS, 60 * 60 * 1000);
  assert.deepEqual(
    [...PUBLIC_CHECKOUT_STATUSES],
    ['pending', 'paying', 'paid', 'failed', 'expired'],
  );
});

test('return URLs: https only, localhost only on test keys, no user info or fragment', () => {
  assert.equal(returnUrlProblem('https://shop.example.com/done', 'live'), null);
  assert.equal(
    returnUrlProblem('https://shop.example.com/done?x=1', 'test'),
    null,
  );
  assert.equal(returnUrlProblem('http://localhost:3000/back', 'test'), null);
  assert.equal(returnUrlProblem('http://127.0.0.1:8080/back', 'test'), null);
  assert.ok(returnUrlProblem('http://localhost:3000/back', 'live'));
  assert.ok(returnUrlProblem('http://shop.example.com/done', 'test'));
  assert.ok(returnUrlProblem('https://u:p@shop.example.com/', 'live'));
  assert.ok(returnUrlProblem('https://shop.example.com/#done', 'live'));
  assert.ok(returnUrlProblem('javascript:alert(1)', 'test'));
  assert.ok(returnUrlProblem('not a url', 'test'));
  assert.ok(returnUrlProblem(`https://x.com/${'a'.repeat(2048)}`, 'live'));
});

test('the create request is strict and bounded', () => {
  const ok = {
    page: 'ada',
    amount: '500000',
    currency: 'NGN',
    supporter_name: 'Bola',
    message: 'Thanks!',
    return_url: 'https://shop.example.com/done',
    metadata: { order: 'A-1' },
  };
  assert.ok(publicApiCreateCheckoutSchema.safeParse(ok).success);
  assert.ok(
    publicApiCreateCheckoutSchema.safeParse({
      page: 'ada',
      amount: '500000',
      currency: 'NGN',
    }).success,
  );
  for (const bad of [
    { ...ok, extra: 1 },
    { ...ok, amount: '1234567890123' },
    { ...ok, amount: 5000 },
    { ...ok, currency: 'USD' },
    { ...ok, supporter_name: 'x'.repeat(61) },
    { ...ok, message: 'x'.repeat(281) },
    { ...ok, metadata: { 'bad key': 'v' } },
    { ...ok, metadata: { k: 'v'.repeat(501) } },
    // 20 pairs at their longest pass one by one, but not together (4,096 characters in all).
    {
      ...ok,
      metadata: Object.fromEntries(
        Array.from({ length: 10 }, (_, i) => [`k${i}`, 'v'.repeat(500)]),
      ),
    },
    {
      ...ok,
      metadata: Object.fromEntries(
        Array.from({ length: 21 }, (_, i) => [`k${i}`, 'v']),
      ),
    },
  ])
    assert.equal(publicApiCreateCheckoutSchema.safeParse(bad).success, false);
});

test('the checkout object has opaque ids only', () => {
  const checkout = {
    object: 'checkout',
    id: 'chk_0123456789abcdefghijABCD',
    mode: 'test',
    status: 'pending',
    page: 'ada',
    amount: '500000',
    currency: 'NGN',
    supporter_name: null,
    message: null,
    return_url: null,
    metadata: {},
    url: 'https://usetipme.xyz/test-checkout/chk_0123456789abcdefghijABCD',
    expires_at: new Date().toISOString(),
    created_at: new Date().toISOString(),
    tip: null,
  };
  assert.ok(publicApiCheckoutSchema.safeParse(checkout).success);
  assert.equal(
    publicApiCheckoutSchema.safeParse({ ...checkout, id: '0b0e…' }).success,
    false,
  );
});

// The hosted checkout's Pay (owner, 20 Dec 2026): the name and message the supporter left in the
// page's fields, with the tip page's limits. Nothing else is taken.
test('hosted checkout Pay takes only a name and a message, within the tip page’s limits', async () => {
  const { hostedCheckoutPayRequestSchema: schema } =
    await import('../dist/index.js');
  assert.deepEqual(schema.parse({}), {});
  assert.deepEqual(schema.parse({ supporterName: '', message: '' }), {
    supporterName: '',
    message: '',
  });
  assert.equal(
    schema.safeParse({
      supporterName: 'x'.repeat(60),
      message: 'y'.repeat(280),
    }).success,
    true,
  );
  for (const bad of [
    { supporterName: 'x'.repeat(61) },
    { message: 'y'.repeat(281) },
    { supporterName: 5 },
    { amountMinor: '1' },
  ])
    assert.equal(schema.safeParse(bad).success, false, JSON.stringify(bad));
});
