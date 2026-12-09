'use client';
import { useEffect, useState } from 'react';
import { apiUrl } from './session-client.ts';

/**
 * A photo from one of the account's own routes (`/v1/me/cover`, a Studio draft cover's file),
 * read with the session cookie into a blob URL: it works while the page isn't live, and the image
 * optimiser has no part in it. `key` says when to read again (a new photo's path carries its
 * version); null reads nothing.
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
    let cancelled = false;
    let url: string | null = null;
    void (async () => {
      try {
        const response = await fetch(apiUrl(path), {
          credentials: 'include',
          cache: 'no-store',
        });
        if (!response.ok) throw new Error('no photo');
        url = URL.createObjectURL(await response.blob());
        if (cancelled) URL.revokeObjectURL(url);
        else setLoaded({ key, url });
      } catch {
        if (!cancelled) setLoaded({ key, url: null });
      }
    })();
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [key, path]);
  if (!key || loaded?.key !== key) return { state: 'loading' };
  return loaded.url ? { state: 'ready', url: loaded.url } : { state: 'failed' };
}
