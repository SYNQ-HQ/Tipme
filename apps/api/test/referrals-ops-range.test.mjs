import assert from 'node:assert/strict';
import test from 'node:test';
import { referralRange } from '../dist/ops/referrals-ops.controller.js';

// Ops → Referrals (spec 2026-12-08 §8): the web picks Lagos days, so the API reads them as Lagos
// midnights (Lagos has no daylight saving: always +01:00).

test('a range of days is read as Lagos midnights', () => {
  assert.deepEqual(
    referralRange({ from: '2026-12-01', to: '2026-12-09' }, new Date()),
    {
      from: new Date('2026-11-30T23:00:00Z'),
      to: new Date('2026-12-08T23:00:00Z'),
    },
  );
});

test('with no range: the 30 days up to the next Lagos midnight', () => {
  // 10:00 UTC on 8 Dec is 11:00 in Lagos: the next Lagos midnight starts 9 Dec.
  assert.deepEqual(referralRange({}, new Date('2026-12-08T10:00:00Z')), {
    from: new Date('2026-11-08T23:00:00Z'),
    to: new Date('2026-12-08T23:00:00Z'),
  });
  // 23:30 UTC on 8 Dec is already 00:30 on 9 Dec in Lagos: the range runs to the start of 10 Dec.
  assert.deepEqual(referralRange({}, new Date('2026-12-08T23:30:00Z')), {
    from: new Date('2026-11-09T23:00:00Z'),
    to: new Date('2026-12-09T23:00:00Z'),
  });
});
