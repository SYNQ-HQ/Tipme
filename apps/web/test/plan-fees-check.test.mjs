import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PLAN_FEE_MAX_BPS, PLAN_FEE_MIN_BPS } from '@tipme/contracts';
import { planFeesCheck } from '../src/lib/plan-fees-check.ts';

// The plan fee form's checks, lifted out of the Fees page unchanged (plan
// 2026-12-14-ops-poster-money) so today's page and the poster run the same ones, in the same order.

const current = { freeBps: 500, proBps: 300 };
const limits = { minBps: 200, maxBps: 1000 };
const REASON = 'The owner asked for it today';
const check = (values) =>
  planFeesCheck(
    { free: '5', pro: '3', reason: REASON, confirmBig: false, ...values },
    current,
    limits,
  );

test('a fee that is not a percentage is refused with the limits', () => {
  assert.deepEqual(check({ free: 'five' }), {
    error:
      'Write each fee as a percentage from 2% to 10%, for example 5 or 4.5.',
    big: null,
  });
  assert.equal(check({ pro: '' }).error?.startsWith('Write each fee'), true);
});

test('each fee must be within the limits', () => {
  assert.equal(check({ free: '11' }).error, 'Each fee must be from 2% to 10%.');
  assert.equal(check({ pro: '1.5' }).error, 'Each fee must be from 2% to 10%.');
});

test('the limits here are the real ones: 2% to 10%, both ends allowed', () => {
  assert.deepEqual(limits, {
    minBps: PLAN_FEE_MIN_BPS,
    maxBps: PLAN_FEE_MAX_BPS,
  });
  assert.deepEqual(check({ free: '10', pro: '2', confirmBig: true }).body, {
    freeBps: '1000',
    proBps: '200',
    reason: REASON,
    confirmLargeChange: true,
  });
  assert.equal(
    check({ pro: '1.99' }).error,
    'Each fee must be from 2% to 10%.',
  );
  assert.equal(
    check({ free: '10.01' }).error,
    'Each fee must be from 2% to 10%.',
  );
});

test('Pro’s fee is never higher than Free’s', () => {
  assert.equal(
    check({ free: '4', pro: '4.5' }).error,
    'Pro’s fee can’t be higher than Free’s.',
  );
});

test('the fees must change', () => {
  assert.equal(
    check({}).error,
    'Choose fees different from the ones in use now.',
  );
});

test('a reason of at least 10 characters, trimmed', () => {
  assert.deepEqual(check({ free: '4.5', reason: '  too short ' }), {
    error: 'Please write a reason of at least 10 characters.',
    big: null,
  });
});

test('a move of more than 2 points on either plan needs the box ticked', () => {
  assert.deepEqual(check({ free: '7.5' }), {
    error:
      'That moves a fee by more than 2 percentage points. Tick the box to confirm the big change.',
    big: true,
  });
  assert.deepEqual(check({ free: '7.5', confirmBig: true }), {
    error: null,
    big: true,
    body: {
      freeBps: '750',
      proBps: '300',
      reason: REASON,
      confirmLargeChange: true,
    },
  });
  // Exactly 2 points is not big.
  assert.deepEqual(check({ free: '7' }), {
    error: null,
    big: false,
    body: { freeBps: '700', proBps: '300', reason: REASON },
  });
  assert.deepEqual(check({ free: '4.5', pro: '2.75', reason: ` ${REASON} ` }), {
    error: null,
    big: false,
    body: { freeBps: '450', proBps: '275', reason: REASON },
  });
});
