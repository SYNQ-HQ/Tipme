import { resolveContext, type TmContext } from './context.ts';
import { resolveLite } from './lite.ts';
import { MEMBER_CLASS, memberFromStorage } from './member.ts';
import { resolveTheme, safeGet, THEME_KEY } from './theme.ts';

declare global {
  interface Window {
    tmLite?: boolean;
    tmContext?: TmContext;
  }
}

const ATTRS = ['data-theme', 'data-scene', 'data-period', 'data-special'];
const CLASSES = ['lite', 'js', 'tm-landing', MEMBER_CLASS];

/**
 * The state the head script sets before first paint, for a client navigation to the home page
 * (where that script does not run). Returns a cleanup that removes all of it, so no other page
 * sees any of it.
 */
export function applyLandingRoot(win: Window): () => void {
  const root = win.document.documentElement;
  const search = win.location.search;
  const nav = win.navigator as Navigator & {
    connection?: { saveData?: boolean; effectiveType?: string };
    deviceMemory?: number;
  };

  let coarse = false;
  try {
    coarse = win.matchMedia('(pointer: coarse)').matches;
  } catch {
    /* no matchMedia: treat as a fine pointer, as the head script does */
  }
  const lite = resolveLite({
    search,
    saveData: nav.connection?.saveData,
    effectiveType: nav.connection?.effectiveType,
    deviceMemory: nav.deviceMemory,
    hardwareConcurrency: nav.hardwareConcurrency,
    webdriver: nav.webdriver,
    coarse,
  });

  let timeZone = '';
  try {
    timeZone =
      ((win as { Intl?: typeof Intl }).Intl ?? Intl)
        .DateTimeFormat()
        .resolvedOptions().timeZone || '';
  } catch {
    /* no time zone: the context falls back to naira */
  }
  const context = resolveContext({
    now: new Date(),
    search,
    timeZone,
    language: nav.language || '',
  });

  let light = false;
  try {
    light = win.matchMedia('(prefers-color-scheme: light)').matches;
  } catch {
    /* system setting unknown: dark */
  }
  let saved: string | null = null;
  try {
    saved = safeGet(THEME_KEY, win.localStorage);
  } catch {
    /* reading win.localStorage itself can throw */
  }
  const theme = resolveTheme(saved, light);

  win.tmLite = lite;
  win.tmContext = context;
  if (lite) root.classList.add('lite');
  root.setAttribute('data-theme', theme);
  root.setAttribute('data-period', context.period);
  if (context.special) root.setAttribute('data-special', context.special);
  let member = false;
  try {
    member = memberFromStorage(win.localStorage);
  } catch {
    /* reading win.localStorage itself can throw: a visitor */
  }
  if (member) root.classList.add(MEMBER_CLASS);
  root.classList.add('js', 'tm-landing');

  return () => {
    for (const a of ATTRS) root.removeAttribute(a);
    root.classList.remove(...CLASSES);
    delete win.tmLite;
    delete win.tmContext;
  };
}
