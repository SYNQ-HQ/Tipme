import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  bestDayName,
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
    text: '▲ 0% kept vs the week before',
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
