'use client';
import dynamic from 'next/dynamic';

/**
 * The poster account pages' stylesheet (entry-poster.css), loaded only where a poster sign-in or
 * sign-up renders. Imported by the page it would be linked with the route, and every prefetch of a
 * link to /sign-in or /sign-up (the header, from every page) would preload it where nothing uses
 * it, and with the switch off too. Behind next/dynamic it is linked, render-blocking, only in the
 * poster page's own HTML, as the home page's sheets are (components/marketing/marketing-sheet.tsx).
 * The dashboard layout links it for the poster welcome (A6–A7) with the other poster sheets.
 */
const Sheet = dynamic(() => import('./entry-sheet-css'));

export function EntrySheet() {
  return <Sheet />;
}
