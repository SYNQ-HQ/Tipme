'use client';
import dynamic from 'next/dynamic';

/**
 * Loads tip-abroad.css only where its link shows, as place-styles.tsx does: Next.js preloads a route's own
 * sheets on every page with a visible link to it, and no page may fetch one it never uses.
 */
const Sheet = dynamic(() => import('./tip-abroad-sheet'));

export function TipAbroadStyles() {
  return <Sheet />;
}
