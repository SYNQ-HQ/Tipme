import type { ApiErrorCode } from '@tipme/contracts';

/**
 * Staging/preview (10 Dec 2026): the API's gate answers 401 PREVIEW_REQUIRED once the preview
 * ticket has run out (12 hours). That is not "signed out": the person needs the preview password
 * again, so the page goes to /preview-login and comes back here afterwards. Production has no gate,
 * so this never fires there.
 *
 * The code is tied to the contracts list by type only: no value import, so the public pages that
 * use the checkout client don't ship the contracts barrel (contracts-client-imports.test.mjs).
 */
export const PREVIEW_REQUIRED = 'PREVIEW_REQUIRED' satisfies ApiErrorCode;

const LOGIN_PATH = '/preview-login';

/** A 401 whose body says PREVIEW_REQUIRED; an ordinary 401 (signed out) is not. */
export function isPreviewRequired(status: number, body: unknown): boolean {
  if (status !== 401 || !body || typeof body !== 'object') return false;
  const error = (body as { error?: unknown }).error;
  return (
    !!error &&
    typeof error === 'object' &&
    (error as { code?: unknown }).code === PREVIEW_REQUIRED
  );
}

/** The parts of window.location used here. */
export interface PreviewLocation {
  readonly pathname: string;
  readonly search: string;
  assign(url: string): void;
}

// The pages already on their way: window.location is one object for a page's life, so several
// calls failing together navigate once, and the next page starts afresh.
const leaving = new WeakSet<PreviewLocation>();

/**
 * Sends the person to the password page, with this path and search to come back to (the login
 * route checks it with safeReturnPath). True when the page is leaving (now or already); false on
 * the password page itself, so there is no loop.
 */
export function leaveForPreviewLogin(
  location: PreviewLocation | undefined = typeof window === 'undefined'
    ? undefined
    : window.location,
): boolean {
  if (!location || location.pathname === LOGIN_PATH) return false;
  if (leaving.has(location)) return true;
  leaving.add(location);
  location.assign(
    `${LOGIN_PATH}?next=${encodeURIComponent(location.pathname + location.search)}`,
  );
  return true;
}

/**
 * For the shared fetch layers: when `status`/`body` is the preview refusal and the page is leaving
 * for the password page, a promise that never settles, so no caller reads the 401 as signed out
 * (and sends the person to Sign in instead) while the page goes. Otherwise undefined.
 */
export function previewExpiredHold(
  status: number,
  body: unknown,
): Promise<never> | undefined {
  if (!isPreviewRequired(status, body) || !leaveForPreviewLogin())
    return undefined;
  return new Promise<never>(() => {});
}
