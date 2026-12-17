import { isGivingReportsPath } from '../poster-giving-reports.ts';
import type { GivingPosterRoute } from './route.ts';

/**
 * Giving's Reports (the Giving board's G5): purple, the same in light and dark (board Q1), so the
 * frame stays light, as on the ink Giving home.
 */
export const reports: GivingPosterRoute = {
  matches: isGivingReportsPath,
  scene: 'purple',
  dark: false,
};
