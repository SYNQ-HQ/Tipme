'use client';
import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * A checkout sheet that is a history entry, so Back closes it (Escape and the X close it too), and
 * focus goes back to what opened it. Shared by the poster Pro and Business Pro. `onClose` runs on
 * every close.
 */
export function useSheetHistory(onClose: () => void): {
  sheet: boolean;
  openSheet: () => void;
  closeSheet: () => void;
} {
  const [sheet, setSheet] = useState(false);
  const opener = useRef<HTMLElement | null>(null);
  const pushed = useRef(false);
  const closed = useRef(onClose);
  useEffect(() => {
    closed.current = onClose;
  });

  const openSheet = useCallback(() => {
    const active = document.activeElement;
    opener.current = active instanceof HTMLElement ? active : null;
    history.pushState(null, '', window.location.href);
    pushed.current = true;
    setSheet(true);
  }, []);
  const closeSheet = useCallback(() => {
    setSheet(false);
    closed.current();
    if (pushed.current) {
      pushed.current = false;
      history.back();
    }
    // The dialog gives focus back for Escape; a close from the X or the backdrop does it here.
    const el = opener.current;
    if (el?.isConnected) el.focus();
  }, []);
  useEffect(() => {
    if (!sheet) return;
    const onPop = () => {
      pushed.current = false;
      setSheet(false);
      closed.current();
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [sheet]);

  return { sheet, openSheet, closeSheet };
}
