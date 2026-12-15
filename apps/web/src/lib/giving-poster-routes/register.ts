import { isGivingRegisterPath } from '../poster-giving-register.ts';
import type { GivingPosterRoute } from './route.ts';

/** Register an organisation (the Giving board's G8): the base scene, built for light and dark. */
export const register: GivingPosterRoute = {
  matches: isGivingRegisterPath,
  scene: null,
  dark: true,
};
