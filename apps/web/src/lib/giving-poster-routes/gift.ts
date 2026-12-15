import { isGivingGiftPath } from '../poster-giving-gift.ts';
import type { GivingPosterRoute } from './route.ts';

/**
 * A gift (the Giving board's G4): the base scene, built for light and dark. Not its receipt (G7).
 * The poster page's own check, so the frame's theme and the page never disagree.
 */
export const gift: GivingPosterRoute = {
  matches: isGivingGiftPath,
  scene: null,
  dark: true,
};
