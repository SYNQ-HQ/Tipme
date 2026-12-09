import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isoWeekRange, weekTeaserLabel } from '../src/lib/iso-week.ts';

test('an ISO week reads as its Monday to Sunday, in Lagos time', () => {
  const week = isoWeekRange('2026-W44');
  assert.equal(week?.label, '26 Oct to 1 Nov');
  // Monday 26 Oct 00:00 in Lagos is Sunday 25 Oct 23:00 UTC.
  assert.equal(week?.start, Date.UTC(2026, 9, 25, 23));
  assert.equal(week?.end, Date.UTC(2026, 10, 1, 23));
});

test('a week across a year end names both months', () => {
  assert.equal(isoWeekRange('2026-W53')?.label, '28 Dec to 3 Jan');
  assert.equal(isoWeekRange('2027-W01')?.label, '4 Jan to 10 Jan');
});

test('text that is not an ISO week is refused', () => {
  for (const bad of ['', '2026-44', '2026-W00', '2026-W54', 'soon'])
    assert.equal(isoWeekRange(bad), null, bad);
});

// UI-12: Home's week card said "Your week · 2026-W45" and could be weeks old.
test('Home names the latest week by its dates, and drops it once a newer week has ended', () => {
  // W44 ends Monday 2 Nov 00:00 in Lagos; its report is written that Monday.
  const monday = Date.UTC(2026, 10, 1, 23);
  assert.equal(
    weekTeaserLabel('2026-W44', monday + 3 * 86_400_000),
    'Your week, 26 Oct to 1 Nov',
  );
  // Still the latest for the whole week after it…
  assert.equal(
    weekTeaserLabel('2026-W44', monday + 7 * 86_400_000 - 1),
    'Your week, 26 Oct to 1 Nov',
  );
  // …then it is old news: the card goes rather than show a stale week.
  assert.equal(weekTeaserLabel('2026-W44', monday + 7 * 86_400_000), null);
  // A week still running (the dev route writes one) reads the same way.
  assert.equal(
    weekTeaserLabel('2026-W45', monday + 86_400_000),
    'Your week, 2 Nov to 8 Nov',
  );
  assert.equal(weekTeaserLabel('not a week', monday), null);
});
