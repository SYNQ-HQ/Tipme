'use client';
import { createContext, useCallback, useSyncExternalStore } from 'react';
import {
  readCursor,
  readMomentsOn,
  writeCursor,
  writeMomentsOn,
  type PosterCursor,
} from '@/lib/dashboard-prefs';
import { hintDone } from './hints';

// The poster dashboard's "On this device" choices (fix batch C, owner 14 Dec 2026): money moments
// and the cursor, kept in this browser as the sound toggle keeps its own (sound-toggle.tsx). A
// change reaches every reader in this tab at once, and other tabs through the storage event.

/** True inside the poster frame: Settings shows "On this device" only there. */
export const PosterOnContext = createContext(false);

const listeners = new Set<() => void>();
const storage = () => (typeof window === 'undefined' ? null : localStorage);

function subscribe(onChange: () => void) {
  listeners.add(onChange);
  window.addEventListener('storage', onChange);
  return () => {
    listeners.delete(onChange);
    window.removeEventListener('storage', onChange);
  };
}

const tell = () => listeners.forEach((listener) => listener());

/** Whether the pop-up money moments may play now (read when one is about to open). */
export const momentsOnNow = () => readMomentsOn(storage());

export function useMomentsOn(): [boolean, (on: boolean) => void] {
  const on = useSyncExternalStore(subscribe, momentsOnNow, () => true);
  const set = useCallback((next: boolean) => {
    writeMomentsOn(storage(), next);
    hintDone('H12');
    tell();
  }, []);
  return [on, set];
}

const cursorNow = () => readCursor(storage());

export function usePosterCursor(): [PosterCursor, (c: PosterCursor) => void] {
  const cursor = useSyncExternalStore<PosterCursor>(
    subscribe,
    cursorNow,
    () => 'heart',
  );
  const set = useCallback((next: PosterCursor) => {
    writeCursor(storage(), next);
    hintDone('H13');
    tell();
  }, []);
  return [cursor, set];
}
