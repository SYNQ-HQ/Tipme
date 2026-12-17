// The receipt's "Back to <site>" after a developer's checkout (the public board's C8, owner 17 Dec
// 2026).

/**
 * The return address, only when it is an http or https URL; anything else (a script or data
 * address, a relative path, words) gets no link. The API checks this too; this is the page's own
 * guard.
 */
export function safeReturnHref(href: string | null | undefined): string | null {
  if (!href) return null;
  try {
    const { protocol } = new URL(href);
    return protocol === 'http:' || protocol === 'https:' ? href : null;
  } catch {
    return null;
  }
}

/** The tip isn't final yet, so the link back isn't there yet: the receipt says it will appear. */
export function awaitsReturnLink(state: string): boolean {
  return state === 'waiting' || state === 'checking' || state === 'collected';
}
