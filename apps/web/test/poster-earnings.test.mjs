import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  averageMinor,
  bestPoint,
  rangeWords,
  trendBars,
  trendTotal,
} from '../src/lib/poster-earnings.ts';

// The poster Earnings' decisions as pure functions: every figure comes from the API's trend
// points (integer minor units as strings), added and compared as BigInt, never as floats.

const week = (from, netMinor, tips, complete = true) => ({
  from,
  netMinor,
  tips,
  complete,
});
const points = [
  week('2026-11-23', '150000', 3),
  week('2026-11-30', '0', 0),
  week('2026-12-07', '420000', 7, false),
];

test('rangeWords: the span in words, as the reference says it', () => {
  assert.equal(rangeWords('week'), 'Last 12 weeks');
  assert.equal(rangeWords('month'), 'Last 12 months');
});

test('trendTotal: adds the points as BigInt and counts the tips', () => {
  assert.deepEqual(trendTotal(points), { netMinor: '570000', tips: 10 });
  assert.deepEqual(trendTotal([]), { netMinor: '0', tips: 0 });
  // Larger than a float keeps every digit.
  assert.equal(
    trendTotal([week('a', '9007199254740993', 1), week('b', '1', 1)]).netMinor,
    '9007199254740994',
  );
});

test('bestPoint: the biggest point, the first one on a tie; null when nothing was kept', () => {
  assert.equal(bestPoint(points)?.index, 2);
  assert.equal(bestPoint([week('a', '5', 1), week('b', '5', 1)])?.index, 0);
  assert.equal(bestPoint([week('a', '0', 0)]), null);
  assert.equal(bestPoint([]), null);
});

test('averageMinor: the total over the tips, rounded half up to the kobo; null with no tips', () => {
  assert.equal(averageMinor('570000', 10), '57000');
  assert.equal(averageMinor('5', 2), '3');
  assert.equal(averageMinor('4', 3), '1');
  assert.equal(averageMinor('0', 0), null);
});

test('trendBars: weeks are labelled by their first day, the current one "This wk"', () => {
  const bars = trendBars(points, 'week');
  assert.deepEqual(
    bars.map((b) => b.label),
    ['23 Nov', '30 Nov', 'This wk'],
  );
  assert.equal(bars[2].name, 'Week of 7 Dec (so far)');
  assert.equal(bars[0].name, 'Week of 23 Nov');
  assert.equal(bars[2].open, true);
});

test('trendBars: months are labelled by their short name, the current one "This mo"', () => {
  const bars = trendBars(
    [week('2026-10-01', '100', 1), week('2026-11-01', '200', 2, false)],
    'month',
  );
  assert.deepEqual(
    bars.map((b) => b.label),
    ['Oct', 'This mo'],
  );
  assert.equal(bars[0].name, 'October 2026');
  assert.equal(bars[1].name, 'November 2026 (so far)');
});

test('trendBars: scale is the share of the biggest, never under 0.02; the best bar is marked', () => {
  const bars = trendBars(points, 'week');
  assert.deepEqual(
    bars.map((b) => b.scale),
    [0.357, 0.02, 1],
  );
  assert.deepEqual(
    bars.map((b) => b.best),
    [false, false, true],
  );
  // Nothing kept: every bar a sliver, none marked best.
  const none = trendBars([week('2026-12-07', '0', 0)], 'week');
  assert.equal(none[0].scale, 0.02);
  assert.equal(none[0].best, false);
});

import {
  periodTitle,
  previousWords,
  tipsWord,
  bestDayWords,
  weekdayBars,
} from '../src/lib/poster-earnings.ts';

const view = (over) => ({
  period: 'month',
  from: '2026-11-01',
  complete: true,
  previous: { from: '2026-10-01' },
  ...over,
});

test('tipsWord: "1 tip", "2 tips"', () => {
  assert.equal(tipsWord(0), '0 tips');
  assert.equal(tipsWord(1), '1 tip');
  assert.equal(tipsWord(7), '7 tips');
});

test('periodTitle: the month by name, the year, or the week by its first day', () => {
  assert.equal(periodTitle(view({})), 'November 2026');
  assert.equal(
    periodTitle(view({ period: 'year', from: '2026-01-01' })),
    '2026',
  );
  assert.equal(
    periodTitle(view({ period: 'week', from: '2026-12-07' })),
    'Week of 7 Dec',
  );
});

test('previousWords: what the change is against, as today’s page says it', () => {
  assert.equal(previousWords(view({})), 'October');
  assert.equal(
    previousWords(view({ complete: false })),
    'the same days before',
  );
  assert.equal(
    previousWords(view({ period: 'year', previous: { from: '2025-01-01' } })),
    '2025',
  );
  assert.equal(previousWords(view({ period: 'week' })), 'the week before');
});

test('bestDayWords: the day, too few tips to say, or plenty and no day stands out', () => {
  assert.equal(
    bestDayWords({ tips: 41, bestDay: { weekday: 5, tips: 13 } }),
    'Saturday',
  );
  assert.equal(
    bestDayWords({ tips: 29, bestDay: null }),
    'Not enough tips yet',
  );
  assert.equal(bestDayWords({ tips: 30, bestDay: null }), 'No day stands out');
});

