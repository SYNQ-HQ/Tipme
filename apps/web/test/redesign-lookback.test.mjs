import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  countAt,
  keptFrom,
  monthBars,
  thankYous,
  weekLook,
} from '../src/lib/redesign-lookback.ts';
import { isRebuilt } from '../src/lib/dashboard-redesign.ts';

// The redesigned week and month (approved on the review board, 24 Dec 2026).

test('a week and a month are rebuilt screens', () => {
  assert.equal(isRebuilt('/dashboard/reports/2026-W51'), true);
  assert.equal(isRebuilt('/dashboard/reports/month/2026-11'), true);
  assert.equal(isRebuilt('/dashboard/reports/month'), false);
  assert.equal(isRebuilt('/dashboard/reports'), false);
});

test('the count says when, so a shared picture stays true later', () => {
  assert.equal(thankYous(1, 'in one week'), '1 thank-you in one week');
  assert.equal(thankYous(1240, 'in November'), '1,240 thank-yous in November');
});

test('up to five are counted one by one; more climb in about two seconds', () => {
  // One at a time, 760 ms apart, ending on the full count.
  assert.deepEqual(countAt(3, 0), { shown: 1, done: false });
  assert.deepEqual(countAt(3, 800), { shown: 2, done: false });
  assert.deepEqual(countAt(3, 1520), { shown: 3, done: true });
  assert.deepEqual(countAt(1, 0), { shown: 1, done: true });
  // Many: never above the count, never going back, done at 2.2 s.
  let last = 0;
  for (let ms = 0; ms < 2200; ms += 50) {
    const { shown, done } = countAt(340, ms);
    assert.ok(shown >= last && shown >= 1 && shown <= 340);
    assert.equal(done, false);
    last = shown;
  }
  assert.deepEqual(countAt(340, 2200), { shown: 340, done: true });
});

test('what was kept, against the time before', () => {
  assert.equal(
    keptFrom(11, 'Up 24% on the week before'),
    'You kept this from 11 tips. Up 24% on the week before.',
  );
});

const report = (over = {}) => ({
  week: '2026-W51',
  totalNetMinor: '300000',
  changePct: 24,
  tipCount: 2,
  notesCount: 1,
  bestDay: { date: '2026-12-16', netMinor: '200000' },
  topSupporterLabel: null,
  moments: [],
  ...over,
});
const tips = [
  { at: '2026-12-16T10:00:00.000Z', netMinor: '200000' },
  { at: '2026-12-18T10:00:00.000Z', netMinor: '100000' },
  { at: '2026-12-09T10:00:00.000Z', netMinor: '50000' },
];

test('the week shows its days only when every tip was matched to one', () => {
  const look = weekLook(report(), { state: 'read', tips });
  assert.equal(look.days.length, 7);
  assert.deepEqual(
    look.days.map((day) => day.best),
    [false, false, true, false, false, false, false],
  );
  assert.equal(look.change, 'Up 24% on the week before');
  assert.equal(look.tips, '2, 1 the week before');
  assert.equal(look.why, null);

  const off = weekLook(report({ tipCount: 3 }), { state: 'read', tips });
  assert.equal(off.days, null);
  assert.equal(off.tips, '3');
  assert.match(off.why, /couldn’t match every tip/);
  assert.match(
    weekLook(report(), { state: 'partial' }).why,
    /couldn’t read every tip/,
  );
  // Still reading: no days, and nothing wrong to say.
  assert.deepEqual(
    [weekLook(report(), null).days, weekLook(report(), null).why],
    [null, null],
  );
});

test('the week’s change is said in words', () => {
  const change = (changePct) => weekLook(report({ changePct }), null).change;
  assert.equal(change(null), 'Nothing the week before');
  assert.equal(change(0), 'About the same as the week before');
  assert.equal(change(-7), 'Down 7% on the week before');
});

test('the month’s weeks are named by their days, and the recap’s best week is lit', () => {
  const recap = {
    month: '2026-11',
    tipCount: 3,
    totalNetMinor: '300000',
    averageMinor: '100000',
    previousNetMinor: '0',
    bestWeek: { from: '2026-11-16', to: '2026-11-22', tips: 2 },
    bestDay: null,
    notes: 0,
  };
  const list = [
    { at: '2026-11-17T10:00:00.000Z', netMinor: '100000' },
    { at: '2026-11-18T10:00:00.000Z', netMinor: '100000' },
    { at: '2026-11-01T10:00:00.000Z', netMinor: '100000' },
  ];
  const weeks = monthBars(recap, { state: 'read', tips: list });
  assert.deepEqual(
    weeks.map((week) => [week.label, week.tips, week.best]),
    [
      ['1', 1, false],
      ['2 to 8', 0, false],
      ['9 to 15', 0, false],
      ['16 to 22', 2, true],
      ['23 to 29', 0, false],
      ['30', 0, false],
    ],
  );
  assert.equal(
    monthBars({ ...recap, tipCount: 9 }, { state: 'read', tips: list }),
    null,
  );
  assert.equal(monthBars(recap, { state: 'failed' }), null);
});
