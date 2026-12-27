/**
 * The demo: made-up people and money, answered from inside the app. On from "Look around" on the first
 * screen until it is left; the app says so on every screen (ui/frame.tsx).
 */
/** Heard by the toasts (ui/toast.tsx) when the demo is asked for a change it doesn't act out. */
export const DEMO_REFUSED = 'tipme:demo-refused';
const KEY = 'tipme:demo';
const listeners = new Set<() => void>();
let on: boolean | null = null;

export function demoOn(): boolean {
  on ??= localStorage.getItem(KEY) === '1';
  return on;
}
export function setDemo(next: boolean): void {
  on = next;
  if (next) localStorage.setItem(KEY, '1');
  else localStorage.removeItem(KEY);
  listeners.forEach((listener) => listener());
}
export function subscribeDemo(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}
