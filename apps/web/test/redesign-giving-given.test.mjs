import assert from 'node:assert/strict';
import test from 'node:test';
import {
  chartWords,
  givenBars,
  givenRange,
  periodWords,
  shareRows,
  tooManyDays,
} from '../src/lib/redesign-giving-given.ts';
import { periodDays } from '../src/lib/giving/dashboard-period.ts';

const DAY = 86_400_000;
const days = (from, amounts) =>
  amounts.map((amount, i) => ({
    day: new Date(Date.parse(from) + i * DAY).toISOString().slice(0, 10),
    totalMinor: String(amount),
  }));

test('3 months is the last three, never more than Giving Free may ask for', () => {
  assert.deepEqual(givenRange('quarter', '2026-12-27'), {
    from: '2026-09-28',
    to: '2026-12-27',
  });
  // Three months back there is no such day: from the first of the month after.
  assert.equal(givenRange('quarter', '2026-05-31').from, '2026-03-01');
  assert.equal(givenRange('quarter', '2028-05-30').from, '2028-03-01');
  for (
    let at = Date.parse('2026-01-01');
    at < Date.parse('2029-01-01');
    at += DAY
  ) {
    const today = new Date(at).toISOString().slice(0, 10);
    const { from, to } = givenRange('quarter', today);
    assert.ok(periodDays(from, to) <= 92, today);
    assert.ok(periodDays(from, to) >= 89, today);
  }
  // A week and a month are today's own.
  assert.equal(givenRange('week', '2026-12-27').from, '2026-12-21');
  assert.equal(givenRange('month', '2026-12-27').from, '2026-12-01');
});

test('the days are said in words', () => {
  const dates = { from: '2026-12-14', to: '2026-12-20' };
  assert.equal(periodWords('week', dates, '2026-12-27'), 'this week');
  assert.equal(periodWords('month', dates, '2026-12-27'), 'this month');
  assert.equal(
    periodWords('quarter', dates, '2026-12-27'),
    'in the last 3 months',
  );
  const custom = (from, to) =>
    periodWords('custom', { from, to }, '2026-12-27');
  assert.equal(custom('2026-12-14', '2026-12-20'), '14 to 20 December');
  assert.equal(custom('2026-12-14', '2026-12-14'), 'on 14 December');
  assert.equal(custom('2026-11-28', '2026-12-04'), '28 November to 4 December');
  assert.equal(
    custom('2025-12-28', '2026-01-04'),
    '28 December 2025 to 4 January 2026',
  );
  assert.equal(custom('2025-12-01', '2025-12-04'), '1 to 4 December 2025');
});

test('a week is its letters, a month its days, and today stands out', () => {
  const week = givenBars(days('2026-12-21', [100, 0, 400, 200]), 'week');
  assert.deepEqual(
    week.map((bar) => bar.label),
    ['M', 'T', 'W', 'T'],
  );
  assert.deepEqual(
    week.map((bar) => bar.scale),
    [0.25, 0, 1, 0.5],
  );
  assert.deepEqual(
    week.map((bar) => bar.best),
    [false, false, false, true],
  );
  const month = givenBars(days('2026-12-01', Array(27).fill(1)), 'month');
  assert.deepEqual(month.map((bar) => bar.label).filter(Boolean), [
    '1',
    '6',
    '11',
    '16',
    '21',
    '26',
  ]);
});

test('past two months a bar is a week, and chosen dates have no today', () => {
  const quarter = givenBars(days('2026-09-28', Array(91).fill(10)), 'quarter');
  assert.equal(quarter.length, 13);
  assert.equal(quarter[0].label, '28 Sep');
  assert.ok(quarter.filter((bar) => bar.label).length <= 4);
  assert.equal(new Set(quarter.map((bar) => bar.key)).size, 13);
  const dates = givenBars(days('2026-12-14', [1, 2, 3]), 'custom');
  assert.deepEqual(
    dates.map((bar) => bar.label),
    ['14', '15', '16'],
  );
  assert.ok(dates.every((bar) => !bar.best));
  // Longer chosen dates may cross a month, so the month is said.
  const longer = givenBars(days('2026-11-20', Array(20).fill(1)), 'custom');
  assert.equal(longer[0].label, '20 Nov');
  // Nothing given: flat, not a division by nothing.
  assert.ok(
    givenBars(days('2026-12-14', [0, 0]), 'week').every((b) => b.scale === 0),
  );
});

test('past a year a bar is a month, and says which year', () => {
  const years = days('2024-01-15', Array(1000).fill(10));
  const bars = givenBars(years, 'custom');
  assert.equal(bars.length, 34);
  assert.equal(bars[0].label, 'Jan 2024');
  assert.ok(bars.filter((bar) => bar.label).length <= 3);
  // Whole months: February 2024 has 29 days of the same, March 31.
  assert.equal(bars[1].scale, 29 / 31);
  const most = days('2024-01-15', [...Array(500).fill(0), 700_00]);
  assert.equal(
    chartWords(most, 'on those dates', false),
    'Given on those dates, one bar for each month. The most was ₦700 in May 2025.',
  );
  // A year still fits as weeks; its days say their year when there are two.
  const year = days('2025-06-01', [500_00, ...Array(364).fill(0)]);
  assert.equal(givenBars(year, 'custom').length, 53);
  assert.match(chartWords(year, 'then', false), /week from 1 June 2025\.$/);
});

test('too many days are refused before they are asked for, by plan', () => {
  const dates = (from) => ({ from, to: '2026-12-27' });
  assert.equal(tooManyDays('free', dates('2026-09-27')), false);
  assert.equal(tooManyDays('free', dates('2026-09-26')), true);
  assert.equal(tooManyDays('pro', dates('2023-12-28')), false);
  assert.equal(tooManyDays('pro', dates('2023-12-27')), true);
  // A year typed wrong.
  assert.equal(tooManyDays('pro', dates('0026-12-01')), true);
});

test('the bars are said too, and their amount only when amounts show', () => {
  const trend = days('2026-12-21', [100_00, 1_234_567_00, 0]);
  assert.equal(
    chartWords(trend, 'this week', false),
    'Given this week, one bar for each day. The most was ₦1,234,567 on 22 December.',
  );
  assert.equal(
    chartWords(trend, 'this week', true),
    'Given this week, one bar for each day.',
  );
  assert.equal(
    chartWords(
      days('2026-09-28', Array(91).fill(1)),
      'in the last 3 months',
      true,
    ),
    'Given in the last 3 months, one bar for each week.',
  );
});

test('each purpose is measured against the largest, and flat while amounts are hidden', () => {
  const rows = [
    { id: 'a', name: 'School fees', totalMinor: '20000', count: 2 },
    { id: 'b', name: 'Books', totalMinor: '5000', count: 1 },
    { id: 'c', name: 'Building', totalMinor: '0', count: 0 },
  ];
  assert.deepEqual(
    shareRows(rows, false).map((row) => [row.width, row.gifts]),
    [
      ['100%', '2 gifts'],
      ['25%', '1 gift'],
      ['0%', 'No gifts'],
    ],
  );
  assert.ok(shareRows(rows, true).every((row) => row.width === '0%'));
  // Something given always shows.
  assert.equal(
    shareRows([rows[0], { ...rows[1], totalMinor: '1' }], false)[1].width,
    '3%',
  );
});
