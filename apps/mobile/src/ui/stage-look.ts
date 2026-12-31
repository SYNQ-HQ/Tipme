import { RADIUS, type Theme } from './theme';
import type { Kind } from './type';

// Where a preview or a picture lies, as Google's cards do.

/** Behind the sheet that will be printed. */
export const stageGround = (t: Theme) => t.fill;
/** The paper itself, to the edge it is cut along. */
export const PAPER = '#ffffff';
/** Behind a tip button being made. */
export const sampleGround = (t: Theme) => t.card;
export const sampleInk = (t: Theme) => t.cardInk;
/** The corners of a week's or a month's purple card. */
export const THANKS_ROUND: number = RADIUS.card;
/** How many people got as far as a stage. */
export const COUNT_KIND: Kind = 'sheet';
/** Under the sheet, under the button being made, and above what is done with it. */
export const STAGE_SPACE = { sheet: 6, giving: 6, sample: 6, acts: 0 };
