'use client';
import { useCallback } from 'react';
import type { WeeklyReportData } from '@tipme/contracts';
import { useRecipient } from '@/components/account/recipient-context';
import { usePanel } from '@/components/dashboard/use-panel';
import { useWeekNotes } from '@/components/dashboard/week-notes';
import { usePaymentMode } from '@/components/payment-mode-context';
import { track } from '@/lib/analytics';
import { paymentModeCopy } from '@/lib/payment-mode-copy';
import { shareCardImage } from '@/lib/share-card-image';
import { drawWeekCard } from '@/lib/week-card';
import { shareableWeek } from '@/lib/week-share';

/**
 * One week's report, its notes and its card: the reads and the share today's weekly report made,
 * moved here unchanged so the poster report (behind the dashboard_poster switch) calls the same
 * ones. `showTotal` is the poster's "Show my total on the card"; today's page never passes it, so
 * its card keeps the total.
 */
export function useWeekReport(week: string) {
  const { profile } = useRecipient();
  const copy = paymentModeCopy(usePaymentMode());
  // One loader: data, error and reload(). A failed refresh keeps the week on screen.
  const { data: report, error } = usePanel<WeeklyReportData>(
    `/v1/me/reports/${encodeURIComponent(week)}`,
    // A week opened before its report was made shows it when the weekly job makes it.
    { live: ['reports.changed'] },
  );
  const notes = useWeekNotes(week);

  /** Draws the card (from shareable fields only) on `canvas`. */
  const drawCard = useCallback(
    (canvas: HTMLCanvasElement, showTotal = true, size?: number) => {
      if (!report) return;
      drawWeekCard(
        canvas,
        shareableWeek(report, profile, { showTotal }),
        copy.weekCardSuffix,
        size,
      );
    },
    [report, profile, copy.weekCardSuffix],
  );

  /**
   * `showTotal` (on unless switched off) is the poster's "Show my total on the card"; `download`
   * skips the share sheet (the poster card's "Download image"). An options object, so a click
   * event passed by `onClick={share}` can never switch either.
   */
  const share = async ({
    showTotal = true,
    download = false,
  }: { showTotal?: boolean; download?: boolean } = {}) => {
    if (!report) return;
    const canvas = document.createElement('canvas');
    drawCard(canvas, showTotal);
    track('report_shared', { surface: 'report' });
    await shareCardImage(
      canvas,
      `tipme-week-${report.week}.png`,
      'My week on TipMe',
      download,
    );
  };

  return { profile, report, error, notes, drawCard, share };
}
