import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  nextStoreCheck,
  STORE_RECHECK_MS,
  STORE_SLACK_MS,
  storeCovers,
} from '../dist/index.js';

// Pro sold by Apple and Google (ADR-0019): when a store's subscription keeps Pro on, and when TipMe
// asks the store about it again.
const NOW = new Date('2026-12-28T12:00:00Z');
const at = (ms) => new Date(NOW.getTime() + ms);
const HOUR = 3_600_000;
const sub = (over = {}) => ({
  state: 'ACTIVE',
  coveredUntil: at(24 * HOUR),
  ...over,
});

test('an active subscription, or one in the store’s own grace, covers now', () => {
  assert.equal(storeCovers(sub(), NOW), true);
  assert.equal(storeCovers(sub({ state: 'GRACE' }), NOW), true);
});

test('a failed renewal, an ended and a refunded one never cover, whatever their dates say', () => {
  for (const state of ['RETRY', 'ENDED', 'REVOKED'])
    assert.equal(storeCovers(sub({ state }), NOW), false, state);
});

test('past its date it still covers for a short while, so a renewal TipMe has not read yet never drops Pro', () => {
  assert.equal(storeCovers(sub({ coveredUntil: at(-HOUR) }), NOW), true);
  assert.equal(
    storeCovers(sub({ coveredUntil: at(-STORE_SLACK_MS) }), NOW),
    false,
  );
});

test('the store is asked again just after the paid date, and at least every six hours before it', () => {
  assert.deepEqual(nextStoreCheck(sub(), NOW), at(STORE_RECHECK_MS));
  const soon = nextStoreCheck(sub({ coveredUntil: at(HOUR) }), NOW);
  assert.ok(soon > at(HOUR) && soon < at(HOUR + 5 * 60_000));
});

test('a renewal due but not there yet is asked about again within minutes, never in a tight loop', () => {
  const next = nextStoreCheck(sub({ coveredUntil: at(-HOUR) }), NOW);
  assert.ok(next >= at(4 * 60_000) && next <= at(15 * 60_000));
});

test('a failed renewal is still followed; an ended or refunded one is not', () => {
  assert.deepEqual(
    nextStoreCheck(sub({ state: 'RETRY', coveredUntil: at(-HOUR) }), NOW),
    at(STORE_RECHECK_MS),
  );
  assert.equal(nextStoreCheck(sub({ state: 'ENDED' }), NOW), null);
  assert.equal(nextStoreCheck(sub({ state: 'REVOKED' }), NOW), null);
});
