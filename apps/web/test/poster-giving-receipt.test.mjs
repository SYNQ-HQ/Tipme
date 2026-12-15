import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  giverReceiptView,
  isGivingReceiptPath,
  receiptAmountMeasure,
  receiptConnectionLost,
  receiptMark,
  receiptStamped,
} from '../src/lib/poster-giving-receipt.ts';

// G7, Gift receipt (the Giving board, 15 Dec 2026, on the base scene): its decisions as pure functions.

test('isGivingReceiptPath: a gift’s receipt only, never the gift, the list or the giver’s page', () => {
  assert.equal(
    isGivingReceiptPath('/dashboard/giving/gifts/abc/receipt'),
    true,
  );
  assert.equal(
    isGivingReceiptPath('/dashboard/giving/gifts/abc/receipt/'),
    true,
  );
  assert.equal(
    isGivingReceiptPath(
      '/dashboard/giving/gifts/2f1c0e9a-1b2c-4d5e-8f90-123456789abc/receipt',
    ),
    true,
  );
  assert.equal(isGivingReceiptPath('/dashboard/giving/gifts/abc'), false);
  assert.equal(isGivingReceiptPath('/dashboard/giving/gifts/receipt'), false);
  assert.equal(
    isGivingReceiptPath('/dashboard/giving/gifts/abc/receipt/x'),
    false,
  );
  assert.equal(isGivingReceiptPath('/dashboard/giving/transactions'), false);
  assert.equal(isGivingReceiptPath('/gift/abc'), false);
});

test('receiptMark: the tick when confirmed, Checking while pending, nothing otherwise', () => {
  assert.equal(receiptMark('successful'), 'tick');
  assert.equal(receiptMark('pending'), 'checking');
  assert.equal(receiptMark('failed'), null);
  assert.equal(receiptMark('refunded'), null);
});

test('receiptStamped: the CONFIRMED stamp is only ever on a confirmed gift', () => {
  assert.equal(receiptStamped('successful'), true);
  for (const status of ['pending', 'failed', 'refunded'])
    assert.equal(receiptStamped(status), false, status);
});

test('giverReceiptView: no answer or stopped while loading is “can’t reach TipMe”, as today', () => {
  assert.equal(giverReceiptView('loading', false, false), 'loading');
  assert.equal(giverReceiptView('loading', true, false), 'unreachable');
  assert.equal(giverReceiptView('loading', false, true), 'unreachable');
  // Once a gift is shown, a lost answer is the slip over it, never a screen of its own.
  assert.equal(giverReceiptView('gift', true, true), 'gift');
  assert.equal(giverReceiptView('incomplete', true, false), 'incomplete');
  assert.equal(giverReceiptView('not-found', false, true), 'not-found');
});

test('receiptConnectionLost: no answer, or offline while the gift can still change', () => {
  assert.equal(receiptConnectionLost(false, true, false), false);
  assert.equal(receiptConnectionLost(true, true, false), true);
  assert.equal(receiptConnectionLost(true, true, true), true);
  assert.equal(receiptConnectionLost(false, false, false), true);
  // Offline on a final gift: nothing more is coming, so nothing to warn about.
  assert.equal(receiptConnectionLost(false, false, true), false);
});

test('receiptAmountMeasure: the board’s --n, the figures without the sign plus 0.6', () => {
  assert.equal(receiptAmountMeasure('₦5,000'), 5.6);
  assert.equal(receiptAmountMeasure('₦10,000'), 6.6);
  assert.equal(receiptAmountMeasure('₦1,250,000.50'), 12.6);
});
