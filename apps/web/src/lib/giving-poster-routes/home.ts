import { isGivingHomePath } from '../poster-giving.ts';
import type { GivingPosterRoute } from './route.ts';

/** The Giving home (the Giving board's G1): ink, the same in light and dark (board Q1). */
export const home: GivingPosterRoute = {
  matches: isGivingHomePath,
  scene: 'ink',
  dark: false,
};
