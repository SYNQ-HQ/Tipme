import { RADIUS, type Theme } from './theme';
import type { Kind } from './type';

// Where a preview or a picture lies, as Google's cards do.

/** Behind the sheet that will be printed. */
export const stageGround = (t: Theme) => t.fill;
/** Behind a tip button being made. */
export const sampleGround = (t: Theme) => t.card;
export const sampleInk = (t: Theme) => t.cardInk;
/** The corners of a week's or a month's purple card. */
export const THANKS_ROUND: number = RADIUS.card;
/** How many people got as far as a stage. */
export const COUNT_KIND: Kind = 'sheet';
