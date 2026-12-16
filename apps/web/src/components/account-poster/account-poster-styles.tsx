'use client';
import dynamic from 'next/dynamic';

/**
 * Loads account-poster.css only where a poster account page renders. Imported by the frame, the
 * sheet belonged to /recover, /verify-email and the other account routes, so each prefetch of a link
 * to them (sign in's "Can't get into your email?") preloaded it where nothing uses it, and Chrome
 * warned the preload went unused. Behind next/dynamic the sheet is linked, render-blocking, only in
 * the HTML of a page that shows the poster, as with the home page's sheets (marketing-sheet.tsx).
 */
const Sheet = dynamic(() => import('./account-poster-sheet'));

export function AccountPosterStyles() {
  return <Sheet />;
}
