'use client';
import dynamic from 'next/dynamic';

/**
 * Loads pub.css only where a redesigned public page renders, as place-styles.tsx does: with the
 * dashboard_redesign switch off, no page links a sheet it never uses.
 */
const Sheet = dynamic(() => import('./pub-sheet'));

export function PubStyles() {
  return <Sheet />;
}
