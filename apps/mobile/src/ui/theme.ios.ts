import { createContext, useContext } from 'react';
import { useColorScheme, useWindowDimensions } from 'react-native';
import type { Look } from '@/lib/dashboard-redesign';
import { BRAND, type Colors as Shared } from './brand';

export { BRAND, GAP, TAP } from './brand';

// The iPhone's own look (the board, batches 20 to 26). The phone decides between light and dark; the looks
// a person picks for the website's dashboard don't reach here. Purple is for the top of Home and the one main
// button. The names are the shared ones, so a screen both phones use is drawn right on each.
export interface Colors extends Shared {
  /** A list on a sheet: a step lighter than one on a page, in the dark. */
  raised: string;
  bad: string;
  good: string;
  /** Behind a letter or an icon that stands for someone. */
  face: string;
  faceInk: string;
  /** What people wrote: what it stands on, its words, and the quieter ones. */
  lilac: string;
  lilacInk: string;
  lilacQuiet: string;
  /** On an iPad: the place or the row that is open, and the quiet words on it. */
  chosen: string;
  chosenQuiet: string;
  /** The sidebar, which floats over the page. */
  side: string;
  /** A bar of glass that floats over the page. */
  floating: string;
}
const light: Colors = {
  ground: '#f2f2f7',
  ink: '#000000',
  tile: '#7878801f',
  tileOn: '#7878803d',
  on: BRAND.purple,
  onInk: '#ffffff',
  main: BRAND.purple,
  mainInk: '#ffffff',
  card: '#ffffff',
  cardInk: '#000000',
  cardQuiet: '#636369',
  cardLine: '#3c3c4330',
  link: BRAND.purple,
  sheet: '#f2f2f7',
  sheetInk: '#000000',
  sheetQuiet: '#636369',
  sheetLine: '#3c3c4330',
  sheetTile: '#7878801f',
  sheetLink: BRAND.purple,
  raised: '#ffffff',
  bad: '#c8201a',
  good: '#1c7a37',
  face: '#e3e3ea',
  faceInk: '#55555e',
  lilac: '#e7dbff',
  lilacInk: BRAND.black,
  lilacQuiet: '#4a4456',
  chosen: '#e7dbff',
  chosenQuiet: '#4f4960',
  side: '#fbfbfdeb',
  floating: '#ffffffb8',
};
const dark: Colors = {
  ...light,
  ground: '#000000',
  ink: '#ffffff',
  tile: '#7878803d',
  tileOn: '#78788066',
  card: '#1c1c1e',
  cardInk: '#ffffff',
  cardQuiet: '#a3a3ab',
  cardLine: '#54545899',
  link: BRAND.pale,
  sheet: '#1c1c1e',
  sheetInk: '#ffffff',
  sheetQuiet: '#a3a3ab',
  sheetLine: '#54545899',
  sheetTile: '#7878803d',
  sheetLink: BRAND.pale,
  raised: '#2c2c2e',
  bad: '#ff6961',
  good: '#4cd471',
  face: '#3a3a3f',
  faceInk: '#d6d6de',
  lilac: '#d9c8ff',
  chosen: '#3a2a5e',
  chosenQuiet: '#cfc4e6',
  side: '#242426f0',
  floating: '#2c2c2ecc',
};
export const LOOKS = { light, dark };

/** 26 round lists, 38 round sheets; buttons and fields for typing into are fully round. */
export const RADIUS = {
  card: 26,
  sheet: 38,
  field: 26,
  slip: 26,
  notice: 26,
  full: 999,
} as const;

export interface Theme extends Colors {
  look: Look;
  /** White words on the ground: the status bar and the system's glass follow. */
  dark: boolean;
}
/** Inside a sheet: its lists are the raised colour. */
export const OnSheet = createContext(false);
export function useTheme(): Theme {
  const look = useColorScheme() === 'dark' ? 'dark' : 'light';
  const onSheet = useContext(OnSheet);
  const c = LOOKS[look];
  return {
    ...c,
    ...(onSheet ? { ground: c.sheet, card: c.raised } : {}),
    look,
    dark: look === 'dark',
  };
}

/** The first version is for the iPhone alone, upright: never two columns. */
export const useWide = () => false;
/** Words so large that two things don't fit beside each other: the second goes under the first. */
export const useBigWords = () => useWindowDimensions().fontScale >= 1.5;
