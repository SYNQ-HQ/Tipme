/** What both phones share: TipMe's own colours, and the sizes nothing goes under. */
export const BRAND = {
  purple: '#7a32f9',
  lilac: '#e7dbff',
  moment: '#cdb4ff',
  pale: '#b58cff',
  black: '#0b0b0b',
  white: '#ffffff',
} as const;
/** Between cards. */
export const GAP = 10;
/** Nothing people press is smaller. */
export const TAP = 44;

/** The colours a screen asks for by name. Each phone gives its own (theme.ts, theme.ios.ts). */
export type ColorName =
  | 'ground'
  | 'ink'
  | 'tile'
  | 'tileOn'
  | 'on'
  | 'onInk'
  | 'main'
  | 'mainInk'
  | 'card'
  | 'cardInk'
  | 'cardQuiet'
  | 'cardLine'
  | 'link'
  | 'sheet'
  | 'sheetInk'
  | 'sheetQuiet'
  | 'sheetLine'
  | 'sheetTile'
  | 'sheetLink';
export type Colors = Record<ColorName, string>;
