'use client';
import dynamic from 'next/dynamic';

/**
 * Loads business-poster.css only where a poster business page renders (the public board's B1–B3,
 * 16 Dec 2026), as account-poster-styles.tsx does. Imported by the page, the sheet would be linked
 * with the route, and with the dashboard_poster switch off today's page would preload a sheet it
 * never uses (Chrome warns: tests/e2e/preload-warnings.spec.ts). Behind next/dynamic it is linked,
 * render-blocking, only in the HTML of a page that shows the poster.
 */
const Sheet = dynamic(() => import('./business-poster-sheet'));

export function BusinessPosterStyles() {
  return <Sheet />;
}
