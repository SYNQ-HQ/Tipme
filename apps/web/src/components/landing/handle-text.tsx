'use client';
import { useSyncExternalStore } from 'react';
import { getHandle, subscribeHandle } from '@/lib/landing/handle';

const DEFAULT_HANDLE = 'yourname';

const server = () => '';

/**
 * The visitor's name where the page shows it: `h` is "@name" (the prototype's "@yourname" until
 * they type one), `i` is its first letter in capitals ("Y"). The server and first client render
 * show the default; a remembered name appears right after hydration.
 */
export function HandleText({ kind }: { kind: 'h' | 'i' }) {
  const handle = useSyncExternalStore(subscribeHandle, getHandle, server);
  if (kind === 'i') return <>{(handle || 'y').charAt(0).toUpperCase()}</>;
  return <>{`@${handle || DEFAULT_HANDLE}`}</>;
}
