import { useEffect, useState } from 'react';
import { apiUrl } from '@web/lib/session-client';
import { dataAddress } from '~/qr/art';

/**
 * A photo from one of the account's own routes, as the website's hook reads it. A picture view doesn't
 * carry the session and a phone has no blob address for one to show, so it is read as every other call
 * is and handed over whole. `key` says when to read again; null reads nothing.
 */
export function usePrivatePhoto(
  key: string | null,
  path: string,
):
  { state: 'loading' } | { state: 'ready'; url: string } | { state: 'failed' } {
  const [loaded, setLoaded] = useState<{
    key: string;
    url: string | null;
  } | null>(null);
  useEffect(() => {
    if (!key) return;
    let current = true;
    void fetch(apiUrl(path), { credentials: 'include', cache: 'no-store' })
      .then((answer) => (answer.ok ? answer.blob().then(dataAddress) : null))
      .catch(() => null)
      .then((url) => {
        if (current) setLoaded({ key, url });
      });
    return () => {
      current = false;
    };
  }, [key, path]);
  if (!key || loaded?.key !== key) return { state: 'loading' };
  return loaded.url ? { state: 'ready', url: loaded.url } : { state: 'failed' };
}
