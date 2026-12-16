'use client';
import dynamic from 'next/dynamic';

/**
 * Loads account-poster.css only where a poster account page renders. Imported by the page (or the
 * frame), the sheet would be linked with the route, and every prefetch of a link to it (the
 * header's Sign in, sign in's "Can't get into your email?") would preload it where nothing uses it,
 * and with the switch off too: Chrome warns the preload went unused. Behind next/dynamic it is
 * linked, render-blocking, only in the HTML of a page that shows the poster, as the home page's
 * sheets are (components/marketing/marketing-sheet.tsx). The dashboard layout links it for the
 * poster welcome (A6–A7) with the other poster sheets.
 */
const Sheet = dynamic(() => import('./account-poster-sheet'));

export function AccountPosterStyles() {
  return <Sheet />;
}
