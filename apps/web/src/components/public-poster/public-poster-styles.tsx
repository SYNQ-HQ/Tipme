'use client';
import dynamic from 'next/dynamic';

/**
 * Loads public-poster.css only where one of these posters renders (/pro, the 404s, the
 * unsubscribe page), as account-poster-styles.tsx does: behind next/dynamic it is linked,
 * render-blocking, only in the HTML of a page that shows the poster, so a prefetch of /pro (the
 * header's Pro link) never preloads it, and with the switch off nothing is linked at all. The error
 * screens load it with their lazily imported poster (broke-poster.tsx).
 */
const Sheet = dynamic(() => import('./public-poster-sheet'));

export function PublicPosterStyles() {
  return <Sheet />;
}
