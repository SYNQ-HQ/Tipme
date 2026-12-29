import '~/native/boot';
import { fireEvent, waitFor } from '@testing-library/react-native';
import { renderRouter, screen } from 'expo-router/testing-library';
import { Platform } from 'react-native';
import type {
  EarningsPeriodView,
  EarningsTrend,
  MonthlyRecapData,
  WeeklyReportData,
} from '@tipme/contracts';
import { writeAmountsHidden } from '@/components/dashboard-poster/hidden-amount';
import { apiFetch } from '@/lib/session-client';
import recorded from './made-up/data/me.json';
import { startOver } from './made-up';
import { open, wordsOn, ROUTES } from './open';

// The iPhone's own look has its own tests.
const onAndroid = Platform.OS === 'ios' ? test.skip : test;

const mockTaken = jest.fn<Promise<string>, []>();
jest.mock('react-native-view-shot', () => ({
  captureRef: () => mockTaken(),
}));
const WEEK = '/dashboard/reports/2026-W52';
afterEach(() => writeAmountsHidden(false));

onAndroid(
  'a week says what was kept, day by day, and counts its thank-yous',
  async () => {
    await open(WEEK);
    await waitFor(() =>
      expect(screen.getByTestId('week-total')).toHaveTextContent('₦25,850'),
    );
    await screen.findByRole('image', { name: /^What you kept each day\. Mon/ });
    const words = wordsOn(screen);
    expect(words).toContain('21 Dec to 27 Dec');
    expect(words).toContain('Friday');
    expect(words).toContain('8, 3 the week before');
    await waitFor(
      () =>
        expect(
          screen.getByRole('button', { name: /^8 thank-yous in one week/ }),
        ).toHaveTextContent(/8 thank-yous in one week/),
      { timeout: 5_000 },
    );
  },
  15_000,
);

onAndroid(
  'the picture holds only the count and the link, and says when it can’t be made',
  async () => {
    await open(WEEK);
    const picture = await screen.findByTestId('thank-you-picture', {
      includeHiddenElements: true,
    });
    expect(picture).toHaveTextContent(
      /^8 thank-yous in one week[\w.:]+\/@adaeze( · test mode)?$/,
    );
    mockTaken.mockRejectedValue(new Error('no picture'));
    await fireEvent.press(
      screen.getByRole('button', { name: 'Share picture' }),
    );
    await screen.findByText('We couldn’t make the picture. Please try again.');
  },
);

onAndroid('hidden amounts stay hidden on a week and a month', async () => {
  writeAmountsHidden(true);
  await open(WEEK);
  const chart = await screen.findByRole('image', { name: /each day/ });
  expect(chart).toHaveAccessibleName('What you kept each day. Amounts hidden');
  expect(wordsOn(screen)).not.toMatch(/₦\s?\d/);
  await screen.unmount();
  await open('/dashboard/reports/month/2026-11');
  await screen.findByTestId('month-total');
  expect(wordsOn(screen)).not.toMatch(/₦\s?\d/);
});

onAndroid(
  'a month is Pro’s: it says what was kept, and Free sees the way to Pro',
  async () => {
    await open('/dashboard/reports/month/2026-11');
    await waitFor(() =>
      expect(screen.getByTestId('month-total')).toHaveTextContent('₦6,650'),
    );
    await screen.findByRole('image', { name: /^Tips week by week: / });
    expect(wordsOn(screen)).toContain('16 to 22 Nov, 1 tip');
    await screen.unmount();
    startOver();
    await apiFetch('/v1/me/profile', {
      method: 'PATCH',
      body: { plan: 'free' },
    });
    await renderRouter(ROUTES, {
      initialUrl: '/dashboard/reports/month/2026-11',
    });
    await screen.findByText('The monthly recap comes with Pro');
    expect(screen.queryByTestId('month-total')).toBeNull();
  },
);

onAndroid('a week that isn’t finished, or isn’t one, says so', async () => {
  await open('/dashboard/reports/2099-W01');
  await screen.findByText('We couldn’t find that week');
  await screen.unmount();
  await open('/dashboard/reports/soon');
  await screen.findByText('We couldn’t find that week');
});

/** Runs with the phone's clock at another moment. */
async function at(moment: number, run: () => Promise<void>) {
  const RealDate = Date;
  globalThis.Date = class extends RealDate {
    constructor(...given: [] | [number]) {
      if (given.length) super(...given);
      else super(moment);
    }
    static override now = () => moment;
  } as typeof Date;
  try {
    startOver();
    await run();
  } finally {
    globalThis.Date = RealDate;
  }
}
const get = async <T,>(path: string) => {
  const read = await apiFetch<T>(path);
  if (!read.ok) throw new Error(`${path}: ${read.code}`);
  return read.data;
};
const RECORDED = Date.UTC(2026, 11, 28, 9);
const WEEK_MS = 7 * 86_400_000;

test('five weeks on, every month and week offered to look back on has tips', () =>
  at(RECORDED + 5 * WEEK_MS, async () => {
    const [latest] = await get<{ week: string }[]>('/v1/me/reports');
    const week = await get<WeeklyReportData>(`/v1/me/reports/${latest?.week}`);
    expect(week).toMatchObject({ week: '2027-W04', tipCount: 8 });
    const [month] = await get<{ month: string }[]>('/v1/me/recaps');
    expect(month?.month).toBe('2027-01');

    // Earnings: from this month, back through each that says "See your … recap".
    let view = await get<EarningsPeriodView>(
      '/v1/me/earnings/period?period=month',
    );
    expect(view).toMatchObject({ from: '2027-02-01', complete: false });
    const offered: string[] = [];
    while (view.hasEarlier) {
      const before = new Date(Date.parse(view.from) - 86_400_000);
      view = await get<EarningsPeriodView>(
        `/v1/me/earnings/period?period=month&at=${before.toISOString().slice(0, 10)}`,
      );
      const name = view.from.slice(0, 7);
      const recap = await get<MonthlyRecapData>(`/v1/me/recaps/${name}`);
      expect(recap.tipCount).toBe(view.tips);
      expect(recap.tipCount).toBeGreaterThan(0);
      expect(recap.bestWeek?.from.slice(0, 7)).toBe(name);
      offered.push(name);
    }
    expect(offered).toEqual(['2027-01', '2026-12']);
    const trend = await get<EarningsTrend>('/v1/me/earnings/trend?unit=month');
    expect(trend.points.at(-1)?.from).toBe('2027-02-01');
    expect(trend.points.reduce((sum, point) => sum + point.tips, 0)).toBe(16);
  }));

test('on the day it was recorded, the chart is the recorded one', () =>
  at(RECORDED, async () => {
    for (const unit of ['week', 'month', 'year'] as const) {
      const path = `/v1/me/earnings/trend?unit=${unit}` as const;
      expect(await get(path)).toEqual(recorded[path].data);
    }
  }));
