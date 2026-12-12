// The visitor's context (time of day, local currency, special date) for client components.
// window.tmContext is set before first paint by the head script, or by the driver's effect on a
// client navigation, so it is never read during the server render or hydration: the server
// snapshot is undefined, and React switches to the real one right after hydration (and again if
// the driver sets it a moment later). Components start from a stable default and update then.
// ORDER DEPENDENCY: nothing notifies subscribers (`never`). On a client navigation the value
// is picked up only because LandingDriver is the FIRST child of .lp (landing-page.tsx), so its
// effect sets window.tmContext before the later siblings' effects and store checks run. Moving
// the driver below a reader would leave that reader on the default until its next render.
import { useSyncExternalStore } from 'react';
import type { TmContext } from './context.ts';

const never = () => () => {};
const read = (): TmContext | undefined => window.tmContext;
const server = (): TmContext | undefined => undefined;

export function useTmContext(): TmContext | undefined {
  return useSyncExternalStore(never, read, server);
}
