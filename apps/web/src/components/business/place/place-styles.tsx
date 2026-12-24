'use client';
import dynamic from 'next/dynamic';

/**
 * Loads place.css only where a redesigned customer page renders, as business-poster-styles.tsx does:
 * with the dashboard_redesign switch off, no page links a sheet it never uses.
 */
const Sheet = dynamic(() => import('./place-sheet'));

export function PlaceStyles() {
  return <Sheet />;
}
