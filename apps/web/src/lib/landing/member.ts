// Owner, 15 Dec 2026: on Home a signed-in person isn't a visitor. The browser's signed-in hint
// (lib/signed-in-hint, the same one the site header reads) marks <html> with MEMBER_CLASS before
// first paint (head-script.ts; root-state.ts on a client navigation). CSS then shows the
// `.for-member` calls to action and hides the `.for-guest` ones (styles/shared.css), so the page
// stays static, makes no request for a visitor, and nothing moves after hydration.

/** On <html> while the hint says signed in. */
export const MEMBER_CLASS = 'tm-member';

/** Mirrors lib/signed-in-hint's SIGNED_IN_HINT_KEY (the test checks they match). */
const HINT_KEY = 'tipme:signed-in';

/** Where the member calls to action lead. */
export const DASHBOARD_HREF = '/dashboard';

/** Whether the hint in this storage says signed in; blocked storage means a visitor. */
export function memberFromStorage(
  storage: Pick<Storage, 'getItem'> | undefined,
): boolean {
  try {
    return storage?.getItem(HINT_KEY) === '1';
  } catch {
    return false;
  }
}
