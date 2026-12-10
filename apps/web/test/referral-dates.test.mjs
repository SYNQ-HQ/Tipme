import assert from 'node:assert/strict';
import { test } from 'node:test';
import { plainDay, stageDay } from '../src/lib/referral-dates.ts';

// One date helper for the dashboard and ops Referrals pages (Lagos dates, as staff and BRMs read them).

test('stageDay says "Not yet" for null and a Lagos date for an instant at 23:30 UTC', () => {
  assert.equal(stageDay(null), 'Not yet');
  // 23:30 UTC is 00:30 the next day in Lagos (UTC+1).
  assert.equal(stageDay('2026-11-02T23:30:00.000Z'), '3 Nov 2026');
  assert.equal(stageDay('2026-11-02T09:00:00.000Z'), '2 Nov 2026');
  // A plain YYYY-MM-DD day reads as that calendar day.
  assert.equal(plainDay('2026-12-01'), '1 Dec 2026');
  assert.equal(plainDay('2026-01-31'), '31 Jan 2026');
});
