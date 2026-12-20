import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  PUBLIC_API_EVENT_TYPES,
  PUBLIC_PAYOUT_STATUSES,
  PUBLIC_TIP_STATUSES,
  listLimitOf,
  publicApiBalanceSchema,
  publicApiEventSchema,
  publicApiListQuerySchema,
  publicApiPayoutSchema,
  publicApiTipSchema,
} from '../dist/index.js';

// Public developer API, step 4 (spec 2026-12-16-public-api-design: First public routes, Webhooks).

const ID = (prefix) => `${prefix}_${'A1b2C3d4E5f6G7h8I9j0K1l2'}`;

const tip = (extra = {}) => ({
  object: 'tip',
  id: ID('tip'),
  mode: 'live',
  status: 'paid',
  page: 'ada',
  amount: '500000',
  fee: '25000',
  business_share: '0',
  net: '475000',
  currency: 'NGN',
  supporter_name: null,
  source: 'tipme',
  key: null,
  checkout: null,
  tag: null,
  created_at: '2026-12-17T10:00:00.000Z',
  paid_at: '2026-12-17T10:00:01.000Z',
  ...extra,
});

test('the v1 events recorded now are the spec’s, plus checkout.paid', () => {
  assert.deepEqual(
    [...PUBLIC_API_EVENT_TYPES].sort(),
    [
      'checkout.expired',
      'checkout.paid',
      'payout.failed',
      'payout.paid',
      'tip.paid',
      'tip.refunded',
      'tip.reversed',
      'app.authorization.revoked',
      'app.authorization.updated',
    ].sort(),
  );
  assert.deepEqual([...PUBLIC_TIP_STATUSES], ['paid', 'refunded', 'reversed']);
  assert.deepEqual(
    [...PUBLIC_PAYOUT_STATUSES],
    ['requested', 'processing', 'paid', 'failed', 'reversed'],
  );
});

test('a tip carries its message only when asked for, and never an unknown source', () => {
  assert.ok(publicApiTipSchema.safeParse(tip()).success);
  assert.ok(publicApiTipSchema.safeParse(tip({ message: 'Thanks!' })).success);
  assert.ok(publicApiTipSchema.safeParse(tip({ message: null })).success);
  assert.ok(
    publicApiTipSchema.safeParse(
      tip({ source: 'api_key', key: ID('key'), checkout: ID('chk') }),
    ).success,
  );
  // Step 8: a tip through an OAuth app's checkout has its own source and no key.
  assert.ok(
    publicApiTipSchema.safeParse(
      tip({ source: 'app', key: null, checkout: ID('chk') }),
    ).success,
  );
  assert.equal(
    publicApiTipSchema.safeParse(tip({ source: 'plugin' })).success,
    false,
  );
  assert.equal(
    publicApiTipSchema.safeParse(tip({ id: 'tip_1' })).success,
    false,
  );
  assert.equal(publicApiTipSchema.safeParse(tip({ fee: '-1' })).success, false);
});

test('available may be below zero after a reversal; waiting and held may not', () => {
  const balance = {
    object: 'balance',
    mode: 'live',
    currency: 'NGN',
    available: '-5000',
    waiting: '0',
    held: '0',
  };
  assert.ok(publicApiBalanceSchema.safeParse(balance).success);
  assert.equal(
    publicApiBalanceSchema.safeParse({ ...balance, waiting: '-1' }).success,
    false,
  );
});

test('a payout has no bank details', () => {
  const payout = {
    object: 'payout',
    id: ID('po'),
    mode: 'live',
    status: 'paid',
    amount: '100000',
    fee: '5000',
    currency: 'NGN',
    created_at: '2026-12-17T10:00:00.000Z',
    paid_at: '2026-12-17T10:05:00.000Z',
  };
  assert.ok(publicApiPayoutSchema.safeParse(payout).success);
  assert.equal(
    Object.keys(publicApiPayoutSchema.shape).some((name) =>
      /bank|account/.test(name),
    ),
    false,
  );
});

test('an event carries its object', () => {
  const event = {
    object: 'event',
    id: ID('evt'),
    mode: 'live',
    type: 'tip.paid',
    created_at: '2026-12-17T10:00:01.000Z',
    data: { object: tip() },
  };
  assert.ok(publicApiEventSchema.safeParse(event).success);
  assert.equal(
    publicApiEventSchema.safeParse({ ...event, type: 'tip.made' }).success,
    false,
  );
});

test('lists take a limit from 1 to 100 (20 by default) and an opaque cursor', () => {
  assert.equal(listLimitOf(publicApiListQuerySchema.parse({})), 20);
  assert.equal(
    listLimitOf(publicApiListQuerySchema.parse({ limit: '100' })),
    100,
  );
  for (const limit of ['0', '101', '1.5', '-1', 'x'])
    assert.equal(
      publicApiListQuerySchema.safeParse({ limit }).success,
      false,
      limit,
    );
  assert.equal(
    publicApiListQuerySchema.safeParse({ cursor: ID('tip'), page: '2' })
      .success,
    false,
  );
});
