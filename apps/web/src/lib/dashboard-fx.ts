import { sceneFor } from './dashboard-nav.ts';

// The poster frame's screen wipe, heart cursor and press ripple (tipme-dashboard MOTION §1, §6;
// guards-off.html 675–678, 700–701, 1648–1659, 1799), as pure decisions.

/** The wipe's flood: the next screen's scene colour (the reference's map), else the base. */
export function wipeColour(pathname: string, theme: 'light' | 'dark'): string {
  switch (sceneFor(pathname)) {
    case 'purple':
      return '#7A32F9';
    case 'lilac':
      return '#E9DDFF';
    case 'ink':
      return '#0b0b0b';
    default:
      // The frame's own --bg (dashboard-poster-shell.css): cream, or black in the dark theme.
      return theme === 'dark' ? '#0b0b0b' : '#f4f2ee';
  }
}

/** The reference's timings: the flood, then the fade once the next screen is there. */
export const WIPE_MS = 430;
export const WIPE_FADE_MS = 300;
export const WIPE_EASE = 'cubic-bezier(.7,0,.2,1)';
/** The next screen never waits behind the colour longer than this (a slow load fades it anyway). */
export const WIPE_WAIT_MS = 2000;

/**
 * The dashboard path a click on a link should wipe to, or null to let the click be. Only a plain
 * left click on a same-site link to another dashboard screen, never under reduced motion or lite.
 */
export function wipeTarget(o: {
  href: string;
  /** This page's origin, and the link's own. */
  origin: string;
  linkOrigin: string;
  from: string;
  button: number;
  modified: boolean;
  target: string;
  download: boolean;
  reduced: boolean;
  lite: boolean;
}): string | null {
  if (o.reduced || o.lite) return null;
  if (o.button !== 0 || o.modified || o.download) return null;
  if (o.target && o.target !== '_self') return null;
  if (o.linkOrigin !== o.origin) return null;
  const path = o.href.split(/[?#]/)[0] ?? '';
  if (path !== '/dashboard' && !path.startsWith('/dashboard/')) return null;
  return path === o.from ? null : path;
}

/** The heart pointer: a mouse or pen (hover and a fine pointer), never reduced or lite. */
export function heartCursorOn(o: {
  fine: boolean;
  reduced: boolean;
  lite: boolean;
}): boolean {
  return o.fine && !o.reduced && !o.lite;
}

/**
 * The ripple's circle (reference ripple): 2.2 × the pill's longer side, centred on the tap, in the
 * pill's own coordinates. A keyboard click has no point (0, 0): it ripples from the middle.
 */
export function rippleBox(
  rect: { left: number; top: number; width: number; height: number },
  clientX: number,
  clientY: number,
): { d: number; left: number; top: number } {
  const d = Math.max(rect.width, rect.height) * 2.2;
  const x = clientX || rect.left + rect.width / 2;
  const y = clientY || rect.top + rect.height / 2;
  return { d, left: x - rect.left - d / 2, top: y - rect.top - d / 2 };
}
