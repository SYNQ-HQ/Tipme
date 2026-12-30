import type { EarningsPeriodView, EarningsTrendPoint } from '@tipme/contracts';
import {
  barsOf,
  bestOf,
  changeLine,
  nameOf,
  rangeOf,
  spanName,
  weekCode,
} from '~/earnings/look';

const view = (over: Partial<EarningsPeriodView>): EarningsPeriodView => ({
  currency: 'NGN',
  period: 'week',
  from: '2026-12-21',
  to: '2026-12-24',
  complete: false,
  netMinor: '300000',
  tips: 2,
  averageMinor: '150000',
  previous: {
    from: '2026-12-14',
    to: '2026-12-17',
    netMinor: '100000',
    tips: 1,
    averageMinor: '100000',
  },
  changePct: 200,
  byWeekday: [0, 0, 0, 0, 0, 0, 0],
  bestDay: null,
  repeatSupporters: 0,
  notes: [],
  hasEarlier: true,
  ...over,
});
const month = view({ period: 'month', from: '2026-12-01', to: '2026-12-24' });
const year = view({ period: 'year', from: '2026-01-01', to: '2026-12-24' });

test('the stretch on screen is called what a person calls it', () => {
  expect(nameOf(view({}))).toBe('This week');
  expect(nameOf(view({ complete: true }))).toBe('Week of 21 Dec');
  expect(nameOf(month)).toBe('December');
  expect(nameOf({ ...month, from: '2025-11-01', complete: true })).toBe(
    'November 2025',
  );
  expect(nameOf(year)).toBe('2026');
});

test('what changed is an amount, against the same days while it isn’t over', () => {
  expect(changeLine(view({}))).toBe('₦2,000 more than the same days last week');
  expect(changeLine({ ...month, netMinor: '40000' })).toBe(
    '₦600 less than the same days last month',
  );
  expect(changeLine(year)).toBe('₦2,000 more than the same days last year');
  expect(changeLine({ ...view({}), netMinor: '100000' })).toBe(
    'The same as the same days last week',
  );
  const over = { complete: true };
  expect(changeLine(view(over))).toBe('₦2,000 more than the week before');
  expect(
    changeLine({
      ...month,
      ...over,
      previous: { ...month.previous, from: '2026-11-01' },
    }),
  ).toBe('₦2,000 more than November');
  // Nothing to measure it against: only what the amount is.
  expect(
    changeLine(
      view({ previous: { ...view({}).previous, tips: 0, netMinor: '0' } }),
    ),
  ).toBe('You kept, after TipMe’s fee');
});

test('a week’s bars are its days, from the tips that add up to it', () => {
  const tips = [
    { at: '2026-12-21T09:00:00Z', netMinor: '100000' },
    // Wednesday in Lagos, still Tuesday at Greenwich.
    { at: '2026-12-22T23:30:00Z', netMinor: '200000' },
  ];
  const bars = barsOf(view({}), { state: 'read', tips }, null);
  expect(bars?.map((bar) => bar.label)).toEqual([
    'Mon',
    'Tue',
    'Wed',
    'Thu',
    'Fri',
    'Sat',
    'Sun',
  ]);
  expect(bars?.map((bar) => bar.minor)).toEqual([
    '100000',
    '0',
    '200000',
    '0',
    '0',
    '0',
    '0',
  ]);
  expect(bestOf(view({}), bars)).toEqual({
    label: 'Best day',
    value: 'Wednesday',
  });
  // One tip missing: no picture is drawn of it.
  expect(
    barsOf(view({}), { state: 'read', tips: tips.slice(1) }, null),
  ).toBeNull();
  expect(barsOf(view({}), { state: 'partial' }, null)).toBeNull();
  expect(barsOf(view({}), null, null)).toBeNull();
});

test('a month’s bars are its weeks, and the best is named by its days', () => {
  const tips = [
    { at: '2026-12-02T09:00:00Z', netMinor: '100000' },
    { at: '2026-12-23T09:00:00Z', netMinor: '200000' },
  ];
  const bars = barsOf(month, { state: 'read', tips }, null);
  expect(bars?.map((bar) => bar.label)).toEqual([
    '1–6',
    '7–13',
    '14–20',
    '21–27',
    '28–31',
  ]);
  expect(bestOf(month, bars)).toEqual({
    label: 'Best week',
    value: '21 to 27 December',
  });
});

test('a year’s bars are its twelve months, and only when they add up', () => {
  const point = (
    from: string,
    netMinor: string,
    tips: number,
  ): EarningsTrendPoint => ({ from, netMinor, tips, complete: true });
  const points = [
    point('2025-12-01', '900000', 9),
    point('2026-11-01', '100000', 1),
    point('2026-12-01', '200000', 1),
  ];
  const bars = barsOf(year, null, points);
  expect(bars).toHaveLength(12);
  expect(bars?.map((bar) => bar.label).join('')).toBe('JFMAMJJASOND');
  expect(bars?.[10]).toMatchObject({ name: 'November', minor: '100000' });
  expect(bestOf(year, bars)).toEqual({
    label: 'Best month',
    value: 'December',
  });
  expect(barsOf(year, null, points.slice(2))).toBeNull();
});

test('nothing kept is no bars and no best', () => {
  const none = view({ netMinor: '0', tips: 0 });
  const bars = barsOf(none, { state: 'read', tips: [] }, null);
  expect(bars).toHaveLength(7);
  expect(bars?.some((bar) => bar.best)).toBe(false);
  expect(bestOf(none, bars)).toBeNull();
  // Without the bars, the server's own best day still counts.
  expect(bestOf(view({ bestDay: { weekday: 3, tips: 5 } }), null)).toEqual({
    label: 'Best day',
    value: 'Thursday',
  });
});

test('the days asked for start at midnight in Lagos', () => {
  expect(rangeOf(view({}))).toEqual({
    start: Date.parse('2026-12-20T23:00:00Z'),
    end: Date.parse('2026-12-27T23:00:00Z'),
  });
  expect(rangeOf(month)).toEqual({
    start: Date.parse('2026-11-30T23:00:00Z'),
    end: Date.parse('2026-12-31T23:00:00Z'),
  });
  expect(rangeOf(year)).toBeNull();
});

test('a week has its own code, also around New Year', () => {
  expect(weekCode('2026-12-21')).toBe('2026-W52');
  expect(weekCode('2026-12-28')).toBe('2026-W53');
  expect(weekCode('2027-01-04')).toBe('2027-W01');
});

test('what stands for the longer stretch says how long it is', () => {
  expect(spanName('week', '2026-10-12')).toBe('Last 12 weeks');
  expect(spanName('month', '2026-01-01')).toBe('Last 12 months');
  expect(spanName('year', '2026-01-01')).toBe('Since 2026');
  expect(spanName('all', '2026-10-27')).toBe('All time');
});
