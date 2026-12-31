import '~/native/boot';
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

const mockTaken = jest.fn<Promise<string>, []>();
jest.mock('react-native-view-shot', () => ({
  captureRef: () => mockTaken(),
}));
afterEach(() => writeAmountsHidden(false));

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
