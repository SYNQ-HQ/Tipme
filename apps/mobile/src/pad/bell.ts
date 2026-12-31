import { useSyncExternalStore } from 'react';

// Whether what happened is open over the page, on an iPad: the bell is in the phone's own bar or in the frame's,
// and what it opens is drawn by the frame (pad/notices.ios.tsx).
let open = false;
const told = new Set<() => void>();
const set = (to: boolean) => {
  if (open === to) return;
  open = to;
  told.forEach((one) => one());
};
const listen = (one: () => void) => {
  told.add(one);
  return () => void told.delete(one);
};
export const bell = { toggle: () => set(!open), leave: () => set(false) };
export const useBellOpen = (): boolean =>
  useSyncExternalStore(listen, () => open);
