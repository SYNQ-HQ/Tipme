import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  apiErrorCodes,
  myTipsFromSchema,
  opsDollarTipsChangeSchema,
  tipQuoteRequestSchema,
} from '../dist/index.js';

// Tips from abroad (ADR-0018; spec 2026-12-28-tips-from-abroad-design).
const naira = { handle: 'ada', amountMinor: '200000', currency: 'NGN' };
const dollars = { handle: 'ada', amountMinor: '1000', chargeCurrency: 'USD' };
const paths = (value) =>
  tipQuoteRequestSchema
    .safeParse(value)
    .error.issues.map((i) => i.path.join('.'));

test('a naira quote request is read exactly as before', () => {
  assert.deepEqual(tipQuoteRequestSchema.parse(naira), naira);
  // The field a mistake names is the same one it always was.
  assert.deepEqual(paths({ ...naira, amountMinor: 200000 }), ['amountMinor']);
  assert.deepEqual(paths({ ...naira, currency: 'USD' }), ['currency']);
  assert.deepEqual(paths({ handle: 'ada', currency: 'NGN' }), ['amountMinor']);
});

test('a dollar quote request carries cents and nothing the server decides', () => {
  assert.deepEqual(tipQuoteRequestSchema.parse(dollars), dollars);
  for (const extra of [
    { currency: 'NGN' },
    { rateMinor: '148500' },
    { cardFeeMinor: '0' },
    { totalMinor: '1000' },
    { businessMemberId: '0198f000-0000-7000-8000-000000000000' },
  ])
    assert.equal(
      tipQuoteRequestSchema.safeParse({ ...dollars, ...extra }).success,
      false,
      JSON.stringify(extra),
    );
  for (const bad of ['10.00', '-1', '', '1e3', 1000])
    assert.deepEqual(paths({ ...dollars, amountMinor: bad }), ['amountMinor']);
  for (const other of ['GBP', 'NGN', 'usd', null])
    assert.deepEqual(paths({ ...dollars, chargeCurrency: other }), [
      'chargeCurrency',
    ]);
});

test('the tips list knows one place a tip can be from', () => {
  assert.equal(myTipsFromSchema.safeParse('abroad').success, true);
  assert.equal(myTipsFromSchema.safeParse('home').success, false);
});

test('staff store the card cost, the smallest tip and a cushion, never a rate', () => {
  const change = {
    cardRateBps: 650,
    cardFixedMinor: '43',
    minMinor: '500',
    cushionBps: 0,
    reason: 'The card cost from their price page',
  };
  assert.equal(opsDollarTipsChangeSchema.safeParse(change).success, true);
  for (const wrong of [
    { rateMinor: '148500' },
    { cushionBps: 501 },
    { cushionBps: -1 },
    { cardRateBps: 6.5 },
    { cardFixedMinor: '0.43' },
    { minMinor: '0' },
    { reason: 'short' },
  ])
    assert.equal(
      opsDollarTipsChangeSchema.safeParse({ ...change, ...wrong }).success,
      false,
      JSON.stringify(wrong),
    );
});

test('the refusals are API codes', () => {
  for (const code of [
    'DOLLAR_TIPS_CLOSED',
    'DOLLAR_TIPS_NOT_SET',
    'DOLLAR_EXCHANGE_NOT_READY',
  ])
    assert.ok(apiErrorCodes.includes(code), code);
});
