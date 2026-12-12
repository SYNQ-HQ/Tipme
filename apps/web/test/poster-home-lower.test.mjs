import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dayBars, showNumbers } from '../src/lib/poster-home-lower.ts';

// The lower half of the poster Home (plan 2026-12-12-dashboard-home-fidelity, Tasks 10–12).

test('showNumbers: every Home but the first day shows its numbers, a reset one too', () => {
  assert.equal(showNumbers('reset'), true);
  assert.equal(showNumbers('none'), true);
  assert.equal(showNumbers('first-day'), false);
});

/** Seven Lagos days ending on `last`, with the given kept amounts. */
const week = (last, values) =>
  values.map((netMinor, i) => {
    const day = new Date(`${last}T12:00:00Z`);
    day.setUTCDate(day.getUTCDate() - (values.length - 1 - i));
    return { date: day.toISOString().slice(0, 10), netMinor: String(netMinor) };
  });

test('dayBars: weekday labels ending Today, one best bar, a sliver for nothing', () => {
  // Friday 11 Dec 2026, 10:00 in Lagos.
  const now = new Date('2026-12-11T09:00:00Z');
  const bars = dayBars(
    week('2026-12-11', [0, 500000, 600000, 0, 100000, 300000, 50000]),
    now,
  );
  assert.deepEqual(
    bars.map((bar) => bar.label),
    ['Sat', 'Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Today'],
  );
  assert.deepEqual(
    bars.map((bar) => bar.best),
    [false, false, true, false, false, false, false],
  );
  assert.equal(bars[0].scale, 0.02);
  assert.equal(bars[2].scale, 1);
  assert.equal(bars[1].scale, 500000 / 600000);
  assert.equal(bars[6].minor, '50000');
});

test('dayBars: a tie keeps the first best; all zero has no best', () => {
  const now = new Date('2026-12-11T09:00:00Z');
  const tied = dayBars(week('2026-12-11', [0, 7, 7, 0, 0, 0, 0]), now);
  assert.deepEqual(
    tied.map((bar) => bar.best),
    [false, true, false, false, false, false, false],
  );
  const none = dayBars(week('2026-12-11', [0, 0, 0, 0, 0, 0, 0]), now);
  assert.ok(none.every((bar) => !bar.best && bar.scale === 0.02));
});

test('dayBars: the last day is Today only when it is today in Lagos', () => {
  // 23:30 UTC on 10 Dec is 00:30 on 11 Dec in Lagos.
  const bars = dayBars(
    week('2026-12-11', [1, 1, 1, 1, 1, 1, 1]),
    new Date('2026-12-10T23:30:00Z'),
  );
  assert.equal(bars[6].label, 'Today');
  const stale = dayBars(
    week('2026-12-10', [1, 1, 1, 1, 1, 1, 1]),
    new Date('2026-12-11T09:00:00Z'),
  );
  assert.equal(stale[6].label, 'Thu');
});
