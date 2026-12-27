import { fetch as streamingFetch } from 'expo/fetch';
import { demoAnswer } from '~/demo/answer';
import { demoOn } from '~/demo/mode';
import { API_ORIGIN, DEMO_ORIGIN, WEB_ORIGIN } from './config';

/**
 * What every call to TipMe carries. The session travels in the phone's own cookie store, out of reach of
 * the app's code, as in a browser. The API takes a change only from the website's address with its own
 * header (apps/api/src/auth/csrf.guard.ts); a phone app has no address, so it names the website it
 * belongs to. That guard stops other *websites* using someone's browser, which can't happen here, and
 * nothing about it is loosened (ADR-0018).
 */
export function forApi(url: string, init: RequestInit = {}): RequestInit {
  const method = (init.method ?? 'GET').toUpperCase();
  if (method === 'GET' || method === 'HEAD') return init;
  return {
    ...init,
    headers: { ...(init.headers as object), origin: WEB_ORIGIN },
  };
}

const isApi = (url: string) => url.startsWith(`${API_ORIGIN || DEMO_ORIGIN}/`);

/** A fetch whose answers can be read as they arrive (the live stream). Real calls only. */
export const apiStream = ((url: string, init?: RequestInit) =>
  streamingFetch(url, forApi(url, init) as never)) as unknown as typeof fetch;

export function installFetch(): void {
  const plain = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.href
          : input.url;
    if (!isApi(url)) return plain(input, init);
    const path = url.slice((API_ORIGIN || DEMO_ORIGIN).length);
    // The demo never reaches a server, whatever this build knows.
    if (demoOn() || !API_ORIGIN) return demoAnswer(path, init);
    return plain(url, forApi(url, init));
  }) as typeof fetch;
}
