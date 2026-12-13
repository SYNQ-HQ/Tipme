import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  agrees,
  bestDayName,
  bestWeekAmount,
  chartBars,
  lagosDate,
  monthFromList,
  weekFromList,
  monthRange,
  monthWeeks,
  prevWeekLine,
  weekDays,
  bestWeekStamp,
  isMonthRecapPath,
  isWeekReportPath,
  monthOnly,
  monthSay,
  reportTape,
  tipsWord,
  weekChange,
  weekChip,
  weekHeadline,
  weekSay,
} from '../src/lib/poster-reports.ts';

// The poster Reports (every-screen.html #/week and #/month): the words the reference builds from a
// week or a month, filled from today's report and recap reads only. Nothing here makes up a number.

test('weekHeadline: the reference’s “You got 11 tips.”, one tip, and a quiet week', () => {
  assert.equal(weekHeadline(11), 'You got 11 tips.');
  assert.equal(weekHeadline(1), 'You got 1 tip.');
  assert.equal(weekHeadline(0), 'A quiet week.');
});

test('weekChip: “Your week · 30 Nov to 6 Dec” from the ISO week; the code itself when it isn’t one', () => {
  assert.equal(weekChip('2026-W49'), 'Your week · 30 Nov to 6 Dec');
  assert.equal(weekChip('nope'), 'Your week · nope');
});

test('bestDayName: the weekday of a YYYY-MM-DD date, whatever the browser’s zone', () => {
  assert.equal(bestDayName('2026-12-04'), 'Friday');
  assert.equal(bestDayName('2026-11-30'), 'Monday');
  assert.equal(bestDayName('2026-12-06'), 'Sunday');
});

test('weekSay: the notes count in the highlight, then the best day; one note is singular', () => {
  assert.deepEqual(
    weekSay({
      tipCount: 11,
      notesCount: 8,
      bestDay: { date: '2026-12-04', netMinor: '4593000' },
      live: true,
    }),
    {
      lead: '',
      em: '8 notes',
      tail: ' from supporters. Friday was your best day.',
    },
  );
  assert.deepEqual(
    weekSay({ tipCount: 2, notesCount: 1, bestDay: null, live: true }),
    { lead: '', em: '1 note', tail: ' from supporters.' },
  );
});

test('weekSay: a quiet week says the link is still live only when the page is live', () => {
  assert.deepEqual(
    weekSay({ tipCount: 0, notesCount: 0, bestDay: null, live: true }),
    {
      lead: 'Your link is ',
      em: 'still live',
      tail: '. Share it and next week looks different.',
    },
  );
  assert.equal(
    weekSay({ tipCount: 0, notesCount: 0, bestDay: null, live: false }),
    null,
  );
});

test('weekChange: the report’s change in what was kept, with its direction; nothing before says so', () => {
  assert.deepEqual(weekChange(12), {
    text: '▲ 12% kept vs the week before',
    tone: 'up',
  });
  assert.deepEqual(weekChange(-40), {
    text: '▼ 40% kept vs the week before',
    tone: 'down',
  });
  assert.deepEqual(weekChange(0), {
    text: 'Same as the week before',
    tone: '',
  });
  // The API sends null only when the week before kept nothing.
  assert.deepEqual(weekChange(null), {
    text: 'Nothing the week before',
    tone: '',
  });
});

test('monthOnly: the month’s name as the reference says it', () => {
  assert.equal(monthOnly('2026-11'), 'November');
  assert.equal(monthOnly('2027-01'), 'January');
});

test('monthSay: kept from N tips, then the month before or “Nothing the month before.”', () => {
  assert.deepEqual(monthSay({ tipCount: 34, previousNetMinor: '23537100' }), {
    lead: 'kept from ',
    em: '34 tips',
    previousMinor: '23537100',
  });
  assert.deepEqual(monthSay({ tipCount: 1, previousNetMinor: '0' }), {
    lead: 'kept from ',
    em: '1 tip',
    previousMinor: null,
  });
});

test('bestWeekStamp: the recap’s best week by its tips and its dates; a dash without one', () => {
  assert.deepEqual(
    bestWeekStamp({ from: '2026-11-16', to: '2026-11-22', tips: 9 }),
    { value: '9 tips', small: '16–22 Nov' },
  );
  assert.deepEqual(
    bestWeekStamp({ from: '2026-11-30', to: '2026-11-30', tips: 1 }),
    { value: '1 tip', small: '30–30 Nov' },
  );
  assert.deepEqual(bestWeekStamp(null), { value: '—', small: null });
});

test('tipsWord', () => {
  assert.equal(tipsWord(0), '0 tips');
  assert.equal(tipsWord(1), '1 tip');
  assert.equal(tipsWord(34), '34 tips');
});

test('reportTape: up to ten notes, “note” then who, keyed by tip', () => {
  const notes = Array.from({ length: 12 }, (_, i) => ({
    tipId: `t${i}`,
    note: `Note ${i}`,
    who: i % 2 ? 'Ada' : 'Anonymous',
    grossMinor: '100000',
    at: '2026-12-01T10:00:00Z',
  }));
  const tape = reportTape(notes);
  assert.equal(tape.length, 10);
  assert.deepEqual(tape[0], { id: 't0', note: 'Note 0', who: 'Anonymous' });
  assert.deepEqual(reportTape([]), []);
});

