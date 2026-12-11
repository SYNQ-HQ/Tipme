'use client';
import { useEffect } from 'react';
import { applyLandingRoot } from '@/lib/landing/root-state';

/**
 * Puts the landing's <html> state in place on a client navigation to the home page (the head
 * script only runs on a full load) and removes all of it when the page unmounts. Task 2's
 * LandingDriver takes this over.
 */
export function LandingRoot() {
  useEffect(() => applyLandingRoot(window), []);
  return null;
}
