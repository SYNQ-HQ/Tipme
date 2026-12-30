import { createContext, useContext } from 'react';
import { useColorScheme, useWindowDimensions } from 'react-native';
import type { Look } from '@/lib/dashboard-redesign';
import { BRAND, type Colors as Shared } from './brand';

export { BRAND, GAP } from './brand';
/** Google's smallest: nothing people press is under 48. */
export const TAP = 48;

// Android's own look (the board, batches 31 to 41): one fixed set of colours made from TipMe's purple with
// Google's method, light and dark. The phone decides which. The names a screen asks for are the ones both
// phones have (theme.ios.ts); the last group is Android's parts' own. test/material.test.mjs measures them.
export interface Colors extends Shared {
  /** A list on a sheet. */
  raised: string;
  bad: string;
  good: string;
  /** Behind a letter or an icon that stands for someone. */
  face: string;
  faceInk: string;
  /** What people wrote. */
  lilac: string;
  /** The place or the row that is open beside a list, and the quiet words on it. */
  chosen: string;
  chosenQuiet: string;
  /** The strip or the menu at the side. */
  side: string;
  /** What stands over a page: a menu, a tip that has come in. */
  floating: string;
  /** Words on `lilac` and `chosen`. */
  lilacInk: string;
  /** A second button, and the pill behind the open place. */
  fill: string;
  fillInk: string;
  /** The top of a page once something is under it, and the bar at the bottom. */
  bar: string;
  /** A search field, a question. */
  high: string;
  /** A switch that is off, something still loading. */
  top: string;
  /** Around a box to type in. */
  edge: string;
  badInk: string;
  goodInk: string;
}
const light: Colors = {
  ground: '#fef7ff',
  ink: '#1d1b20',
  tile: '#ece6ee',
  tileOn: '#e7e0e8',
  on: BRAND.purple,
  onInk: '#ffffff',
  main: BRAND.purple,
  mainInk: '#ffffff',
  card: '#f2ecf4',
  cardInk: '#1d1b20',
  cardQuiet: '#49454e',
  cardLine: '#cbc4cf',
  link: BRAND.purple,
  sheet: '#f8f1fa',
  sheetInk: '#1d1b20',
  sheetQuiet: '#49454e',
  sheetLine: '#cbc4cf',
  sheetTile: '#ece6ee',
  sheetLink: BRAND.purple,
  raised: '#f2ecf4',
  bad: '#ba1a1a',
  good: '#1a6c31',
  face: '#eaddff',
  faceInk: '#5800c8',
  lilac: '#eaddff',
  chosen: '#eaddff',
  chosenQuiet: '#5800c8',
  side: '#f2ecf4',
  floating: '#f2ecf4',
  lilacInk: '#5800c8',
  fill: '#e9def8',
  fillInk: '#4a4358',
  bar: '#f2ecf4',
  high: '#ece6ee',
  top: '#e7e0e8',
  edge: '#7a757f',
  badInk: '#ffffff',
  goodInk: '#ffffff',
};
const dark: Colors = {
  ground: '#141218',
  ink: '#e7e0e8',
  tile: '#2b292f',
  tileOn: '#36343a',
  on: '#d1bcff',
  onInk: '#3d0090',
  main: '#d1bcff',
  mainInk: '#3d0090',
  card: '#211f24',
  cardInk: '#e7e0e8',
  cardQuiet: '#cbc4cf',
  cardLine: '#49454e',
  link: '#d1bcff',
  sheet: '#1d1b20',
  sheetInk: '#e7e0e8',
  sheetQuiet: '#cbc4cf',
  sheetLine: '#49454e',
  sheetTile: '#2b292f',
  sheetLink: '#d1bcff',
  raised: '#2b292f',
  bad: '#ffb4ab',
  good: '#88d990',
  face: '#4a4358',
  faceInk: '#e9def8',
  lilac: '#5800c8',
  chosen: '#5800c8',
  chosenQuiet: '#eaddff',
  side: '#211f24',
  floating: '#211f24',
  lilacInk: '#eaddff',
  fill: '#4a4358',
  fillInk: '#e9def8',
  bar: '#211f24',
  high: '#2b292f',
  top: '#36343a',
  edge: '#948f99',
  badInk: '#690004',
  goodInk: '#00390f',
};
export const LOOKS = { light, dark };

/** Google's corners: 16 for a group and a card, 28 for a sheet and a question, 12 for a box to type in. */
export const RADIUS = {
  card: 16,
  sheet: 28,
  field: 12,
  slip: 16,
  notice: 16,
  full: 999,
} as const;

export interface Theme extends Colors {
  look: Look;
  /** White words on the ground: what the phone draws at the top and bottom follows. */
  dark: boolean;
}
/** Inside a sheet: its lists are the raised colour. */
export const OnSheet = createContext(false);
/** Where there is room to spare: a page beside its list, or in a box over what was there. */
export const StandsOn = createContext<'pane' | 'box' | null>(null);
export function useTheme(): Theme {
  const look = useColorScheme() === 'dark' ? 'dark' : 'light';
  const onSheet = useContext(OnSheet);
  const on = useContext(StandsOn);
  const c = LOOKS[look];
  return {
    ...c,
    ...(onSheet
      ? { ground: c.sheet, card: c.raised }
      : on === 'pane'
        ? { ground: c.sheet, card: c.high, bar: c.high }
        : on === 'box'
          ? {
              ground: c.high,
              card: look === 'dark' ? c.top : c.sheet,
              high: c.top,
              bar: c.top,
            }
          : {}),
    look,
    dark: look === 'dark',
  };
}

/** Words so large that two things don't fit beside each other: the second goes under the first. */
export const useBigWords = () => useWindowDimensions().fontScale >= 1.5;
