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

/** A token; null when none could be had (the API then decides); or the person pressed Cancel. */
export type CheckOutcome = string | null | 'cancelled';

/**
 * Tokens for one page. Each call draws a new widget, because a token works once and lasts five
 * minutes, and removes it when it ends. The widget stays invisible unless Cloudflare wants a step
 * from the person: `onInteractive` then shows its place. Our time limit covers only the invisible part.
 */
export function createSignInCheck<Host>({
  siteKey,
  host,
  load,
  onInteractive,
  timeoutMs = 15_000,
}: {
  siteKey: string;
  host: Host;
  load: () => Promise<TurnstileApi<Host> | null>;
  onInteractive: (on: boolean) => void;
  timeoutMs?: number;
}): { getToken: () => Promise<CheckOutcome>; cancel: () => void } {
  let settle: (outcome: CheckOutcome) => void = () => {};
  const cancel = () => settle('cancelled');
  const getToken = () => {
    cancel();
    return new Promise<CheckOutcome>((resolve) => {
      let api: TurnstileApi<Host> | null = null;
      let widget: string | undefined;
      let ended = false;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const end = (outcome: CheckOutcome) => {
        if (ended) return;
        ended = true;
        clearTimeout(timer);
        onInteractive(false);
        resolve(outcome);
        // After Cloudflare's own callback has returned.
        setTimeout(() => {
          if (widget !== undefined) api?.remove(widget);
        }, 0);
      };
      const limit = () => {
        clearTimeout(timer);
        timer = setTimeout(() => end(null), timeoutMs);
      };
      settle = end;
      limit();
      void load().then((loaded) => {
        if (ended) return;
        api = loaded;
        if (!api) return end(null);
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
            callback: (token: string) => end(token),
            'error-callback': () => {
              end(null);
              return true;
            },
            'timeout-callback': () => end(null),
            'unsupported-callback': () => end(null),
            'before-interactive-callback': () => {
              if (ended) return;
              clearTimeout(timer);
              onInteractive(true);
            },
            'after-interactive-callback': () => {
              if (!ended) limit();
            },
          });
        } catch {
          end(null);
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
