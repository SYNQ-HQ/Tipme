import { isGivingSettlementPath } from '../poster-giving-settlement.ts';
import type { GivingPosterRoute } from './route.ts';

/**
 * Giving's Settlement (the Giving board's G6): purple, its withdraw sheet on the theme's colours, so
 * it is built for light and dark as Withdraw is.
 */
export const settlement: GivingPosterRoute = {
  matches: isGivingSettlementPath,
  scene: 'purple',
  dark: true,
};
