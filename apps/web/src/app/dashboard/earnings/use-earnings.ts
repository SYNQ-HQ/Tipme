'use client';
import { useState } from 'react';
import type {
  DashboardSummary,
  EarningsPeriod,
  EarningsFigures,
  EarningsPeriodView,
  EarningsSummary,
  EarningsTrend,
  MyPro,
} from '@tipme/contracts';
import { useRecipient } from '@/components/account/recipient-context';
import { usePanel } from '@/components/dashboard/use-panel';
import { apiDownload } from '@/lib/session-client';

// Today's Earnings page and the poster Earnings (behind dashboard_poster) both call these hooks, so
// the reads, the plan check and the CSV request are the same; each file only shows them.

const shift = (date: string, days: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000)
    .toISOString()
    .slice(0, 10);

/** The page's basics: the plan, the totals, what TipMe holds, and the CSV download. */
export function useEarnings() {
  const { profile } = useRecipient();
  const pro = profile.plan === 'pro';
  const [download, setDownload] = useState('');
  const summary = usePanel<EarningsSummary>('/v1/me/earnings', {
    live: ['tips.changed'],
  });
  // You collect (spec §2.1): what TipMe holds for them, kept or on its way; "0" for everyone else.
  const held = usePanel<DashboardSummary>('/v1/me/dashboard', {
    live: ['tips.changed', 'withdrawals.changed'],
  }).data;
  const downloadCsv = async () => {
    setDownload('Preparing your file…');
    const day = new Date().toISOString().slice(0, 10);
    const result = await apiDownload(
      '/v1/me/exports/tips.csv',
      `tipme-tips-${day}.csv`,
    );
    setDownload(
      result.ok
        ? 'Downloaded.'
        : 'We couldn’t prepare the file. Please try again.',
    );
  };
  return { pro, summary, held, download, downloadCsv };
}

/** The 12 weeks or 12 months chart, or the years with tips (Pro). */
export function useEarningsTrend() {
  const [unit, setUnit] = useState<'week' | 'month' | 'year'>('week');
  const trend = usePanel<EarningsTrend>(`/v1/me/earnings/trend?unit=${unit}`, {
    live: ['tips.changed'],
  });
  return { unit, setUnit, trend };
}

/** One week, month or year, stepped earlier and later (Pro). */
export function useEarningsPeriod(initial: EarningsPeriod = 'month') {
  const [period, setPeriod] = useState<EarningsPeriod>(initial);
  const [at, setAt] = useState<string | null>(null);
  const panel = usePanel<EarningsPeriodView>(
    `/v1/me/earnings/period?period=${period}${at ? `&at=${at}` : ''}`,
    { live: ['tips.changed'] },
  );
  const view = panel.data;
  const step = (direction: -1 | 1) => {
    if (!view) return;
    setAt(direction < 0 ? shift(view.from, -1) : shift(view.to, 1));
  };
  const choose = (value: EarningsPeriod) => {
    setPeriod(value);
    setAt(null);
  };
  return { period, at, choose, panel, view, step };
}

/** The figures under the chart for the chart's own span, or `all` (Free's; poster Earnings only). */
export function useEarningsFigures(unit: 'week' | 'month' | 'year' | 'all') {
  return usePanel<EarningsFigures>(`/v1/me/earnings/figures?unit=${unit}`, {
    live: ['tips.changed'],
  });
}

/** Pro's monthly price in kobo, for the words under "Pro kept"; null until it is read. */
export function useProPriceMinor(): string | null {
  const pro = usePanel<MyPro>('/v1/me/pro');
  return pro.data?.price?.amountMinor ?? null;
}
