// The page's one scroll feed. LandingDriver owns the only scroll listener; its rAF frame calls
// emitScroll, and anything that needs the scroll position or speed (the ticker) subscribes here
// instead of adding a listener of its own.

type Listener = (y: number, dy: number) => void;

const listeners = new Set<Listener>();
let lastY: number | null = null;
let pinned = false;

/** Called by the driver once per frame. dy is the change since the previous frame (0 on the first). */
export function emitScroll(y: number): void {
  const dy = lastY === null ? 0 : y - lastY;
  lastY = y;
  listeners.forEach((fn) => fn(y, dy));
}

export function subscribeScroll(fn: Listener): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

/** Forgets the last position (the driver calls it on unmount, so a new visit starts from 0). */
export function resetScroll(): void {
  lastY = null;
  pinned = false;
}

/** Whether the "who" carousel is currently pinned (the driver sets it). */
export function setPinned(v: boolean): void {
  pinned = v;
}
export function isPinned(): boolean {
  return pinned;
}
