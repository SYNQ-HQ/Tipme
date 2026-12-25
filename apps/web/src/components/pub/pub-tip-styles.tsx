'use client';
import dynamic from 'next/dynamic';

/** Loads the redesigned tip page's sheets only where it renders, as pub-styles.tsx does. */
const Sheet = dynamic(() => import('./pub-tip-sheet'));

export function PubTipStyles() {
  return <Sheet />;
}
