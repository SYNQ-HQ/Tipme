// The visitor's chosen username: cleaned like sign-up cleans it, remembered in localStorage
// (tm-handle) and shared by everything on the page through a tiny store.
import { sanitizeHandleInput } from '../claim-check.ts';
import { HANDLE_KEY, safeGet, safeRemove, safeSet } from './theme.ts';

/**
 * The name the page shows until the visitor types one: the claim field's placeholder and every
 * personalised spot (@utee, initial U). For show only: it is never put in a sign-up link.
 */
export const DEFAULT_HANDLE = 'utee';

/** Trim, drop a leading @, lowercase, keep [a-z0-9_], cut to 30. */
export function cleanHandle(raw: string): string {
  return sanitizeHandleInput(raw.trim().replace(/^@+/, '')).slice(0, 30);
}

/** The sign-up link for a name, or null while it is under 3 characters. */
export function claimHref(raw: string): string | null {
  const h = cleanHandle(raw);
  return h.length < 3 ? null : `/sign-up?handle=${h}`;
}

export type ClaimDecision =
  { kind: 'empty' } | { kind: 'short' } | { kind: 'go'; href: string };

/** What submitting the claim form does: nothing typed shakes, under 3 characters shows the hint, else go. */
export function claimSubmit(raw: string): ClaimDecision {
  if (!cleanHandle(raw)) return { kind: 'empty' };
  const href = claimHref(raw);
  return href ? { kind: 'go', href } : { kind: 'short' };
}

let current: string | null = null;
const listeners = new Set<() => void>();

/** The cleaned name: the one set this visit, else the one remembered, else ''. */
export function getHandle(): string {
  if (current === null) current = cleanHandle(safeGet(HANDLE_KEY) ?? '');
  return current;
}

/** Cleans, remembers (when storage allows; an empty name forgets the saved one) and tells every subscriber. */
export function setHandle(raw: string): void {
  current = cleanHandle(raw);
  if (current) safeSet(HANDLE_KEY, current);
  else safeRemove(HANDLE_KEY);
  listeners.forEach((fn) => fn());
}

export function subscribeHandle(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
