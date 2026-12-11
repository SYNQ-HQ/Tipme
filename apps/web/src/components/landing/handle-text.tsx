'use client';
import { useSyncExternalStore } from 'react';
import {
  DEFAULT_HANDLE,
  getHandle,
  subscribeHandle,
} from '@/lib/landing/handle';

const server = () => '';

/**
 * The visitor's name where the page shows it: `h` is "@name" ("@utee", DEFAULT_HANDLE, until
 * they type one), `i` is its first letter in capitals ("U"). The server and first client render
 * show the default; a remembered name appears right after hydration.
 */
export function HandleText({ kind }: { kind: 'h' | 'i' }) {
  const handle = useSyncExternalStore(subscribeHandle, getHandle, server);
  if (kind === 'i')
    return <>{(handle || DEFAULT_HANDLE).charAt(0).toUpperCase()}</>;
  return <>{`@${handle || DEFAULT_HANDLE}`}</>;
}
