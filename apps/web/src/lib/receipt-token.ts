import { statusTokenKey } from './pending-tip.ts';

// The receipt's status token in this tab: kept in session storage, or, where a browser refuses that,
// in the address's fragment, which no server is ever sent. Shared by the receipt and TipMe's own
// payment page.

/** From the #t= fragment, else from this tab's session. Null when absent. */
export function currentToken(tipId: string): string | null {
  const fromHash = new URLSearchParams(location.hash.slice(1)).get('t');
  if (fromHash) return fromHash;
  try {
    return sessionStorage.getItem(statusTokenKey(tipId));
  } catch {
    return null;
  }
}

/** Keeps the token for this tab, then takes it out of the address bar (and history). */
export function keepToken(tipId: string, token: string): void {
  if (!location.hash) return;
  try {
    sessionStorage.setItem(statusTokenKey(tipId), token);
    history.replaceState(null, '', location.pathname);
  } catch {
    // Without session storage the fragment stays: it is the only copy of the token.
  }
}

/**
 * Where to go next, with the token in the fragment only when this browser can't keep it, and only to
 * TipMe's own page for this tip (`/pay/<id>` or `/tip/<id>`): never to a partner's address.
 */
export function withToken(
  url: string,
  tipId: string,
  token: string,
  page: Pick<Location, 'origin'> = location,
  kept: () => string | null = () =>
    sessionStorage.getItem(statusTokenKey(tipId)),
): string {
  return carryToken(url, token, [`/pay/${tipId}`, `/tip/${tipId}`], page, kept);
}

/** The same rule for a gift too (lib/giving/gift-pay.ts): only to `paths`, on this site. */
export function carryToken(
  url: string,
  token: string,
  paths: readonly string[],
  page: Pick<Location, 'origin'>,
  kept: () => string | null,
): string {
  try {
    if (kept() === token) return url;
  } catch {
    // Session storage is refused: the fragment carries it.
  }
  const next = new URL(url, page.origin);
  if (next.origin !== page.origin || !paths.includes(next.pathname)) return url;
  next.hash = `t=${token}`;
  return next.toString();
}
