import { useSyncExternalStore } from 'react';
import { Platform, useWindowDimensions } from 'react-native';

/**
 * How much room a page has (the board, batches 27 to 29). `phone`: an iPhone, or a narrow window on an iPad,
 * which has the iPhone's own layout. `upright`: the four places in a bar at the top. `wide`: they stand in a
 * sidebar, and a list keeps its place beside what is chosen in it.
 */
export type Room = 'phone' | 'upright' | 'wide';
export const roomFor = (pad: boolean, width: number): Room =>
  !pad || width < 700 ? 'phone' : width < 1000 ? 'upright' : 'wide';

/** Whether this is an iPad at all, however narrow its window. */
export const isPad = () => Platform.OS === 'ios' && Platform.isPad;
export const useRoom = (): Room =>
  roomFor(isPad(), useWindowDimensions().width);
export const usePad = (): boolean => useRoom() !== 'phone';

/** Whether the sidebar is out: put away by hand in a wide window, called over the page in an upright one. */
let hidden = false;
let over = false;
const told = new Set<() => void>();
const tell = () => told.forEach((one) => one());
const listen = (one: () => void) => {
  told.add(one);
  return () => void told.delete(one);
};
export const sidebar = {
  toggle(room: Room) {
    if (room === 'wide') hidden = !hidden;
    else over = !over;
    tell();
  },
  /** Something was chosen in it, or the page beside it was pressed: over a page, it goes. */
  leave() {
    if (!over) return;
    over = false;
    tell();
  },
};
/** `beside`: it takes room of its own. `over`: it covers the page. */
export function useSidebar(): 'beside' | 'over' | null {
  const room = useRoom();
  const away = useSyncExternalStore(listen, () => hidden);
  const called = useSyncExternalStore(listen, () => over);
  if (room === 'wide') return away ? null : 'beside';
  return room === 'upright' && called ? 'over' : null;
}
