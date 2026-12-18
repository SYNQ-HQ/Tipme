'use client';
import { useSyncExternalStore } from 'react';

/**
 * The dashboard's phone layout: the poster's phone width (dashboard-poster.css, 640px). The Home
 * grid stacks up to 860px and has the to-do's row from there, but only a phone moves the to-do up:
 * on a tablet (641 to 860px) it stays with the reminders, and a row without content has no height.
 */
const PHONE_QUERY = '(max-width: 640px)';

const subscribe = (onChange: () => void) => {
  const query = matchMedia(PHONE_QUERY);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
};

/** Whether the screen is a phone's width; false on the server and in the first paint. */
export function usePhone(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => matchMedia(PHONE_QUERY).matches,
    () => false,
  );
}
