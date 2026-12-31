'use client';
import { useEffect, useRef, useState } from 'react';
import type { BrowserLockOn, BrowserLockView } from '@tipme/contracts';
import { lastUsed, noteOff, noteOpen } from '@/lib/browser-lock';
import { apiFetch } from '@/lib/session-client';

const LOCK = '/v1/me/browser-lock';

/** Settings: whether this browser locks when it is left. `on` is null when there is nothing to show. */
export function useWebsiteLock() {
  const [on, setOn] = useState<boolean | null>(null);
  const saving = useRef(false);
  useEffect(() => {
    let live = true;
    void apiFetch<BrowserLockView>(LOCK).then((answer) => {
      if (!live || !answer.ok || answer.data.locked) return;
      setOn(answer.data.on);
      // A browser that lost its note (its storage was cleared) starts watching again.
      if (!answer.data.on) noteOff();
      else if (lastUsed() === null) noteOpen();
    });
    return () => {
      live = false;
    };
  }, []);
  const turn = async (next: boolean): Promise<boolean> => {
    if (saving.current) return false;
    saving.current = true;
    const answer = await apiFetch<BrowserLockOn>(LOCK, {
      method: 'PUT',
      body: { on: next },
    });
    saving.current = false;
    if (!answer.ok) return false;
    if (answer.data.on) noteOpen();
    else noteOff();
    setOn(answer.data.on);
    return true;
  };
  return { on, turn };
}
