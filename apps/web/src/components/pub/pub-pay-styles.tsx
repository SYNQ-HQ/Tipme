'use client';
import dynamic from 'next/dynamic';

/** Loads the redesigned payment page's sheets only where it renders, as pub-styles.tsx does. */
const Sheet = dynamic(() => import('./pub-pay-sheet'));

export function PubPayStyles() {
  return <Sheet />;
}
