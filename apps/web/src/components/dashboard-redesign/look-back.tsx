'use client';
import type { MonthlyRecapListItem, WeeklyReportData } from '@tipme/contracts';
import { usePanel } from '@/components/dashboard/use-panel';
import { monthNameOf } from '@/lib/month-share';
import { GoRow } from './parts';

/** The newest week and month to look back on, on Home and Earnings. Nothing while there is none. */
export function LookBackRows({ pro }: { pro: boolean }) {
  const reports = usePanel<{ week: string; data: WeeklyReportData }[]>(
    '/v1/me/reports',
    { live: ['reports.changed'] },
  );
  const week = reports.data?.[0]?.week ?? null;
  return (
    <>
      {week && (
        <GoRow
          title="Your week"
          small="What came in, and a card to share"
          href={`/dashboard/reports/${week}`}
        />
      )}
      {pro ? (
        <MonthRow />
      ) : (
        <GoRow
          title="Your month"
          small="A longer look back. Comes with Pro"
          href="/dashboard/pro"
        />
      )}
    </>
  );
}

/** The newest month, once there is one (Pro). */
export function MonthRow() {
  const recaps = usePanel<MonthlyRecapListItem[]>('/v1/me/recaps');
  const latest = recaps.data?.[0];
  if (!latest) return null;
  return (
    <GoRow
      title="Your month"
      small={`A longer look back at ${monthNameOf(latest.month)}`}
      href={`/dashboard/reports/month/${latest.month}`}
    />
  );
}
