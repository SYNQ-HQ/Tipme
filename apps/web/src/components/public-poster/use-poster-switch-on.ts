'use client';
import { useEffect, useState } from 'react';

/** The switch, asked once per page load: every error screen after the first shares the answer. */
let asked: Promise<boolean> | null = null;

function askSwitch(): Promise<boolean> {
  asked ??= fetch('/api/poster-switch', {
    cache: 'no-store',
    credentials: 'same-origin',
  })
    .then((response) => (response.ok ? response.json() : null))
    .then((body: unknown) =>
      Boolean(
        body &&
        typeof body === 'object' &&
        (body as { on?: unknown }).on === true,
      ),
    )
    .catch(() => false);
  return asked;
}

/**
 * For a screen with no server read of its own (the error boundaries, the global error): asks the
 * web server (app/api/poster-switch) whether the poster pages are on. False until it says yes, and
 * whenever the answer is no or unreadable, so the caller draws today's screen, exactly as before.
 * The caller loads its poster view lazily (React.lazy) only once this is true, so nothing of the
 * poster, its sheet included, is linked on a page that doesn't show it.
 */
export function usePosterSwitchOn(): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    let live = true;
    void askSwitch().then((answer) => {
      if (live && answer) setOn(true);
    });
    return () => {
      live = false;
    };
  }, []);
  return on;
}
