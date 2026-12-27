'use client';
import { useCallback, useEffect, useRef } from 'react';

/**
 * A sheet the address names, so a tap, Back and a shared link all agree. A tap adds an entry to the
 * history and closing goes back over it; a link's own entry is replaced, so closing never leaves the
 * dashboard. Focus goes back to what opened the sheet.
 */
export function useAddressSheet(
  /** What the address names now; null for none. */
  shown: string | null,
  /** The address with this one open, or with none. Read when it is needed. */
  addressOf: (id: string | null) => string,
) {
  const opener = useRef<HTMLElement | null>(null);
  const wasOpen = useRef(false);
  // One close at a time: a second Escape before Back has landed must not go back again.
  const closing = useRef(false);
  const pushed = useRef(new Set<string>());
  const now = useRef<string | null>(null);
  useEffect(() => {
    now.current = shown;
    closing.current = false;
    if (wasOpen.current && !shown) {
      if (opener.current?.isConnected) opener.current.focus();
      opener.current = null;
    }
    wasOpen.current = shown !== null;
  }, [shown]);

  const open = useCallback(
    (id: string, from: HTMLElement) => {
      opener.current = from;
      pushed.current.add(id);
      history.pushState(null, '', addressOf(id));
    },
    [addressOf],
  );
  const close = useCallback(() => {
    if (closing.current) return;
    closing.current = true;
    if (now.current && pushed.current.has(now.current)) history.back();
    else history.replaceState(null, '', addressOf(null));
  }, [addressOf]);
  return { open, close };
}
