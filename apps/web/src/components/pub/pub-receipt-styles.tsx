'use client';
import dynamic from 'next/dynamic';

/** Loads the redesigned receipt's sheets only where it renders, as pub-styles.tsx does. */
const Sheet = dynamic(() => import('./pub-receipt-sheet'));

export function PubReceiptStyles() {
  return <Sheet />;
}
