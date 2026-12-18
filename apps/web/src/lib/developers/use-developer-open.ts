'use client';
import { useEffect, useState } from 'react';
import { developerApi } from './developer-api.ts';

let cached: Promise<boolean> | undefined;

/**
 * Whether the developer API is open for this login (owner's call 5, 18 Dec 2026): the overview
 * answers while either developer switch is on, and a 404 means Developers stays hidden. Read once
 * per page load; a failed read is hidden and asked again next time. Not read at all while `enabled`
 * is false (the poster dashboard off).
 */
export function useDeveloperOpen(enabled = true): boolean {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    // The old dashboard has no Developers link: no read (fix round 1, M1).
    if (!enabled) return;
    let live = true;
    cached ??= developerApi.overview().then((r) => {
      if (!r.ok && r.status !== 404) cached = undefined;
      return r.ok;
    });
    void cached.then((value) => {
      if (live) setOpen(value);
    });
    return () => {
      live = false;
    };
  }, [enabled]);
  return enabled && open;
}