test('isWeekReportPath: only this week’s own path (a kept-mounted route renders nothing)', () => {
  assert.equal(
    isWeekReportPath('/dashboard/reports/2026-W49', '2026-W49'),
    true,
  );
  assert.equal(
    isWeekReportPath('/dashboard/reports/2026-W49/', '2026-W49'),
    true,
  );
  assert.equal(
    isWeekReportPath('/dashboard/reports/2026-W48', '2026-W49'),
    false,
  );
  assert.equal(isWeekReportPath('/dashboard/tips', '2026-W49'), false);
  assert.equal(isWeekReportPath(null, '2026-W49'), false);
});

test('isMonthRecapPath: only this month’s own path', () => {
  assert.equal(
    isMonthRecapPath('/dashboard/reports/month/2026-11', '2026-11'),
    true,
  );
  assert.equal(
    isMonthRecapPath('/dashboard/reports/month/2026-11/', '2026-11'),
    true,
  );
  assert.equal(
    isMonthRecapPath('/dashboard/reports/month/2026-10', '2026-11'),
    false,
  );
  assert.equal(
    isMonthRecapPath('/dashboard/reports/2026-11', '2026-11'),
    false,
  );
});

// Built from the paged tip list (fix round 1): Lagos days, Monday-started weeks clipped to the month.

const tip = (at, netMinor) => ({ at, netMinor });

test('lagosDate: an instant’s Lagos calendar day (UTC+1)', () => {
  assert.equal(lagosDate('2026-12-06T22:59:59.000Z'), '2026-12-06');
  assert.equal(lagosDate('2026-12-06T23:00:00.000Z'), '2026-12-07');
});

test('weekDays: seven Lagos days Mon–Sun with their kept sums and counts, and last week’s count', () => {
  const read = weekDays('2026-W49', [
    tip('2026-12-04T10:00:00.000Z', '4000000'),
    tip('2026-12-04T11:00:00.000Z', '593000'),
    tip('2026-11-29T23:30:00.000Z', '100000'), // Monday 30 Nov in Lagos
    tip('2026-12-06T23:30:00.000Z', '999'), // Monday 7 Dec in Lagos: next week, left out
    tip('2026-11-25T10:00:00.000Z', '5000'), // the week before
    tip('2026-11-23T00:30:00.000Z', '5000'), // the week before (Monday 23 Nov)
    tip('2026-11-22T22:00:00.000Z', '5000'), // two weeks before: left out
  ]);
  assert.deepEqual(
    read.days.map((d) => d.label),
    ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
  );
  assert.equal(read.days[0].minor, 100000n);
  assert.equal(read.days[4].minor, 4593000n);
  assert.equal(read.days[4].count, 2);
  assert.equal(read.total, 4693000n);
  assert.equal(read.count, 3);
  assert.equal(read.prevCount, 2);
});

test('monthRange: the month’s Lagos start and end instants', () => {
  assert.deepEqual(monthRange('2026-11'), {
    start: Date.parse('2026-10-31T23:00:00.000Z'),
    end: Date.parse('2026-11-30T23:00:00.000Z'),
  });
  assert.equal(
    monthRange('2026-12').end,
    Date.parse('2026-12-31T23:00:00.000Z'),
  );
});

test('monthWeeks: Monday-started weeks clipped to the month, as the recap counts its best week', () => {
  const read = monthWeeks('2026-11', [
    tip('2026-11-01T10:00:00.000Z', '1000'), // Sunday 1 Nov: its own clipped week
    tip('2026-11-16T10:00:00.000Z', '7000'),
    tip('2026-11-22T10:00:00.000Z', '3000'),
    tip('2026-11-30T10:00:00.000Z', '500'), // Monday 30 Nov: the last clipped week
    tip('2026-12-01T10:00:00.000Z', '9999'), // December: left out
  ]);
  assert.deepEqual(
    read.weeks.map((w) => [w.from, w.to, w.label]),
    [
      ['2026-11-01', '2026-11-01', '1 Nov'],
      ['2026-11-02', '2026-11-08', '2 Nov'],
      ['2026-11-09', '2026-11-15', '9 Nov'],
      ['2026-11-16', '2026-11-22', '16 Nov'],
      ['2026-11-23', '2026-11-29', '23 Nov'],
      ['2026-11-30', '2026-11-30', '30 Nov'],
    ],
  );
  assert.equal(read.weeks[3].minor, 10000n);
  assert.equal(read.weeks[3].count, 2);
  assert.equal(read.total, 11500n);
  assert.equal(read.count, 4);
});

