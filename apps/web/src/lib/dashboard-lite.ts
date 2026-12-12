import { resolveLite } from './landing/lite.ts';

// Lite mode on the poster dashboard (tipme-dashboard MOTION §9): no three.js request, no pit
// physics, no sparks. The landing's rules: Data Saver, 2G/3G, deviceMemory ≤ 2, a coarse pointer
// with ≤ 4 cores, navigator.webdriver, `?lite=1`; `?lite=0` turns it off.

export function dashboardLite(env: {
  search: string;
  saveData?: boolean;
  effectiveType?: string;
  deviceMemory?: number;
  hardwareConcurrency?: number;
  webdriver?: boolean;
  coarse: boolean;
}): boolean {
  return resolveLite(env);
}

/** Lite, read from this browser the way the landing's root state reads it. */
export function readDashboardLite(win: Window): boolean {
  const nav = win.navigator as Navigator & {
    connection?: { saveData?: boolean; effectiveType?: string };
    deviceMemory?: number;
  };
  let coarse = false;
  try {
    coarse = win.matchMedia('(pointer: coarse)').matches;
  } catch {
    // No matchMedia: a fine pointer, as the landing assumes.
  }
  return dashboardLite({
    search: win.location.search,
    saveData: nav.connection?.saveData,
    effectiveType: nav.connection?.effectiveType,
    deviceMemory: nav.deviceMemory,
    hardwareConcurrency: nav.hardwareConcurrency,
    webdriver: nav.webdriver,
    coarse,
  });
}
