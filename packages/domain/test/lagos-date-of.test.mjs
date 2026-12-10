import assert from 'node:assert/strict';
import test from 'node:test';
import { lagosDateOf } from '../dist/index.js';

// What the referral admin code used before it shared `lagosDateOf`.
const oldLagosDay = (date) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lagos' }).format(date);

test('lagosDateOf gives the same day as the old lagosDay at 23:30 and 00:30 Lagos time', () => {
  const instants = [
    '2026-12-08T22:30:00.000Z', // 23:30 Lagos, 8 Dec
    '2026-12-08T22:59:59.999Z', // last millisecond of 8 Dec Lagos
    '2026-12-08T23:00:00.000Z', // 00:00 Lagos, 9 Dec
    '2026-12-08T23:30:00.000Z', // 00:30 Lagos, 9 Dec
    '2026-12-31T23:30:00.000Z', // 00:30 Lagos, 1 Jan
    '2028-02-28T23:30:00.000Z', // 00:30 Lagos, leap day
  ].map((text) => new Date(text));
  for (const at of instants) {
    assert.equal(lagosDateOf(at), oldLagosDay(at), at.toISOString());
  }
  assert.equal(lagosDateOf(new Date('2026-12-08T22:30:00Z')), '2026-12-08');
  assert.equal(lagosDateOf(new Date('2026-12-08T23:30:00Z')), '2026-12-09');
});