test('weekdayBars: seven bars Monday first, counts as the text, the best day marked', () => {
  const bars = weekdayBars([1, 0, 4, 2, 0, 0, 3], { weekday: 2, tips: 4 });
  assert.deepEqual(
    bars.map((b) => b.label),
    ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
  );
  assert.equal(bars[2].name, 'Wednesday');
  assert.equal(bars[2].text, '4 tips');
  assert.equal(bars[0].text, '1 tip');
  assert.deepEqual(
    bars.map((b) => b.best),
    [false, false, true, false, false, false, false],
  );
  assert.equal(bars[1].scale, 0.02);
  assert.equal(bars[2].scale, 1);
  // No best day (too few tips): none marked.
  assert.equal(
    weekdayBars([1, 0, 0, 0, 0, 0, 0], null).some((b) => b.best),
    false,
  );
});

import {
  bpsPercent,
  feesWords,
  proKeptWords,
  sourceShares,
} from '../src/lib/poster-earnings.ts';

test('rangeWords and trendBars: the years view is "By year", each bar its year', () => {
  assert.equal(rangeWords('year'), 'By year');
  const bars = trendBars(
    [week('2025-01-01', '100', 1), week('2026-01-01', '300', 2, false)],
    'year',
  );
  assert.deepEqual(
    bars.map((b) => b.label),
    ['2025', '2026'],
  );
  assert.equal(bars[0].name, '2025');
  assert.equal(bars[1].name, '2026 (so far)');
  assert.equal(bars[1].best, true);
});

test('sourceShares: whole percent of what was kept, biggest first, named plainly', () => {
  const rows = sourceShares([
    { kind: 'page', name: null, netMinor: '600', tips: 3 },
    { kind: 'campaign', name: 'Instagram bio', netMinor: '300', tips: 2 },
    { kind: 'celebration', name: null, netMinor: '100', tips: 1 },
  ]);
  assert.deepEqual(
    rows.map((r) => [r.label, r.percent]),
    [
      ['Your page', 60],
      ['Instagram bio', 30],
      ['Celebrations', 10],
    ],
  );
  assert.equal(rows[0].width, '60.0%');
  // The business source is named plainly too; nothing kept at all gives no rows.
  assert.equal(
    sourceShares([{ kind: 'business', name: null, netMinor: '5', tips: 1 }])[0]
      .label,
    'Through a business',
  );
  assert.deepEqual(sourceShares([]), []);
  assert.deepEqual(
    sourceShares([{ kind: 'page', name: null, netMinor: '0', tips: 0 }]),
    [],
  );
});

test('bpsPercent: basis points as a plain percent, no trailing zeros', () => {
  assert.equal(bpsPercent(300), '3');
  assert.equal(bpsPercent(150), '1.5');
  assert.equal(bpsPercent(200), '2');
});

test('feesWords: the fees as a whole percent of what supporters gave', () => {
  assert.equal(feesWords('1000', '30'), '3% of what they gave');
  assert.equal(feesWords('0', '0'), null);
  // Rounded half up, as the reference rounds.
  assert.equal(feesWords('1000', '25'), '3% of what they gave');
});

test('proKeptWords: the 2% difference between the rates, over the span', () => {
  const kept = { freeBps: 500, proBps: 300 };
  assert.equal(
    proKeptWords(kept, 'week', null),
    'That’s the 2% difference between Pro’s 3% fee and Free’s 5%, over last 12 weeks.',
  );
  assert.equal(
    proKeptWords(kept, 'year', '300000'),
    'That’s the 2% difference between Pro’s 3% fee and Free’s 5%, over the years. Pro costs ₦3,000 a month.',
  );
  assert.equal(
    proKeptWords({ freeBps: 450, proBps: 300 }, 'month', null),
    'That’s the 1.5% difference between Pro’s 3% fee and Free’s 4.5%, over last 12 months.',
  );
});

import { freeProWords, monthYear } from '../src/lib/poster-earnings.ts';

// All-time fees mix both plans' rates once someone changes plan, so 5% paid mostly on Free must not
// read as "5% on Pro" (28 Dec 2026).
test('feesWords: never names a plan, because the total can cover both', () => {
  for (const fees of ['30', '42', '50'])
    assert.doesNotMatch(feesWords('1000', fees), /Pro|Free/);
});

test('freeProWords: what Pro takes instead, and the live price when known', () => {
  const rates = { freeBps: 500, proBps: 300 };
  assert.equal(
    freeProWords(rates, '300000'),
    'Pro takes 3% instead of 5%, and lets you set your own minimum tip. It’s now ₦3,000 a month.',
  );
  assert.equal(
    freeProWords(rates, null),
    'Pro takes 3% instead of 5%, and lets you set your own minimum tip.',
  );
  assert.equal(
    freeProWords({ freeBps: 450, proBps: 150 }, '500000'),
    'Pro takes 1.5% instead of 4.5%, and lets you set your own minimum tip. It’s now ₦5,000 a month.',
  );
});

test('monthYear: the best month, as "Dec 2026"', () => {
  assert.equal(monthYear('2026-12-01'), 'Dec 2026');
  assert.equal(monthYear('2025-03-01'), 'Mar 2025');
});
