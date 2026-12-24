'use client';
import { useCallback, useSyncExternalStore } from 'react';
import { LOOK_KEY, parseLook, type Look } from '@/lib/dashboard-redesign';

// Who to tell when the look changes in this tab (storage events only reach other tabs).
const listeners = new Set<() => void>();
// The look chosen on this visit, for a browser that refuses storage.
let picked: Look | null = null;

function read(): Look {
  if (picked) return picked;
  try {
    return parseLook(localStorage.getItem(LOOK_KEY));
  } catch {
    return 'purple';
  }
}

function subscribe(onChange: () => void) {
  // Another tab's choice replaces this visit's.
  const onStorage = (event: StorageEvent) => {
    if (event.key !== null && event.key !== LOOK_KEY) return;
    picked = null;
    onChange();
  };
  listeners.add(onChange);
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(onChange);
    window.removeEventListener('storage', onStorage);
  };
}

/** The dashboard's look (purple, light or dark), kept in this browser. Purple on the server. */
export function useLook(): [Look, (look: Look) => void] {
  const look = useSyncExternalStore<Look>(subscribe, read, () => 'purple');
  const choose = useCallback((next: Look) => {
    picked = next;
    try {
      localStorage.setItem(LOOK_KEY, next);
    } catch {
      // Storage refused (private mode): the choice lasts until the page is left.
    }
    listeners.forEach((listener) => listener());
  }, []);
  return [look, choose];
}
