import { isGivingTransactionsPath } from '../poster-giving.ts';
import type { GivingPosterRoute } from './route.ts';

/** Giving's Transactions (the Giving board's G3): the base scene, built for light and dark. */
export const transactions: GivingPosterRoute = {
  matches: isGivingTransactionsPath,
  scene: null,
  dark: true,
};
