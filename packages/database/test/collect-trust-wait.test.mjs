import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cleanDaysNeeded, waitHoursFor } from '../dist/index.js';

// You collect trust limits (spec 2026-12-05 §4.2): the wait halves once per clean day, rounded down
// to whole hours, and below 1 hour it is 0.

test('the default 24 hours halves to 0 over five clean days', () => {
  assert.deepEqual(
    [0, 1, 2, 3, 4, 5].map((n) => waitHoursFor(24, n)),
    [24, 12, 6, 3, 1, 0],
  );
});

test('72 hours halves to 0 over seven clean days', () => {
  assert.deepEqual(
    [0, 1, 2, 3, 4, 5, 6, 7].map((n) => waitHoursFor(72, n)),
    [72, 36, 18, 9, 4, 2, 1, 0],
  );
});

test('no wait set means no wait', () => {
  assert.equal(waitHoursFor(0, 0), 0);
});

test('more clean days than needed stay at 0', () => {
  assert.equal(waitHoursFor(24, 9), 0);
});

test('the clean days needed to reach no wait', () => {
  assert.equal(cleanDaysNeeded(24), 5);
  assert.equal(cleanDaysNeeded(72), 7);
  assert.equal(cleanDaysNeeded(0), 0);
  assert.equal(cleanDaysNeeded(1), 1);
});