test('chartBars: heights against the highest, a sliver for nothing, the first highest is the best', () => {
  const bars = chartBars([
    { label: 'Mon', minor: 0n },
    { label: 'Tue', minor: 500n },
    { label: 'Wed', minor: 1000n },
    { label: 'Thu', minor: 1000n },
  ]);
  assert.deepEqual(
    bars.map((b) => [b.label, b.minor, b.scale, b.best]),
    [
      ['Mon', '0', 0.02, false],
      ['Tue', '500', 0.5, false],
      ['Wed', '1000', 1, true],
      ['Thu', '1000', 1, false],
    ],
  );
  assert.equal(
    chartBars([{ label: 'Mon', minor: 0n }]).some((b) => b.best),
    false,
  );
});

test('agrees: the list’s sums print only when they equal the stored total and count', () => {
  assert.equal(agrees({ total: 4693000n, count: 3 }, '4693000', 3), true);
  assert.equal(agrees({ total: 4693000n, count: 3 }, '4693001', 3), false);
  assert.equal(agrees({ total: 4693000n, count: 2 }, '4693000', 3), false);
});

test('bestWeekAmount: the clipped week the recap names, when the list agrees', () => {
  const weeks = [
    {
      from: '2026-11-09',
      to: '2026-11-15',
      label: '9 Nov',
      minor: 5n,
      count: 1,
    },
    {
      from: '2026-11-16',
      to: '2026-11-22',
      label: '16 Nov',
      minor: 70n,
      count: 2,
    },
  ];
  assert.deepEqual(
    bestWeekAmount(weeks, { from: '2026-11-16', to: '2026-11-22', tips: 2 }),
    { minor: '70', small: '16 Nov week' },
  );
  // A different count than the recap's means the list and the recap disagree: no amount.
  assert.equal(
    bestWeekAmount(weeks, { from: '2026-11-16', to: '2026-11-22', tips: 3 }),
    null,
  );
  assert.equal(bestWeekAmount(weeks, null), null);
});

test('prevWeekLine: “10 the week before”', () => {
  assert.equal(prevWeekLine(10), '10 the week before');
  assert.equal(prevWeekLine(0), 'Nothing the week before');
});

const report = {
  week: '2026-W49',
  totalNetMinor: '4693000',
  changePct: 10,
  tipCount: 3,
  notesCount: 1,
  bestDay: { date: '2026-12-04', netMinor: '4593000' },
  topSupporterLabel: null,
  moments: [],
};
const weekTips = [
  tip('2026-12-04T10:00:00.000Z', '4000000'),
  tip('2026-12-04T11:00:00.000Z', '593000'),
  tip('2026-11-29T23:30:00.000Z', '100000'),
  tip('2026-11-25T10:00:00.000Z', '5000'),
];

test('weekFromList: bars with amounts and last week’s count when the list matches the report', () => {
  const view = weekFromList(report, { state: 'read', tips: weekTips });
  assert.equal(view.amounts, true);
  assert.equal(view.bars.length, 7);
  assert.equal(view.bars[4].best, true);
  assert.equal(view.prevLine, '1 the week before');
});

test('weekFromList: a list that disagrees draws the bars without amounts and no count', () => {
  const view = weekFromList(
    { ...report, totalNetMinor: '4693001' },
    { state: 'read', tips: weekTips },
  );
  assert.equal(view.amounts, false);
  assert.equal(view.bars.length, 7);
  assert.equal(view.prevLine, null);
});

test('weekFromList: the report says nothing was kept the week before, the list has tips then: no count', () => {
  const view = weekFromList(
    { ...report, changePct: null },
    { state: 'read', tips: weekTips },
  );
  assert.equal(view.prevLine, null);
});

test('weekFromList: loading, failed or a partial read hides the block (never zeros)', () => {
  for (const read of [null, { state: 'failed' }, { state: 'partial' }])
    assert.deepEqual(weekFromList(report, read), {
      bars: null,
      amounts: false,
      prevLine: null,
    });
});

const recap = {
  month: '2026-11',
  tipCount: 3,
  totalNetMinor: '10500',
  averageMinor: '3500',
  previousNetMinor: '0',
  bestWeek: { from: '2026-11-16', to: '2026-11-22', tips: 2 },
  bestDay: null,
  notes: 0,
};
const monthTips = [
  tip('2026-11-16T10:00:00.000Z', '7000'),
  tip('2026-11-22T10:00:00.000Z', '3000'),
  tip('2026-11-30T10:00:00.000Z', '500'),
];

test('monthFromList: week bars with amounts and the best week’s amount when the list matches', () => {
  const view = monthFromList(recap, { state: 'read', tips: monthTips });
  assert.equal(view.amounts, true);
  assert.deepEqual(
    view.bars.map((b) => b.label),
    ['1 Nov', '2 Nov', '9 Nov', '16 Nov', '23 Nov', '30 Nov'],
  );
  assert.deepEqual(view.best, { minor: '10000', small: '16 Nov week' });
});

test('monthFromList: a list that disagrees: bars without amounts, no best-week amount; a failed read: nothing', () => {
  const off = monthFromList(
    { ...recap, tipCount: 4 },
    { state: 'read', tips: monthTips },
  );
  assert.equal(off.amounts, false);
  assert.equal(off.best, null);
  assert.equal(off.bars.length, 6);
  assert.deepEqual(monthFromList(recap, { state: 'failed' }), {
    bars: null,
    amounts: false,
    best: null,
  });
});
