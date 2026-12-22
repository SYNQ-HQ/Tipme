'use client';
import { useCallback, useEffect, useState, type RefObject } from 'react';
import type { MonthlyRecapData } from '@tipme/contracts';
import { useRecipient } from '@/components/account/recipient-context';
import { usePanel } from '@/components/dashboard/use-panel';
import { usePaymentMode } from '@/components/payment-mode-context';
import { trackOwnPage } from '@/lib/analytics';
import { drawMonthCard } from '@/lib/month-card';
import { recapShareable } from '@/lib/month-share';
import { paymentModeCopy } from '@/lib/payment-mode-copy';
import {
  drawPosterCard,
  monthPosterCard,
  posterCardFont,
  recapTotalShown,
} from '@/lib/poster-share-card';
import { shareCardImage } from '@/lib/share-card-image';
import { totalOnCard } from '@/components/dashboard-poster/hidden-amount';

// A per-viewer convenience: whether this browser shows the total on the card. Nothing is sent.
const TOTAL_STORAGE_NAME = 'tipme.recapTotal.v1';
const readTotal = (poster: boolean) => {
  try {
    return recapTotalShown(localStorage.getItem(TOTAL_STORAGE_NAME), {
      poster,
    });
  } catch {
    return poster;
  }
};

/**
 * One month's recap and its card: the read, the "Show my total on the card" choice and the share
 * today's monthly recap made, moved here so the poster recap (behind the dashboard_poster switch)
 * calls the same ones. The card is drawn on `preview` whenever it changes.
 *
 * Today's recap (no `poster`) is unchanged: the square card, the total off unless switched on
 * (ProAdditions §5). With `poster` (owner, 13 Dec): the 4:5 poster card, the total on unless this
 * browser switched it off. With `hidden` (Hide balance on, G2 round 2) the total starts off until
 * it is switched on this visit.
 */
export function useMonthRecap(
  month: string,
  preview: RefObject<HTMLCanvasElement | null>,
  {
    poster = false,
    hidden = false,
  }: { poster?: boolean; hidden?: boolean } = {},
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
  const [stored] = useState(() => readTotal(poster));
  const [picked, setPicked] = useState<boolean | null>(null);
  const showTotal = totalOnCard(picked, hidden, stored);
  const setShowTotal = (on: boolean) => {
    setPicked(on);
    try {
      localStorage.setItem(TOTAL_STORAGE_NAME, on ? '1' : '0');
    } catch {
      // Only this browser's choice; the card still works without it.
    }
  };
  /** Draws the card on `canvas`: the poster's 4:5 card, or today's square one. */
  const draw = useCallback(
    async (
      canvas: HTMLCanvasElement,
      data: MonthlyRecapData,
      width?: number,
    ) => {
      if (!poster) {
        drawMonthCard(
          canvas,
          recapShareable(data, profile, { showTotal }),
          copy.weekCardSuffix,
          width,
        );
        return;
      }
      const font = await posterCardFont();
      drawPosterCard(canvas, monthPosterCard(data, profile, { showTotal }), {
        font,
        host: location.host,
        handleSuffix: copy.weekCardSuffix,
        width,
      });
    },
    [poster, profile, showTotal, copy.weekCardSuffix],
  );
  useEffect(() => {
    if (!recap || !preview.current) return;
    void draw(preview.current, recap, 540);
  }, [recap, draw, preview]);

  /**
   * `download` skips the share sheet (the poster card's "Download image"). An options object, so a
   * click event passed by `onClick={share}` can never switch it.
   */
  const share = async ({ download = false }: { download?: boolean } = {}) => {
    if (!recap) return;
    const canvas = document.createElement('canvas');
    await draw(canvas, recap);
    trackOwnPage('report_shared', {
      handle: profile.handle,
      surface: 'report',
    });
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
