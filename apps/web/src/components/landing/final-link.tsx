'use client';
import Link from 'next/link';
import { useSyncExternalStore } from 'react';
import { claimHref, getHandle, subscribeHandle } from '@/lib/landing/handle';
import { HandleText } from './handle-text';

const server = () => '';

/**
 * The final call to action: "Claim @name →" to /sign-up, with ?handle= once the visitor has typed
 * a usable name anywhere on the page (the handle store). The server and first client render show
 * the plain /sign-up link with the default name.
 */
export function FinalLink() {
  const handle = useSyncExternalStore(subscribeHandle, getHandle, server);
  const href = claimHref(handle) ?? '/sign-up';
  return (
    <Link
      href={href}
      className="pill pill-white finalcta for-guest"
      id="finalCta"
    >
      Claim <HandleText kind="h" /> →
    </Link>
  );
}
