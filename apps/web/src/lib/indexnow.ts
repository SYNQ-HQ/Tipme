import { indexingEnabled } from './indexing.ts';

// IndexNow (https://www.indexnow.org): after a production deploy, scripts/indexnow-ping.mjs tells
// search engines which pages changed. The engines check the ping by reading /<key>.txt on this
// site, whose body must be the key. The key is public by design (anyone can read the file), so it
// is a build setting (INDEXNOW_KEY, from the PRODUCTION_INDEXNOW_KEY variable), never a secret.
//
// Pure so it can be tested without Next; the proxy serves the file (proxy.ts).

/** The IndexNow spec allows 8 to 128 of these characters; anything else switches the feature off. */
const KEY_PATTERN = /^[A-Za-z0-9-]{8,128}$/;

export function indexNowKey(
  env: Record<string, string | undefined>,
): string | null {
  const key = env['INDEXNOW_KEY'];
  return key && KEY_PATTERN.test(key) ? key : null;
}

/**
 * The key file's body, or null. Only an exact GET or HEAD of `/<key>.txt` while indexing is on
 * (never on a copy behind the preview password) gets it; every other request is left to the app,
 * so a wrong name answers the same not-found page as any unknown address and says nothing about
 * whether a key exists.
 */
export function indexNowKeyFile(
  pathname: string,
  method: string,
  env: Record<string, string | undefined>,
): string | null {
  if (method !== 'GET' && method !== 'HEAD') return null;
  if (!indexingEnabled(env)) return null;
  const key = indexNowKey(env);
  if (!key || pathname !== `/${key}.txt`) return null;
  return key;
}

export interface IndexNowResponse {
  status: 200;
  /** null for HEAD: the same headers, no body. */
  body: string | null;
  headers: Record<string, string>;
}

/**
 * What the proxy answers for the key file, or null to leave the request to the app. Kept pure so
 * the branches are tested without Next; the proxy only turns this into a NextResponse.
 */
export function indexNowResponse(
  pathname: string,
  method: string,
  env: Record<string, string | undefined>,
): IndexNowResponse | null {
  const key = indexNowKeyFile(pathname, method, env);
  if (!key) return null;
  return {
    status: 200,
    body: method === 'HEAD' ? null : key,
    headers: {
      'content-type': 'text/plain; charset=utf-8',
      'cache-control': 'public, max-age=300',
    },
  };
}
