import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  bestTile,
  chartWords,
  earnedFrom,
  feeLabel,
  freeProLine,
  heldNotices,
  periodChange,
  periodFacts,
  periodShown,
  proKeptLine,
  whenBefore,
} from '../src/lib/redesign-earnings.ts';
import { isRebuilt } from '../src/lib/dashboard-redesign.ts';

// The redesigned Earnings (approved on the review board, 24 Dec 2026).

const point = (from, netMinor, tips, complete = true) => ({
  from,
  netMinor,
  tips,
  complete,
});
const view = (over = {}) => ({
  period: 'month',
  from: '2026-11-01',
  to: '2026-11-30',
  complete: true,
  netMinor: '570000',
  tips: 12,
  changePct: 14,
  previous: { from: '2026-10-01', netMinor: '500000', tips: 9 },
  notes: [],
  ...over,
});

test('Earnings is a rebuilt screen; the week and month under it are not yet', () => {
  assert.equal(isRebuilt('/dashboard/earnings'), true);
  assert.equal(isRebuilt('/dashboard/earnings/x'), false);
  assert.equal(isRebuilt('/dashboard/reports/2026-W51'), false);
});

test('the total says what it came from, and over which span', () => {
  const weeks = [point('2026-12-21', '1', 1)];
  assert.equal(
    earnedFrom('week', weeks, 24),
    'You kept this from 24 tips in the last 12 weeks, after TipMe’s fee',
  );
  assert.equal(
    earnedFrom('month', weeks, 1),
    'You kept this from 1 tip in the last 12 months, after TipMe’s fee',
  );
  assert.equal(
    earnedFrom('year', [point('2026-01-01', '1', 1, false)], 1240),
    'You kept this from 1,240 tips in 2026, after TipMe’s fee',
  );
  assert.equal(
    earnedFrom(
      'year',
      [point('2024-01-01', '1', 1), point('2026-01-01', '1', 1, false)],
      3,
    ),
    'You kept this from 3 tips since 2024, after TipMe’s fee',
  );
  assert.equal(earnedFrom('week', weeks, 0), 'Nothing in this range yet.');
});

test('the best week, month or year is named as the chart names it', () => {
  const weeks = [
    point('2026-12-07', '300000', 2),
    point('2026-12-14', '900000', 4),
    point('2026-12-21', '100000', 1, false),
  ];
  assert.deepEqual(bestTile('week', weeks), {
    label: 'Best week',
    value: '14 Dec',
    minor: '900000',
  });
  assert.equal(
    bestTile('week', [weeks[0], point('2026-12-21', '900000', 1, false)]).value,
    'This week',
  );
  assert.equal(
    bestTile('month', [
      point('2026-11-01', '5', 1),
      point('2026-12-01', '1', 1, false),
    ]).value,
    'Nov',
  );
  assert.deepEqual(bestTile('year', [point('2026-01-01', '0', 0, false)]), {
    label: 'Best year',
    value: 'None yet',
    minor: null,
  });
});

test('the chart is described in words, with no amount while amounts are hidden', () => {
  const points = [
    point('2026-12-14', '900000', 4),
    point('2026-12-21', '100000', 1, false),
  ];
  assert.equal(
    chartWords('week', points, false),
    'What you kept over the last 12 weeks. Week of 14 Dec ₦9,000, Week of 21 Dec (so far) ₦1,000',
  );
  assert.equal(
    chartWords('week', points, true),
    'What you kept over the last 12 weeks. Amounts hidden',
  );
  assert.equal(
    chartWords('year', points, true),
    'What you kept over the years. Amounts hidden',
  );
});

test('the fee tile says the share really taken, never a fixed rate', () => {
  assert.equal(feeLabel('100000', '3000'), 'TipMe’s fee, 3%');
  // Some tips from before Pro: between the two rates.
  assert.equal(feeLabel('100000', '4100'), 'TipMe’s fee, 4%');
  assert.equal(feeLabel('0', '0'), 'TipMe’s fee');
});

