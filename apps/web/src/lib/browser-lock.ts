// Every page loads this file: never the contracts barrel (contracts-client-imports.test.mjs).
import type { BrowserLockOn } from '@tipme/contracts';
import { BROWSER_LOCK_AFTER_MS } from '@tipme/contracts/browser-lock-time';

/**
 * The website's lock in this browser (ADR-0026). The server holds the lock and answers a locked
 * browser nothing about the person (423 BROWSER_LOCKED). This side only keeps it open while someone is
 * here, and takes the page away on time, so nothing already on the screen stays readable.
 *
 * What is kept is the time this browser was last known to be open, for its tabs to share: no name,
 * number or token. A browser with no such note has no lock, and is asked nothing.
 */
export const LOCK_KEY = 'tipme:lock';

/** How often use is told to the server, at most. */
const TELL_EVERY_MS = 60_000;
/** The page locks this long after the server does, never before it. */
const AFTER_SERVER_MS = 1_000;

let locked = false;
/** The same time, for a browser that lets nothing be kept. */
let kept: number | null = null;
const listeners = new Set<() => void>();

function setLocked(next: boolean): void {
  if (locked === next) return;
  locked = next;
  for (const listener of [...listeners]) listener();
}

export const lockedNow = () => locked;

export function onLockChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** When this browser was last known to be open; null when it has no lock. */
export function lastUsed(): number | null {
  try {
    const value = Number(globalThis.localStorage.getItem(LOCK_KEY));
    return value > 0 ? value : null;
  } catch {
    return kept;
  }
}

function keep(at: number | null): void {
  kept = at;
  try {
    if (at === null) globalThis.localStorage.removeItem(LOCK_KEY);
    else globalThis.localStorage.setItem(LOCK_KEY, String(at));
  } catch {
    // Nothing can be kept here: this tab remembers by itself.
  }
}

/** The server said this browser is locked, or it was left too long. */
export const noteLocked = () => setLocked(true);

/** The lock is on, and open from now. */
export function noteOpen(now = Date.now()): void {
  keep(now);
  setLocked(false);
}

/** This browser has no lock. */
export function noteOff(): void {
  keep(null);
  setLocked(false);
}

/** Every API answer passes here (session-client). */
export function noteLockedAnswer(status: number, code: string | undefined) {
  if (status === 423 && code === 'BROWSER_LOCKED') noteLocked();
}

type Told =
  | { ok: true; data: BrowserLockOn }
  | { ok: false; status: number; code: string };

/**
 * One tab's watch over the lock. `send` tells the server someone is here. `arrived` is a page just
 * loaded, which asks whatever this browser remembers; `used` is a press, a key or a scroll; `look` is
 * the clock, or the tab coming back into view.
 */
export function lockWatch({
  now = Date.now,
  send,
}: {
  now?: () => number;
  send: () => Promise<Told>;
}) {
  let told = 0;
  const tell = async () => {
    told = now();
    const answer = await send();
    // Locked while this was on its way: only the PIN or a code opens it.
    if (locked) return;
    if (answer.ok) return answer.data.on ? noteOpen(now()) : noteOff();
    if (answer.status === 404) noteOff();
  };
  const look = () => {
    const last = lastUsed();
    if (
      last !== null &&
      now() - last >= BROWSER_LOCK_AFTER_MS + AFTER_SERVER_MS
    )
      noteLocked();
  };
  return {
    look,
    async arrived() {
      if (!locked && lastUsed() !== null) await tell();
    },
    async used() {
      look();
      const last = lastUsed();
      if (locked || last === null) return;
      if (now() - Math.max(last, told) >= TELL_EVERY_MS) await tell();
    },
  };
}
