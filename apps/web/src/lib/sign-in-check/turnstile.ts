import { SIGN_IN_CHECK_ACTION } from '@tipme/contracts';

// Cloudflare Turnstile in the browser (developers.cloudflare.com/turnstile, read 22 Dec 2026).

export const TURNSTILE_ORIGIN = 'https://challenges.cloudflare.com';
// Cloudflare requires this exact address: the script may not be proxied or cached by us.
const SCRIPT = `${TURNSTILE_ORIGIN}/turnstile/v0/api.js?render=explicit`;

/** The parts of `window.turnstile` used here. */
export interface TurnstileApi<Host> {
  render(host: Host, options: Record<string, unknown>): string | undefined;
  remove(widget: string): void;
}

let loading: Promise<TurnstileApi<HTMLElement> | null> | null = null;

/** Loads the script once; null when it can't be, and the next call tries again. */
export function loadTurnstile(): Promise<TurnstileApi<HTMLElement> | null> {
  const ready = () =>
    (window as { turnstile?: TurnstileApi<HTMLElement> }).turnstile ?? null;
  loading ??= new Promise<TurnstileApi<HTMLElement> | null>((resolve) => {
    if (ready()) return resolve(ready());
    const script = document.createElement('script');
    script.src = SCRIPT;
    script.async = true;
    script.onload = () => resolve(ready());
    script.onerror = () => {
      script.remove();
      resolve(null);
    };
    document.head.append(script);
  }).then((api) => {
    if (!api) loading = null;
    return api;
  });
  return loading;
}

/** Why there is no token, by what the person can do about it. */
export type CheckCause =
  /** The script or frame didn't load: a blocker, or no connection. */
  | 'blocked'
  /** Cloudflare ran and said no. */
  | 'failed'
  /** The device's clock is wrong. */
  | 'clock'
  /** It didn't end in time. */
  | 'slow'
  /** The visible step was left undone. */
  | 'unfinished'
  | 'unsupported'
  /** The site key or its hostname is wrong. */
  | 'our-side';

/** No token is not a refusal by itself: the API is asked, and decides. */
export type CheckOutcome =
  { token: string } | { why: CheckCause } | 'cancelled';

/** Cloudflare's client error codes, as documented on 22 Dec 2026 (300 and 600 are families). */
export function causeOf(code: unknown): CheckCause {
  switch (String(code)) {
    case '200500':
      return 'blocked';
    case '200100':
      return 'clock';
    case '110600':
      return 'slow';
    case '110620':
      return 'unfinished';
    case '110100':
    case '110110':
    case '110200':
    case '400020':
    case '400021':
    case '400070':
      return 'our-side';
    default:
      return 'failed';
  }
}

/** A slow phone fetches the script and its frame inside this too. */
const LIMIT_MS = 45_000;
const WAITING_MS = 5_000;

/**
 * Tokens for one page. Each call draws a new widget, because a token works once and lasts five
 * minutes, and removes it when it ends. The widget stays unseen unless Cloudflare wants a step
 * from the person: `onInteractive` then shows its place. Our time limit is one total for the unseen
 * parts; after a few seconds of them `onWaiting` says it is still going.
 */
export function createSignInCheck<Host>({
  siteKey,
  host,
  load,
  onInteractive,
  onWaiting,
  timeoutMs = LIMIT_MS,
  waitingMs = WAITING_MS,
}: {
  siteKey: string;
  host: Host;
  load: () => Promise<TurnstileApi<Host> | null>;
  onInteractive: (on: boolean) => void;
  onWaiting: (on: boolean) => void;
  timeoutMs?: number;
  waitingMs?: number;
}): { getToken: () => Promise<CheckOutcome>; cancel: () => void } {
  let settle: (outcome: CheckOutcome) => void = () => {};
  const cancel = () => settle('cancelled');
  const getToken = () => {
    cancel();
    return new Promise<CheckOutcome>((resolve) => {
      let api: TurnstileApi<Host> | null = null;
      let widget: string | undefined;
      let ended = false;
      let left = timeoutMs;
      let since = 0;
      let running = false;
      let said = false;
      let timer: ReturnType<typeof setTimeout> | undefined;
      let notice: ReturnType<typeof setTimeout> | undefined;
      const pause = () => {
        if (!running) return;
        running = false;
        left -= performance.now() - since;
        clearTimeout(timer);
        clearTimeout(notice);
        if (said) onWaiting(false);
        said = false;
      };
      const run = () => {
        if (running) return;
        running = true;
        since = performance.now();
        timer = setTimeout(() => end({ why: 'slow' }), Math.max(0, left));
        notice = setTimeout(() => {
          said = true;
          onWaiting(true);
        }, waitingMs);
      };
      const end = (outcome: CheckOutcome) => {
        if (ended) return;
        ended = true;
        pause();
        onInteractive(false);
        resolve(outcome);
        // After Cloudflare's own callback has returned.
        setTimeout(() => {
          if (widget !== undefined) api?.remove(widget);
        }, 0);
      };
      settle = end;
      run();
      void load().then((loaded) => {
        if (ended) return;
        api = loaded;
        if (!api) return end({ why: 'blocked' });
        try {
          widget = api.render(host, {
            sitekey: siteKey,
            action: SIGN_IN_CHECK_ACTION,
            appearance: 'interaction-only',
            theme: 'light',
            // The token travels in our own request; no hidden field is wanted.
            'response-field': false,
            // One try a press: the button is the retry, with words that say what happened.
            retry: 'never',
            'refresh-expired': 'never',
            callback: (token: string) => end({ token }),
            'error-callback': (code?: unknown) => {
              end({ why: causeOf(code) });
              return true;
            },
            'timeout-callback': () => end({ why: 'unfinished' }),
            'unsupported-callback': () => end({ why: 'unsupported' }),
            'before-interactive-callback': () => {
              if (ended) return;
              pause();
              onInteractive(true);
            },
            'after-interactive-callback': () => {
              if (!ended) run();
            },
          });
        } catch {
          end({ why: 'our-side' });
        }
      });
    });
  };
  return { getToken, cancel };
}

const RELOADED_KEY = 'tipme.sign-in-check-reload';

/** Whether the page may reload itself for the policy: not twice within a minute in one tab. */
export function mayReload(
  storage: Pick<Storage, 'getItem' | 'setItem'>,
  now: number,
): boolean {
  try {
    const last = Number(storage.getItem(RELOADED_KEY) ?? -Infinity);
    if (now - last < 60_000) return false;
    storage.setItem(RELOADED_KEY, String(now));
    return true;
  } catch {
    // Storage blocked: nothing would stop a loop.
    return false;
  }
}
