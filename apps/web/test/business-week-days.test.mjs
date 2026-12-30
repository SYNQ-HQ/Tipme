import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  dayLine,
  dayWords,
  sameDays,
  weekDays,
} from '../src/lib/business/week-days.ts';

// What a business was given day by day (packages/database business-insights.ts, `businessWeek`): the server adds
// a day up once it is over, and a day too quiet to say by itself is in a later one.
const WEEK = '2026-W53'; // Mon 28 Dec 2026 to Sun 3 Jan 2027
const at = (iso) => new Date(iso);
const day = (date, totalMinor, from = date) => ({ from, date, totalMinor });
const week = (days, extra = {}) => ({
  week: WEEK,
  total: {
    totalMinor: String(
      days.reduce((sum, one) => sum + Number(one.totalMinor), 0),
    ),
  },
  countedTo: '2026-12-30T23:00:00.000Z',
  days,
  places: [],
  ...extra,
});

test('each day so far, the last one still going', () => {
  const days = weekDays(
    week([
      day('2026-12-28', '980000'),
      day('2026-12-29', '1960000'),
      day('2026-12-30', '0'),
    ]),
    at('2026-12-31T09:00:00Z'),
  );
  assert.deepEqual(
    days.map(({ label, minor, scale, name }) => [label, minor, scale, name]),
    [
      ['Mon', '980000', 0.5, 'Monday'],
      ['Tue', '1960000', 1, 'Tuesday'],
      ['Wed', '0', 0, 'Wednesday'],
      ['Today', null, 0, 'Thursday'],
      ['Fri', null, 0, 'Friday'],
      ['Sat', null, 0, 'Saturday'],
      ['Sun', null, 0, 'Sunday'],
    ],
  );
  assert.deepEqual(
    days.map((one) => one.when),
    ['past', 'past', 'past', 'today', 'ahead', 'ahead', 'ahead'],
  );
});

test('days said together have one amount and one name, and its bar is on the last of them', () => {
  const days = weekDays(
    week([
      day('2026-12-28', '980000'),
      day('2026-12-30', '700000', '2026-12-29'),
    ]),
    at('2026-12-31T09:00:00Z'),
  );
  assert.deepEqual(
    days.slice(1, 3).map(({ minor, scale, name }) => [minor, scale > 0, name]),
    [
      ['700000', false, 'Tuesday and Wednesday'],
      ['700000', true, 'Tuesday and Wednesday'],
    ],
  );
  const three = weekDays(
    week([day('2026-12-30', '700000', '2026-12-28')]),
    at('2026-12-31T09:00:00Z'),
  );
  assert.equal(three[0].name, 'Monday to Wednesday');
});

test('a day over and not counted waits', () => {
  const [, tuesday] = weekDays(
    week([day('2026-12-28', '980000')], {
      countedTo: '2026-12-28T23:00:00.000Z',
    }),
    at('2026-12-31T09:00:00Z'),
  );
  assert.deepEqual([tuesday.minor, tuesday.when], [null, 'waits']);
});

test('no total, nothing counted yet, or a server that doesn’t say days: none', () => {
  const now = at('2026-12-31T09:00:00Z');
  assert.equal(weekDays(null, now), null);
  assert.equal(weekDays(week([]), now), null);
  assert.equal(weekDays(week([], { days: undefined }), now), null);
  assert.equal(
    weekDays(
      week([day('2026-12-28', '980000')], { total: { hidden: true } }),
      now,
    ),
    null,
  );
});

const LAST = '2026-W52';
const before = (days) => ({ ...week(days), week: LAST });

test('beside the week before: the same days of each', () => {
  const now = week([day('2026-12-28', '980000'), day('2026-12-29', '20000')], {
    countedTo: '2026-12-29T23:00:00.000Z',
  });
  const then = before([
    day('2026-12-21', '100000'),
    day('2026-12-22', '200000'),
    day('2026-12-23', '9000000'),
  ]);
  assert.deepEqual(sameDays(now, then), { byMinor: '700000', whole: false });
  assert.deepEqual(sameDays(then, before([])), null);
});

test('it can’t be told where the week before says those days together with later ones', () => {
  const now = week([day('2026-12-28', '980000')], {
    countedTo: '2026-12-28T23:00:00.000Z',
  });
  assert.equal(
    sameDays(now, before([day('2026-12-22', '300000', '2026-12-21')])),
    null,
  );
  // Nor where the week before never counted as far.
  assert.equal(
    sameDays(
      { ...now, countedTo: '2026-12-30T23:00:00.000Z' },
      {
        ...before([day('2026-12-21', '1')]),
        countedTo: '2026-12-21T23:00:00.000Z',
      },
    ),
    null,
  );
});

test('two weeks counted to their end are compared whole', () => {
  const now = week([day('2027-01-03', '500000', '2026-12-28')], {
    countedTo: '2027-01-03T23:00:00.000Z',
  });
  const then = {
    ...before([day('2026-12-27', '800000', '2026-12-21')]),
    countedTo: '2026-12-27T23:00:00.000Z',
  };
  assert.deepEqual(sameDays(now, then), { byMinor: '-300000', whole: true });
});

test('a day’s bar says its amount, unless it has none yet or amounts are hidden', () => {
  const days = weekDays(
    week([
      day('2026-12-29', '1420000', '2026-12-28'),
      day('2026-12-30', '1810000'),
    ]),
    at('2026-12-31T09:00:00Z'),
  );
  assert.deepEqual(
    days.slice(0, 5).map((one) => dayWords(one, false)),
    [
      'Monday, ₦14,200 for Monday and Tuesday',
      'Tuesday, ₦14,200 for Monday and Tuesday',
      'Wednesday, ₦18,100',
      'Thursday, not counted yet',
      'Friday, not counted yet',
    ],
  );
  for (const one of days) assert.doesNotMatch(dayWords(one, true), /\d/);
  assert.equal(dayWords(days[2], true), 'Wednesday, amount hidden');
  // Named by the word under the bar, where someone may say it out loud to press it.
  assert.equal(dayWords(days[2], false, days[2].label), 'Wed, ₦18,100');
  assert.equal(
    dayWords(days[0], false, days[0].label),
    'Mon, ₦14,200 for Monday and Tuesday',
  );
  assert.equal(
    dayWords(days[3], false, days[3].label),
    'Today, not counted yet',
  );
  assert.deepEqual([days[0], days[2], days[3], days[4]].map(dayLine), [
    'Given on Monday and Tuesday',
    'Given on Wednesday',
    'Shows after midnight',
    'Still to come',
  ]);
  const quiet = weekDays(
    week([day('2026-12-28', '1420000')]),
    at('2026-12-31T09:00:00Z'),
  );
  assert.equal(
    dayLine(quiet[1]),
    'Too few tips to show without giving one away',
  );
});
