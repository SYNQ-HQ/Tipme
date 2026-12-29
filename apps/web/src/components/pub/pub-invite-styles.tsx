'use client';
import dynamic from 'next/dynamic';

/** Loads the invite pages' sheets only where they render, as pub-styles.tsx does. */
const Sheet = dynamic(() => import('./pub-invite-sheet'));

export function PubInviteStyles() {
  return <Sheet />;
}
