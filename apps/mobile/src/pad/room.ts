import { useSyncExternalStore } from 'react';
import { Dimensions, useWindowDimensions } from 'react-native';
import { useBigWords } from '~/ui/theme';

/**
 * How much room a page has (the board, batches 39 to 41), by Google's widths. `phone`: under 600, the phone's own
 * layout, also on a tablet with two apps side by side. `upright`: the places in a strip at the side, and one page.
 * `wide`: a list keeps its place beside what is chosen in it.
 */
export type Room = 'phone' | 'upright' | 'wide';
export const roomFor = (_pad: boolean, width: number): Room =>
  width < 600 ? 'phone' : width < 840 ? 'upright' : 'wide';
/** From here the strip names every place. */
const NAMED = 1200;

/** Any Android may have room at some time: a phone unfolds, a window is pulled wider. Nothing typed goes then. */
export const isPad = () => true;
/** What the thing in their hands is called. */
export const ownDevice = () => {
  const { width, height } = Dimensions.get('screen');
  return Math.min(width, height) < 600 ? 'phone' : 'tablet';
};
export const useRoom = (): Room => roomFor(true, useWindowDimensions().width);
export const usePad = (): boolean => useRoom() !== 'phone';
/** Whether a page has room for two things side by side: never when the words are at their largest. */
export function useColumns(): boolean {
  const pad = useRoom() === 'wide';
  return !useBigWords() && pad;
}
/** Android keeps a window's buttons above the app. */
export const useWindowed = () => false;

/** Whether the strip was opened over the page: where there is room for its names it always is, beside it. */
let over = false;
const told = new Set<() => void>();
const tell = () => told.forEach((one) => one());
const listen = (one: () => void) => {
  told.add(one);
  return () => void told.delete(one);
};
export const sidebar = {
  toggle(_room: Room) {
    over = !over;
    tell();
  },
  /** Something was chosen in it, or the page beside it was pressed: over a page, it goes. */
  leave() {
    if (!over) return;
    over = false;
    tell();
  },
};
/** `beside`: it takes room of its own. `over`: it covers the page. Null: only the narrow strip. */
export function useSidebar(): 'beside' | 'over' | null {
  const { width } = useWindowDimensions();
  const called = useSyncExternalStore(listen, () => over);
  if (width >= NAMED) return 'beside';
  return width >= 600 && called ? 'over' : null;
}
/** Whether every place is in sight at the side, with its name: a page that is one needs no way back then. */
export const useAllPlaces = (): boolean => useSidebar() === 'beside';
