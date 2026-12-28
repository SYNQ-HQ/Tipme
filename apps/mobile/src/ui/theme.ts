import { useWindowDimensions } from 'react-native';
import { useLook } from '@/components/dashboard-redesign/use-look';
import type { Look } from '@/lib/dashboard-redesign';

// The redesigned dashboard's looks, value for value (dashboard-redesign.css, `.dr`). Black is for
// reading, white is for changing, lilac is for what people wrote. test/theme.test.mjs reads that
// stylesheet and fails if the two ever differ.
const purple = {
  ground: '#7a32f9',
  ink: '#ffffff',
  tile: '#ffffff1f',
  tileOn: '#0b0b0b33',
  on: '#0b0b0b',
  onInk: '#ffffff',
  main: '#ffffff',
  mainInk: '#0b0b0b',
  card: '#0b0b0b',
  cardInk: '#ffffff',
  cardQuiet: '#b3b3b3',
  cardLine: '#ffffff1c',
  link: '#b58cff',
  sheet: '#ffffff',
  sheetInk: '#0b0b0b',
  sheetQuiet: '#5d5966',
  sheetLine: '#e8e6ee',
  sheetTile: '#f1eff5',
  sheetLink: '#6a24e0',
};
export type Colors = typeof purple;
export const LOOKS: Record<Look, Colors> = {
  purple,
  light: {
    ...purple,
    ground: '#e7dbff',
    ink: '#0b0b0b',
    tile: '#0b0b0b14',
    tileOn: '#0b0b0b24',
    main: '#0b0b0b',
    mainInk: '#ffffff',
  },
  dark: {
    ...purple,
    ground: '#0b0b0b',
    on: '#ffffff',
    onInk: '#0b0b0b',
    card: '#19181d',
    sheet: '#19181d',
    sheetInk: '#ffffff',
    sheetQuiet: '#c3c2c6',
    sheetLine: '#ffffff1f',
    sheetTile: '#2f2e33',
    sheetLink: '#b58cff',
  },
};
export const BRAND = {
  purple: '#7a32f9',
  lilac: '#e7dbff',
  moment: '#cdb4ff',
  pale: '#b58cff',
  black: '#0b0b0b',
  white: '#ffffff',
} as const;

/** 10 between cards, 28 round cards, 30 round sheets, 16 round fields; buttons fully round. */
export const GAP = 10;
export const RADIUS = {
  card: 28,
  sheet: 30,
  field: 16,
  slip: 16,
  notice: 22,
  full: 999,
} as const;
/** Nothing people press is smaller. */
export const TAP = 44;

export interface Theme extends Colors {
  look: Look;
  /** White words on the ground: the status bar and the system's glass follow. */
  dark: boolean;
}
export function useTheme(): Theme {
  const [look] = useLook();
  return { ...LOOKS[look], look, dark: look !== 'light' };
}

/** Room for two columns: a tablet, an open foldable, or a big phone on its side. */
export const useWide = () => useWindowDimensions().width > 860;
/** Words so large that two things don't fit beside each other: the second goes under the first. */
export const useBigWords = () => useWindowDimensions().fontScale >= 1.5;
