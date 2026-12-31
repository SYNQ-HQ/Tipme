import { Appearance } from 'react-native';

/** Light or dark: as the phone is (`auto`), or whatever the phone is. Kept on this phone, for whoever signs in. */
export type Look = 'auto' | 'light' | 'dark';
const KEY = 'tm-app-look';

export function lookNow(): Look {
  const kept = localStorage.getItem(KEY);
  return kept === 'light' || kept === 'dark' ? kept : 'auto';
}

/** The phone's own parts follow too: its keyboard, its menus, the clock at the top. */
export function chooseLook(look: Look): void {
  if (look === 'auto') localStorage.removeItem(KEY);
  else localStorage.setItem(KEY, look);
  Appearance.setColorScheme(look);
}

/** As the app starts, before anything is drawn. */
export function wearLook(): void {
  const look = lookNow();
  if (look !== 'auto') Appearance.setColorScheme(look);
}
