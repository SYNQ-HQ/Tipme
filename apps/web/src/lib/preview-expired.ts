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

/**
 * Still on the page and visible this long after leaving: the navigation was cancelled ("Stay" on
 * Studio's leave-page prompt) or failed, so a later refusal may try again.
 */
export const PREVIEW_STILL_HERE_MS = 3000;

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

/** What leaving needs of the page (window, or a test's fake). */
export interface PreviewPage {
  readonly location: {
    readonly pathname: string;
    readonly search: string;
    assign(url: string): void;
  };
  visible(): boolean;
  setTimeout(fn: () => void, ms: number): unknown;
  /** Runs `fn` when the page comes back from the back/forward cache. */
  onRestored(fn: () => void): void;
}

/**
 * Sends the person to the password page, with this path and search to come back to (the login
 * route checks it with safeReturnPath). Several calls failing together navigate once; the mark is
 * cleared when the page is still here and visible PREVIEW_STILL_HERE_MS later, or is restored
 * from the back/forward cache. `leave()` is false on the password page itself, so there is no loop.
 */
export function createPreviewLeave(page: PreviewPage): { leave(): boolean } {
  let leaving = false;
  page.onRestored(() => {
    leaving = false;
  });
  return {
    leave() {
      const { location } = page;
      if (location.pathname === LOGIN_PATH) return false;
      if (leaving) return true;
      leaving = true;
      location.assign(
        `${LOGIN_PATH}?next=${encodeURIComponent(location.pathname + location.search)}`,
      );
      page.setTimeout(() => {
        if (page.visible()) leaving = false;
      }, PREVIEW_STILL_HERE_MS);
      return true;
    },
  };
}

let shared: { leave(): boolean } | undefined;

/** The browser's one leave, made on first use. */
function leaveForPreviewLogin(): boolean {
  if (typeof window === 'undefined') return false;
  shared ??= createPreviewLeave({
    location: window.location,
    visible: () => window.document.visibilityState === 'visible',
    setTimeout: (fn, ms) => window.setTimeout(fn, ms),
    onRestored: (fn) =>
      window.addEventListener('pageshow', (event) => {
        if (event.persisted) fn();
      }),
  });
  return shared.leave();
}

/** Tests only: the next leave is made afresh from the current `window`. */
export function resetPreviewLeaveForTests(): void {
  shared = undefined;
}

/**
 * For the shared fetch layers: true when the answer is the preview refusal, after sending the page
 * to the password page. The layer then answers `{ ok: false, status: 0, code: PREVIEW_REQUIRED }`:
 * callers read status 0 as "couldn't reach TipMe", never as signed out (a 401 would send the
 * person to Sign in), and the call settles, so nothing waits on it (Studio's saves).
 */
export function previewRefused(status: number, body: unknown): boolean {
  if (!isPreviewRequired(status, body)) return false;
  leaveForPreviewLogin();
  return true;
}

/**
 * For the live stream's probe: reads a 401's small JSON body (never a stream's) and acts as
 * previewRefused. True when it was the preview refusal.
 */
export async function leaveIfPreviewRefused(response: {
  status: number;
  json(): Promise<unknown>;
}): Promise<boolean> {
  if (response.status !== 401) return false;
  const body: unknown = await response.json().catch(() => null);
  return previewRefused(response.status, body);
}
