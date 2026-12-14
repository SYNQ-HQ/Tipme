import { heartCursorOn } from './dashboard-fx.ts';

// The poster dashboard's own choices (fix batch C, owner 14 Dec 2026), kept in this browser the way
// the sound toggle keeps its own (dashboard-sound.ts): no account field. Money moments are on and
// the cursor is the heart unless the person says not. Relative imports only: node --test reads it.

export const MOMENTS_KEY = 'tm-dp-moments';
export const CURSOR_KEY = 'tm-dp-cursor';

export type PosterCursor = 'heart' | 'normal';

type Reader = { getItem(key: string): string | null };
type Writer = { setItem(key: string, value: string): void };

/** The pop-up money moments (a tip landing; held money released): on unless turned off. */
export function readMomentsOn(storage: Reader | null): boolean {
  try {
    return storage?.getItem(MOMENTS_KEY) !== '0';
  } catch {
    return true;
  }
}

export function writeMomentsOn(storage: Writer | null, on: boolean): void {
  try {
    storage?.setItem(MOMENTS_KEY, on ? '1' : '0');
  } catch {
    // Storage refused (private mode): the choice lasts until the page is left.
  }
}

/** The pointer on the poster dashboard: the heart unless Normal (the system's) was chosen. */
export function readCursor(storage: Reader | null): PosterCursor {
  try {
    return storage?.getItem(CURSOR_KEY) === 'normal' ? 'normal' : 'heart';
  } catch {
    return 'heart';
  }
}

export function writeCursor(
  storage: Writer | null,
  cursor: PosterCursor,
): void {
  try {
    storage?.setItem(CURSOR_KEY, cursor);
  } catch {
    // As above.
  }
}

/**
 * Whether an effect runs. Reduced motion and lite always turn the heart and the wipe off, whatever
 * the choices say, and the heart never shows without a mouse or pen. A money moment is the
 * person's switch alone: reduced motion and lite already play it still, at its end state.
 */
export function effectRuns(
  effect: 'heart' | 'wipe' | 'moments',
  o: {
    moments: boolean;
    cursor: PosterCursor;
    reduced: boolean;
    lite: boolean;
    /** A mouse or pen: hover and a fine pointer. */
    fine: boolean;
  },
): boolean {
  switch (effect) {
    case 'heart':
      return o.cursor === 'heart' && heartCursorOn(o);
    case 'wipe':
      return !o.reduced && !o.lite;
    case 'moments':
      return o.moments;
  }
}
