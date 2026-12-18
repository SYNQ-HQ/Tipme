import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lagosDayWords } from '../dist/index.js';

// The date a recipient reads ("20 December"): the Lagos calendar day (UTC+1 all year), the same
// words the last collect reminder carries, so Home and the email never say two dates.
test('a day in words, on the Lagos calendar', () => {
  assert.equal(lagosDayWords(new Date('2026-12-20T10:00:00Z')), '20 December');
});

test('after 23:00 UTC it is already the next Lagos day', () => {
  assert.equal(lagosDayWords(new Date('2026-12-20T23:30:00Z')), '21 December');
  assert.equal(lagosDayWords(new Date('2026-12-31T23:30:00Z')), '1 January');
});

test('just before 23:00 UTC it is still the same Lagos day', () => {
  assert.equal(lagosDayWords(new Date('2026-12-20T22:59:59Z')), '20 December');
});
