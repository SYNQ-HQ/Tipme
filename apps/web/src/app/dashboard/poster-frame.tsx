'use client';
import Link from 'next/link';
import { useCallback, useSyncExternalStore, type ReactNode } from 'react';
import { isCurrent, type NavLink } from '@/lib/dashboard-nav';

// The poster dashboard's frame (plan 2026-12-12-dashboard-home-fidelity, Task 1): the reference's
// desktop top row (tipme-dashboard skill, COMPONENTS §2; every-screen.html `.navx`) in place of
// today's bar, behind the dashboard_poster switch. Styles: dashboard-poster-shell.css, under .dps.

export type PosterTheme = 'light' | 'dark';

// The reference's key (and the landing's), so one choice holds on both.
const THEME_KEY = 'tm-theme';
const MOON = 'M12 3a9 9 0 1 0 9 9 7 7 0 0 1-9-9z';
const SUN =
  'M12 4v2M12 18v2M4 12h2M18 12h2M6.3 6.3l1.4 1.4M16.3 16.3l1.4 1.4M6.3 17.7l1.4-1.4M16.3 7.7l1.4-1.4M12 8a4 4 0 1 0 0 8a4 4 0 0 0 0-8z';

// Who to tell when the theme changes in this tab (storage events only reach other tabs).
const themeListeners = new Set<() => void>();

function readTheme(): PosterTheme {
  let saved: string | null = null;
  try {
    saved = localStorage.getItem(THEME_KEY);
  } catch {
    // Storage blocked: the system's setting.
  }
  if (saved === 'light' || saved === 'dark') return saved;
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches
    ? 'dark'
    : 'light';
}

function subscribeTheme(onChange: () => void) {
  themeListeners.add(onChange);
  window.addEventListener('storage', onChange);
  return () => {
    themeListeners.delete(onChange);
    window.removeEventListener('storage', onChange);
  };
}

/**
 * The frame's light or dark theme, as the reference sets it: the saved choice, else the system's.
 * The server cannot know it, so the first paint is light. The scenes (Home's purple) look the same
 * in both themes, so Home does not change when it is read.
 */
export function usePosterTheme(): [PosterTheme, () => void] {
  const theme = useSyncExternalStore(subscribeTheme, readTheme, () => 'light');
  const toggle = useCallback(() => {
    try {
      localStorage.setItem(
        THEME_KEY,
        readTheme() === 'dark' ? 'light' : 'dark',
      );
    } catch {
      // Storage blocked: nothing to remember the choice in, so it cannot change.
    }
    themeListeners.forEach((listener) => listener());
  }, []);
  return [theme, toggle];
}

export function PosterFrame({
  pathname,
  tabs,
  needsFix,
  theme,
  onTheme,
  badge,
  bell,
  account,
  banners,
  children,
}: {
  pathname: string;
  tabs: NavLink[];
  /** The More sheet's links (Task 2 draws the sheet). */
  more: NavLink[];
  /** The links whose page needs the person's attention: a dot on the tab. */
  needsFix: ReadonlySet<string>;
  /** Whether What's new has an update the person has not seen (shown in More, Task 2). */
  newUpdates: boolean;
  theme: PosterTheme;
  onTheme: () => void;
  badge: ReactNode;
  bell: ReactNode;
  account: ReactNode;
  banners: ReactNode;
  children: ReactNode;
}) {
  return (
    <>
      {/* The welcome is a moment of its own: no top row around it (as in today's shell). */}
      {pathname !== '/dashboard/welcome' && (
        <div className="dps-wrap">
          <header className="dps-nav">
            <Link
              className="dps-logo"
              href="/dashboard"
              aria-label="TipMe dashboard home"
            >
              tip<span>me</span>
            </Link>
            <nav className="dps-tabs" aria-label="Dashboard">
              {tabs.map((link) => (
                <Link
                  key={link.href}
                  href={link.href}
                  aria-current={
                    isCurrent(pathname, link.href) ? 'page' : undefined
                  }
                >
                  {link.label}
                  {needsFix.has(link.href) && (
                    <i className="dps-dot">
                      <span className="sr-only"> (needs your attention)</span>
                    </i>
                  )}
                </Link>
              ))}
            </nav>
            {badge}
            {/* The sound button (Task 3). */}
            <span data-slot="sound" />
            <button
              type="button"
              className="dps-icon"
              aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
              onClick={onTheme}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                <path d={theme === 'dark' ? SUN : MOON} />
              </svg>
            </button>
            {bell}
            {account}
          </header>
        </div>
      )}
      <div className="dps-view">
        {banners}
        {children}
      </div>
    </>
  );
}
