'use client';
import { useSyncExternalStore } from 'react';

const WIDE = '(min-width: 861px)';
function onWidth(tell: () => void) {
  const query = window.matchMedia(WIDE);
  query.addEventListener('change', tell);
  return () => query.removeEventListener('change', tell);
}

/** Whether the redesign draws its two columns (its sheets change at the same width). */
export const useWide = (): boolean =>
  useSyncExternalStore(
    onWidth,
    () => window.matchMedia(WIDE).matches,
    () => false,
  );
