import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  giftStatusTag,
  isGivingGiftPath,
  timelineLamps,
} from '../src/lib/poster-giving-gift.ts';

// G4, Gift detail (the Giving board, 15 Dec 2026, on the base scene): its decisions as pure functions.

test('isGivingGiftPath: a gift’s own page only, never its receipt, the list or the Giving home', () => {
  assert.equal(isGivingGiftPath('/dashboard/giving/gifts/abc'), true);
  assert.equal(isGivingGiftPath('/dashboard/giving/gifts/abc/'), true);
  assert.equal(
    isGivingGiftPath(
      '/dashboard/giving/gifts/2f1c0e9a-1b2c-4d5e-8f90-123456789abc',
    ),
    true,
  );
  // The receipt is G7, a later screen: still today's.
  assert.equal(isGivingGiftPath('/dashboard/giving/gifts/abc/receipt'), false);
  assert.equal(isGivingGiftPath('/dashboard/giving/gifts'), false);
  assert.equal(isGivingGiftPath('/dashboard/giving/gifts/'), false);
  assert.equal(isGivingGiftPath('/dashboard/giving/transactions'), false);
  assert.equal(isGivingGiftPath('/dashboard/giving'), false);
});

test('giftStatusTag: Successful is plain words, Pending and Refunded amber (Pending with a dot), Failed red', () => {
  assert.deepEqual(giftStatusTag('successful'), { tone: null, dot: false });
  assert.deepEqual(giftStatusTag('pending'), { tone: 'warn', dot: true });
  assert.deepEqual(giftStatusTag('refunded'), { tone: 'warn', dot: false });
  assert.deepEqual(giftStatusTag('failed'), { tone: 'bad', dot: false });
});

test('timelineLamps: done steps are ticked, the first one still to come is lit, the rest wait', () => {
  // A successful gift paid out: every step done.
  assert.deepEqual(
    timelineLamps([
      { step: 'received', done: true },
      { step: 'verified', done: true },
      { step: 'paid_out', done: true },
    ]),
    ['done', 'done', 'done'],
  );
  // Not paid out yet: Paid out is the one still to come.
  assert.deepEqual(
    timelineLamps([
      { step: 'received', done: true },
      { step: 'verified', done: true },
      { step: 'paid_out', done: false },
    ]),
    ['done', 'done', 'now'],
  );
  // Pending: Payment received is next, Verified waits behind it.
  assert.deepEqual(
    timelineLamps([
      { step: 'received', done: false },
      { step: 'verified', done: false },
    ]),
    ['now', 'todo'],
  );
  // Refunded before it was paid out: no Paid out step, both done.
  assert.deepEqual(
    timelineLamps([
      { step: 'received', done: true },
      { step: 'verified', done: true },
    ]),
    ['done', 'done'],
  );
});

test('timelineLamps: a failed gift’s one step is never lit as if it were still coming', () => {
  assert.deepEqual(timelineLamps([{ step: 'failed', done: false }]), ['todo']);
  assert.deepEqual(timelineLamps([]), []);
});