test('a period is compared with the one before it, in plain words', () => {
  assert.equal(periodChange(view()), 'Up 14% on October (₦5,000)');
  assert.equal(
    periodChange(view({ changePct: -8 })),
    'Down 8% on October (₦5,000)',
  );
  assert.equal(
    periodChange(view({ changePct: 0, netMinor: '500000' })),
    'The same as October (₦5,000)',
  );
  assert.equal(
    periodChange(view({ changePct: 0, netMinor: '501000' })),
    'About the same as October (₦5,000)',
  );
  assert.equal(
    periodChange(
      view({
        changePct: null,
        previous: { from: '2026-10-01', netMinor: '0', tips: 0 },
      }),
    ),
    'Nothing in October',
  );
  assert.equal(
    periodChange(
      view({
        period: 'week',
        complete: false,
        changePct: null,
        previous: { from: '2026-12-14', netMinor: '0', tips: 0 },
      }),
    ),
    'Nothing on the same days before',
  );
});

test('a count before it says when that was', () => {
  assert.equal(whenBefore(view()), 'in October');
  assert.equal(whenBefore(view({ period: 'week' })), 'the week before');
  assert.equal(
    whenBefore(view({ complete: false })),
    'on the same days before',
  );
});

test('a period on screen is always the one asked for', () => {
  const now = {
    period: 'week',
    from: '2026-12-21',
    to: '2026-12-24',
    complete: false,
  };
  const old = {
    period: 'week',
    from: '2026-12-14',
    to: '2026-12-20',
    complete: true,
  };
  assert.equal(periodShown(now, 'week', null), true);
  assert.equal(periodShown(old, 'week', null), false);
  assert.equal(periodShown(old, 'week', '2026-12-20'), true);
  assert.equal(periodShown(now, 'week', '2026-12-20'), false);
  assert.equal(periodShown(now, 'month', null), false);
  assert.equal(periodShown(null, 'week', null), false);
});

test('facts leave out the best day, which has its own row, and ask for more tips only under 10', () => {
  const day = 'Most of your tips came on Saturdays: 6 of 12.';
  const rep = '2 people tipped you more than once.';
  assert.deepEqual(periodFacts(view({ notes: [day, rep] })), {
    facts: [rep],
    optIn: true,
    more: false,
  });
  assert.deepEqual(periodFacts(view({ notes: [day] })), {
    facts: [],
    optIn: false,
    more: false,
  });
  assert.equal(periodFacts(view({ tips: 9 })).more, true);
  assert.equal(periodFacts(view({ tips: 0 })).more, false);
});

test('money not ready yet: when it comes, what it waits for, and never a guess', () => {
  const held = (over) =>
    heldNotices({
      keptMinor: '0',
      onItsWayMinor: '0',
      refundHeldMinor: '0',
      arrivingReadyAt: null,
      ...over,
    });
  assert.deepEqual(held({}), []);
  assert.deepEqual(
    held({
      onItsWayMinor: '1615000',
      arrivingReadyAt: '2026-12-25T13:22:00.000Z',
    }),
    [
      {
        id: 'arriving',
        minor: '1615000',
        title: 'isn’t ready to withdraw yet',
        body: 'It’s counted here, and will be ready by 25 Dec, 14:22.',
      },
    ],
  );
  assert.equal(
    held({ onItsWayMinor: '1' })[0].body,
    'It’s counted here. Withdraw shows it as soon as it’s ready.',
  );
  assert.deepEqual(
    held({ keptMinor: '5', refundHeldMinor: '7' }).map((n) => [n.id, n.minor]),
    [
      ['kept', '5'],
      ['refund', '7'],
    ],
  );
  assert.equal(
    held({ keptMinor: '5' })[0].body,
    'It’s counted here, and kept for you until you add your bank account.',
  );
});

test('the plan’s words use the rates and price in force, and leave out a price nobody read', () => {
  const rates = { freeBps: 500, proBps: 300 };
  assert.equal(
    proKeptLine(rates, 'week', '300000'),
    'Over the last 12 weeks. Pro takes 3% and Free takes 5%. Pro is ₦3,000 a month.',
  );
  assert.equal(
    proKeptLine({ freeBps: 450, proBps: 250 }, 'year', null),
    'Over the years. Pro takes 2.5% and Free takes 4.5%.',
  );
  assert.equal(
    freeProLine(rates, '300000'),
    'Pro takes 3% instead of 5%, and shows your best day and what changed each month. ₦3,000 a month.',
  );
  assert.equal(
    freeProLine(rates, null),
    'Pro takes 3% instead of 5%, and shows your best day and what changed each month.',
  );
});
