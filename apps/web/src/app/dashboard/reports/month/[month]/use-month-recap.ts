'use client';
import { useEffect, useState, type RefObject } from 'react';
import type { MonthlyRecapData } from '@tipme/contracts';
import { useRecipient } from '@/components/account/recipient-context';
import { usePanel } from '@/components/dashboard/use-panel';
import { usePaymentMode } from '@/components/payment-mode-context';
import { track } from '@/lib/analytics';
import { drawMonthCard } from '@/lib/month-card';
import { recapShareable } from '@/lib/month-share';
import { paymentModeCopy } from '@/lib/payment-mode-copy';
import { shareCardImage } from '@/lib/share-card-image';

// A per-viewer convenience: whether this browser shows the total on the card. Nothing is sent.
const TOTAL_STORAGE_NAME = 'tipme.recapTotal.v1';
const readTotal = () => {
  try {
    return localStorage.getItem(TOTAL_STORAGE_NAME) === '1';
  } catch {
    return false;
  }
};

/**
 * One month's recap and its card: the read, the "Show my total on the card" choice (off unless
 * switched on, ProAdditions §5) and the share today's monthly recap made, moved here unchanged so
 * the poster recap (behind the dashboard_poster switch) calls the same ones. The card is drawn on
 * `preview` whenever it changes.
 */
export function useMonthRecap(
  month: string,
  preview: RefObject<HTMLCanvasElement | null>,
) {
  const { profile } = useRecipient();
  const copy = paymentModeCopy(usePaymentMode());
  const pro = profile.plan === 'pro';
  const {
    data: recap,
    error,
    failedStatus,
    reload,
  } = usePanel<MonthlyRecapData>(`/v1/me/recaps/${encodeURIComponent(month)}`);
  // The dashboard renders only in the browser (dashboard-shell), so this reads no server value.
  const [showTotal, setShowTotalState] = useState(readTotal);
  const setShowTotal = (on: boolean) => {
    setShowTotalState(on);
    try {
      localStorage.setItem(TOTAL_STORAGE_NAME, on ? '1' : '0');
    } catch {
      // Only this browser's choice; the card still works without it.
    }
  };
  useEffect(() => {
    if (!recap || !preview.current) return;
    drawMonthCard(
      preview.current,
      recapShareable(recap, profile, { showTotal }),
      copy.weekCardSuffix,
      540,
    );
  }, [recap, profile, showTotal, copy.weekCardSuffix, preview]);

  /**
   * `download` skips the share sheet (the poster card's "Download image"). An options object, so a
   * click event passed by `onClick={share}` can never switch it.
   */
  const share = async ({ download = false }: { download?: boolean } = {}) => {
    if (!recap) return;
    const canvas = document.createElement('canvas');
    drawMonthCard(
      canvas,
      recapShareable(recap, profile, { showTotal }),
      copy.weekCardSuffix,
    );
    track('report_shared', { surface: 'report' });
    await shareCardImage(
      canvas,
      `tipme-month-${recap.month}.png`,
      'My month on TipMe',
      download,
    );
  };

  return {
    profile,
    pro,
    recap,
    error,
    failedStatus,
    reload,
    showTotal,
    setShowTotal,
    share,
  };
}
