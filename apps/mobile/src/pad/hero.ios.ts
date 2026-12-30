import { createContext, useContext } from 'react';
import type { SharedValue } from 'react-native-reanimated';
import { TOP } from '~/ui/purple';

/**
 * Home's purple runs on behind the sidebar, or behind the bar at the top (the board, batch 27). The frame draws
 * that part; Home tells it where the purple ends and how far the page has been scrolled.
 */
export interface Behind {
  /** How far the page has gone, frame by frame. Null on an iPhone, which has no frame. */
  y: SharedValue<number> | null;
  /** Where the purple ends, from the top of the page. */
  end: number;
  setEnd: (end: number) => void;
  /** The purple is no longer behind the bar at the top. */
  past: boolean;
  setPast: (past: boolean) => void;
  /** How much of the purple is above the page: the bar at the top of an upright iPad. */
  above: number;
}
const NONE: Behind = {
  y: null,
  end: TOP,
  setEnd: () => undefined,
  past: false,
  setPast: () => undefined,
  above: 0,
};
export const BehindContext = createContext<Behind>(NONE);
export const useBehind = (): Behind => useContext(BehindContext);
