'use client';
import dynamic from 'next/dynamic';

/** Loads this page's sheets only where it renders, as pub-styles.tsx does. */
const Sheet = dynamic(() => import('./pub-checkout-sheet'));

export function PubCheckoutStyles() {
  return <Sheet />;
}
