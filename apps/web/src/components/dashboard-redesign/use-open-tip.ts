'use client';
import { usePathname } from 'next/navigation';
import { useCallback, useEffect, useRef } from 'react';

/** The tip a /dashboard/tips/<id> path names, or null on the list. */
const tipIdOf = (path: string) =>
  /^\/dashboard\/tips\/([^/]+)\/?$/.exec(path)?.[1] ?? null;

/**
 * Which tip's sheet is open. The address says it, so a tap, Back and a shared link all agree. A tap
 * adds an entry to the history and closing goes back over it; a link's own entry is replaced, so
 * closing never leaves the dashboard. Focus goes back to what opened the sheet.
 */
export function useOpenTip(linked?: string) {
  const path = usePathname();
  const tipId = path ? tipIdOf(path) : (linked ?? null);
  const opener = useRef<HTMLElement | null>(null);
  const wasOpen = useRef(false);
  // One close at a time: a second Escape before Back has landed must not go back again.
  const closing = useRef(false);
  const pushed = useRef(new Set<string>());
  const now = useRef<string | null>(null);
  useEffect(() => {
    now.current = tipId;
    closing.current = false;
    if (wasOpen.current && !tipId) {
      if (opener.current?.isConnected) opener.current.focus();
      opener.current = null;
    }
    wasOpen.current = tipId !== null;
  }, [tipId]);

  const open = useCallback((id: string, from: HTMLElement) => {
    opener.current = from;
    pushed.current.add(id);
    history.pushState(null, '', `/dashboard/tips/${id}`);
  }, []);
  const close = useCallback(() => {
    if (closing.current) return;
    closing.current = true;
    if (now.current && pushed.current.has(now.current)) history.back();
    else history.replaceState(null, '', '/dashboard/tips');
  }, []);
  return { tipId, open, close };
}
