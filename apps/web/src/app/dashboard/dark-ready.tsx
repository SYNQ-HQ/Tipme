'use client';
import { createContext, useContext, useEffect } from 'react';

// A page that is not in dashboard-nav's DARK_READY list but is built for the dark theme (the
// dashboard's 404, whose path is unknown by definition) says so here; the poster frame then shows
// the saved theme on it, and goes back to light when the page goes.
export const DarkReadyContext = createContext<(on: boolean) => void>(() => {});

export function useDarkReadyPage(): void {
  const set = useContext(DarkReadyContext);
  useEffect(() => {
    set(true);
    return () => set(false);
  }, [set]);
}
