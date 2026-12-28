// Business sign-up, Task D3: which path the sign-up card opens on. Pure: unit tests load it.
import { handleFromSearch } from './handle-hint.ts';

export type SignUpPath = 'ask' | 'tipped' | 'business' | 'join';

/**
 * An invitation link (`#join=`) skips the question, since staff always get a handle; a link
 * carrying `?for=business` (home's line, the header, /for-businesses) picks "For businesses"; the
 * home claim field's handle picks "Get tipped", and so does `?for=tips` (someone invited to get a
 * tip). Anything else asks.
 */
export function signUpPath(search: string, hash: string): SignUpPath {
  if (hash.startsWith('#join=')) return 'join';
  const asked = new URLSearchParams(search).get('for');
  if (asked === 'business') return 'business';
  if (asked === 'tips') return 'tipped';
  if (handleFromSearch(search)) return 'tipped';
  return 'ask';
}

/**
 * With business sign-up off the flow is the personal one; a link that asked for a business gets a
 * short note first, so it never quietly runs the wrong sign-up (audit #16).
 */
export function businessAskedWhileClosed(search: string): boolean {
  return signUpPath(search, '') === 'business';
}
