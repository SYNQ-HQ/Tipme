'use client';
import dynamic from 'next/dynamic';

/** Loads the redesigned giving page's sheets only where it renders, as pub-styles.tsx does. */
const Sheet = dynamic(() => import('./pub-give-sheet'));

export function PubGiveStyles() {
  return <Sheet />;
}
