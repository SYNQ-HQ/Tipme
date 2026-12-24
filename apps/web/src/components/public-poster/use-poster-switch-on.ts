'use client';
import { useEffect, useState } from 'react';

/** The switch, asked once per page load: every error screen after the first shares the answer. */
let asked: Promise<Switches> | null = null;

interface Switches {
  /** dashboard_poster: the poster pages. */
  poster: boolean;
  /** dashboard_redesign: the redesigned lost page. */
  redesign: boolean;
}
const OFF: Switches = { poster: false, redesign: false };

const isOn = (body: unknown, name: 'on' | 'redesign') =>
  typeof body === 'object' &&
  body !== null &&
  (body as Record<string, unknown>)[name] === true;

function askSwitch(): Promise<Switches> {
  asked ??= fetch('/api/poster-switch', {
    cache: 'no-store',
    credentials: 'same-origin',
  })
    .then((response) => (response.ok ? response.json() : null))
    .then((body: unknown) => ({
      poster: isOn(body, 'on'),
      redesign: isOn(body, 'redesign'),
    }))
    .catch(() => OFF);
  return asked;
}

/**
 * For a screen with no server read of its own (the error boundaries, the global error): asks the
 * web server (app/api/poster-switch) whether the poster pages are on. False until it says yes, and
 * whenever the answer is no or unreadable, so the caller draws today's screen, exactly as before.
 * The caller loads its poster view lazily (React.lazy) only once this is true, so nothing of the
 * poster, its sheet included, is linked on a page that doesn't show it.
 */
export const usePosterSwitchOn = (): boolean => usePublicSwitches().poster;

/** Both switches a screen with no server read of its own can ask about. */
export function usePublicSwitches(): Switches {
  const [on, setOn] = useState(OFF);
  useEffect(() => {
    let live = true;
    void askSwitch().then((answer) => {
      if (live && (answer.poster || answer.redesign)) setOn(answer);
    });
    return () => {
      live = false;
    };
  }, []);
  return on;
}
