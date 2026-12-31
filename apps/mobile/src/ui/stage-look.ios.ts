import { BRAND, type Theme } from './theme';
import type { Kind } from './type';

export const stageGround = (t: Theme) => t.tile;
export const sampleGround = (_: Theme): string => BRAND.white;
export const sampleInk = (_: Theme): string => BRAND.black;
export const THANKS_ROUND: number = 30;
export const COUNT_KIND: Kind = 'card';
