'use client';
import { useSyncExternalStore } from 'react';
import { readRopeMode, writeRopeMode } from '@/lib/poster-tips';

// The ropes-or-wall choice, kept in this browser (reference STATE.rope, "tm-tips-ropes"). Every
// reader on the page follows the same choice; the server render and first paint show ropes.

const listeners = new Set<() => void>();

function subscribe(onChange: () => void) {
  listeners.add(onChange);
  window.addEventListener('storage', onChange);
  return () => {
    listeners.delete(onChange);
    window.removeEventListener('storage', onChange);
  };
}

const read = () => {
  try {
    return readRopeMode(localStorage);
  } catch {
    return true;
  }
};

/** `[ropes, setRopes]`: ropes on (default) or the wall. */
export function useRopeMode(): [boolean, (on: boolean) => void] {
  const ropes = useSyncExternalStore(subscribe, read, () => true);
  const set = (on: boolean) => {
    try {
      writeRopeMode(localStorage, on);
    } catch {
      // Storage blocked: the choice lasts until the page is left.
    }
    listeners.forEach((listener) => listener());
  };
  return [ropes, set];
}
