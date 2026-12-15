import { isGivingCodesPrintPath } from '../poster-giving-codes.ts';
import type { GivingPosterRoute } from './route.ts';

/**
 * Print your codes (the Giving board's G10): lilac like My QR, the same in light and dark (board
 * Q1), with no sheet that follows the theme, so the frame stays light, as on Giving's Reports.
 */
export const codes: GivingPosterRoute = {
  matches: isGivingCodesPrintPath,
  scene: 'lilac',
  dark: false,
};
