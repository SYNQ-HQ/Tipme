'use client';
import { useEffect, useState } from 'react';
import { safeSet, THEME_KEY, type Theme } from '@/lib/landing/theme';

const MOON = 'M12 3a9 9 0 1 0 9 9 7 7 0 0 1-9-9z';
const SUN =
  'M12 4v2M12 18v2M4 12h2M18 12h2M6.3 6.3l1.4 1.4M16.3 16.3l1.4 1.4M6.3 17.7l1.4-1.4M16.3 7.7l1.4-1.4M12 8a4 4 0 1 0 0 8a4 4 0 0 0 0-8z';

/**
 * The nav's light/dark switch. The theme was set on <html> before first paint (head script), so
 * it is read after mount; until then the button has a neutral label. Saves tm-theme (when
 * storage allows) and announces the change to the rest of the page with a "tm-theme" event.
 */
export function ThemeToggle() {
  const [theme, setTheme] = useState<Theme | null>(null);

  useEffect(() => {
    const read = () =>
      setTheme(
        document.documentElement.dataset.theme === 'light' ? 'light' : 'dark',
      );
    read();
    window.addEventListener('tm-theme', read);
    return () => window.removeEventListener('tm-theme', read);
  }, []);

  const toggle = () => {
    const next: Theme = theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    safeSet(THEME_KEY, next);
    setTheme(next);
    window.dispatchEvent(new CustomEvent('tm-theme', { detail: next }));
  };

  return (
    <button
      className="theme"
      id="themeBtn"
      type="button"
      aria-label={
        theme === null
          ? 'Switch theme'
          : `Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`
      }
      aria-pressed={theme === null ? undefined : theme === 'dark'}
      onClick={toggle}
    >
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        aria-hidden="true"
      >
        <path d={theme === 'light' ? SUN : MOON} />
      </svg>
    </button>
  );
}
