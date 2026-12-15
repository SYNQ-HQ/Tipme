import { isGivingAuditPath } from '../poster-giving-audit.ts';
import type { GivingPosterRoute } from './route.ts';

/** Giving's Audit log (the Giving board's G9): the base scene, built for light and dark. */
export const audit: GivingPosterRoute = {
  matches: isGivingAuditPath,
  scene: null,
  dark: true,
};
