import { isGivingReceiptPath } from '../poster-giving-receipt.ts';
import type { GivingPosterRoute } from './route.ts';

/**
 * A gift's receipt (the Giving board's G7): the base scene, built for light and dark. The poster
 * page's own check, so the frame's theme and the page never disagree.
 */
export const receipt: GivingPosterRoute = {
  matches: isGivingReceiptPath,
  scene: null,
  dark: true,
};
