'use client';
import { useEffect, useRef, useState } from 'react';
import type {
  ActivityRow,
  MyTipDetail,
  NotificationPrefsView,
} from '@tipme/contracts';
import { momentsOnNow } from '@/components/dashboard-poster/device-prefs';
import type { LandedTip } from '@/components/dashboard-poster/withdraw/tip-act';
import { activityStates, landedTip } from '@/lib/money-moments';
import { popupPrefsFrom } from '@/lib/popup-prefs';
import { apiFetch } from '@/lib/session-client';

/**
 * The tip-arriving moment's trigger (MOTION §4: "Trigger on the real cleared-tip event"): Home's
 * own activity list, re-read on the tips.changed live signal, compared with the read before it.
 * A tip the API now calls paid that was not paid (or not listed) before opens the act; never on
 * the first read. Only then are two existing reads made: the tip itself (its note, only when it
 * may be shown) and the pop-up switches, so details hidden in pop-ups (Settings) stay hidden. A
 * read that fails hides the details (POPUP_PREFS_UNKNOWN) and falls back to the list's row.
 */
export function useTipMoment(
  rows: readonly ActivityRow[] | null,
  /** The balance Home shows now, in kobo. */
  balanceMinor: bigint | null,
): { tip: LandedTip | null; close: () => void } {
  const [tip, setTip] = useState<LandedTip | null>(null);
  const seen = useRef<Map<string, string> | null>(null);
  // The balance that was on screen with the list before this one.
  const balanceThen = useRef<bigint | null>(null);
  const balanceNow = useRef(balanceMinor);
  useEffect(() => {
    balanceNow.current = balanceMinor;
  });
  const open = useRef(false);
  useEffect(() => {
    open.current = tip !== null;
  });
  // A later list read never cancels a moment already on its way; leaving Home does.
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    if (!rows) return;
    const landed = landedTip(seen.current, rows);
    seen.current = activityStates(rows);
    const from = balanceThen.current ?? balanceNow.current ?? BigInt(0);
    balanceThen.current = balanceNow.current;
    // One moment at a time, never over another dialog (a sheet the person is using), and never
    // once the person turned money moments off (Settings, On this device). What was seen is
    // still remembered, so turning them on again never replays an old tip.
    if (
      !landed ||
      !momentsOnNow() ||
      open.current ||
      document.querySelector('dialog[open]')
    )
      return;
    void Promise.all([
      apiFetch<MyTipDetail>(`/v1/me/tips/${encodeURIComponent(landed.id)}`),
      apiFetch<NotificationPrefsView>('/v1/me/notification-preferences'),
    ]).then(([detail, prefs]) => {
      if (!mounted.current || open.current) return;
      const { hideTipDetailsInPopups } = popupPrefsFrom(prefs);
      const read = detail.ok ? detail.data : null;
      setTip({
        tipId: landed.id,
        grossMinor: BigInt(read?.grossMinor ?? landed.amountMinor),
        supporter: read ? read.supporterLabel : landed.supporterLabel,
        note: read && !read.messageHidden ? read.message : null,
        hideDetails: hideTipDetailsInPopups,
        fromMinor: from,
      });
    });
  }, [rows]);

  return { tip, close: () => setTip(null) };
}
