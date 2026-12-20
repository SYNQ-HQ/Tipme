/**
 * Where to go after signing in: only a dashboard (or admin) path on this site, the /pro page
 * (a signed-out person who pressed Get Pro comes back to buy), or the consent page with its query
 * (Connect with TipMe: back to the exact request an app sent), resolved the way the browser
 * would (so "/\evil.com" or "//evil.com" can never leave it). Anything else goes to the dashboard.
 */
export function safeNext(value: string | null, origin: string): string {
  if (!value || !value.startsWith('/')) return '/dashboard';
  try {
    const url = new URL(value, origin);
    if (url.origin !== new URL(origin).origin) return '/dashboard';
    // Signing in only ever leads back into the dashboard, or the admin area for staff.
    const within = (root: string) =>
      url.pathname === root || url.pathname.startsWith(`${root}/`);
    if (url.pathname === '/pro') return '/pro';
    // Exactly this one path, never below it: the query is the app's request, checked again there.
    if (url.pathname === '/oauth/authorize')
      return `${url.pathname}${url.search}`;
    if (!within('/dashboard') && !within('/ops')) return '/dashboard';
    return `${url.pathname}${url.search}`;
  } catch {
    return '/dashboard';
  }
}

/**
 * /sign-in for someone already signed in (owner, 15 Dec 2026): where the profile read's answer
 * sends them, or null to show the form. 200 (a page) and 404 (signed in, no page yet: the dashboard
 * routes those on, as after a sign-in) go to the requested place through safeNext, so never off
 * the site. A 401, or a read that failed, shows the form: never a guess.
 */
export function signedInRedirect(
  status: number,
  requested: string | null,
  origin: string,
): string | null {
  if (status !== 200 && status !== 404) return null;
  return safeNext(requested, origin);
}
