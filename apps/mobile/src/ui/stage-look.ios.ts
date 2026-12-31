import { BRAND, type Theme } from './theme';
import type { Kind } from './type';

export const stageGround = (t: Theme) => t.tile;
export const PAPER = 'transparent';
export const sampleGround = (_: Theme): string => BRAND.white;
export const sampleInk = (_: Theme): string => BRAND.black;
export const THANKS_ROUND: number = 30;
export const COUNT_KIND: Kind = 'card';
/** Under the sheet, under the button being made, and above what is done with it. */
export const STAGE_SPACE = { sheet: 0, giving: 16, sample: 12, acts: 22 };
