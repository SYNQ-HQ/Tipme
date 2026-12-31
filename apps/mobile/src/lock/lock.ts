import { useSyncExternalStore } from 'react';
import { wrongPinWords } from '@/lib/redesign-withdraw';
import { appPin } from '~/native/app-pin';
import { lockFace, type FaceRead } from '~/native/face';

/**
 * TipMe's own lock on this phone (ADR-0025): a PIN of six, and the phone's face or finger beside it. The server
 * knows nothing of it, and it is no withdrawal PIN. What is kept is a mark of the PIN, never the PIN.
 */
export const TRIES = 5;
/** Away for this long, it is locked when they are back. */
export const AWAY_MS = 60_000;
const KEY = 'tipme.app-lock';
/** Offered once on this phone. */
const ASKED = 'tipme.app-lock-asked';
/** Someone who had a lock was signed out: it is offered again to whoever signs in. */
const AGAIN = 'tipme.app-lock-again';
/** The code the locked page can show (lock/code.tsx). */
export const CODE = 'tipme.lock-code';
/** Behind the face: that it can be read says it was them. */
const WORD = 'open';

/** `waits`: they use it, and the phone let go of what it had: the next right PIN puts it back. */
type Face = 'off' | 'on' | 'waits';
interface Note {
  mark: string;
  face: Face;
  /** Wrong PINs in a row. */
  wrong: number;
}
export interface Lock {
  on: boolean;
  face: Face;
  wrong: number;
  /** `shade`: the app isn't in front, and shows nothing of theirs. */
  is: 'open' | 'shade' | 'locked';
  /** Goes up each time they stand before it. */
  times: number;
}

let note: Note | null = null;
let now: Lock = { on: false, face: 'off', wrong: 0, is: 'open', times: 0 };
/** When they left it; null while they are here. */
let leftAt: number | null = null;
const heard = new Set<() => void>();
const listen = (hear: () => void) => {
  heard.add(hear);
  return () => void heard.delete(hear);
};
const put = (next: Partial<Pick<Lock, 'is' | 'times'>> = {}) => {
  now = {
    ...now,
    on: note !== null,
    face: note?.face ?? 'off',
    wrong: note?.wrong ?? 0,
    ...next,
  };
  heard.forEach((hear) => hear());
};
const write = (next: Note | null, also?: Parameters<typeof put>[0]) => {
  note = next;
  if (next) localStorage.setItem(KEY, JSON.stringify(next));
  else localStorage.removeItem(KEY);
  put(also);
};

/** A phone whose app has the part that makes the mark. */
export const canLock = (): boolean => appPin.there();
export const useLock = (): Lock => useSyncExternalStore(listen, () => now);
export const isLocked = (): boolean => now.is === 'locked';
/** What a try that didn't open it says. */
export const wrongWords = (said: 'again' | number): string =>
  said === 'again'
    ? 'That didn’t work. Please try again.'
    : wrongPinWords(said);

/** As TipMe starts: closed is locked. */
export function wakeLock(): void {
  const text = canLock() ? localStorage.getItem(KEY) : null;
  note = text ? (JSON.parse(text) as Note) : null;
  leftAt = null;
  put({ is: note ? 'locked' : 'open', times: 0 });
}

/** Another app is in front, or the phone's own screen. Its box for a face is neither. */
export function leftApp(at: number): void {
  if (!note || leftAt !== null) return;
  leftAt = at;
  if (now.is === 'open') put({ is: 'shade' });
}
export function cameBack(at: number): void {
  if (leftAt === null) return;
  const away = at - leftAt;
  leftAt = null;
  if (!note) return;
  // A clock that was turned back says nothing about how long it was.
  if (now.is === 'shade' && away >= 0 && away < AWAY_MS) put({ is: 'open' });
  // Also when it still was: they stand before it again.
  else put({ is: 'locked', times: now.times + 1 });
}
export const openUp = (): void => put({ is: 'open' });

/** Too easy to guess: a run, one part again and again, or three pairs. */
export const isEasyAppPin = (pin: string): boolean =>
  ['01234567890', '09876543210'].some((run) => run.includes(pin)) ||
  /^(\d{1,3})\1+$/.test(pin) ||
  /^(\d)\1(\d)\2(\d)\3$/.test(pin);

/** A first PIN, or another. False: the phone couldn't keep it, and what there was still holds. */
export async function lockWith(pin: string): Promise<boolean> {
  const mark = await appPin.mark(pin, true).catch(() => null);
  if (!mark) return false;
  write({ mark, face: note?.face ?? 'off', wrong: 0 });
  await faceBack();
  return true;
}

/**
 * Whether it is their PIN: how many tries are left when it isn't (none: only signing in again helps), and `gone`
 * when the phone can't tell any more; `again`: it couldn't just now. A try is counted before it is looked at, so closing TipMe never wins one back.
 */
export async function tryPin(
  pin: string,
): Promise<'right' | 'gone' | 'again' | number> {
  const had = note;
  if (!had) return 'gone';
  if (had.wrong >= TRIES) return 0;
  write({ ...had, wrong: had.wrong + 1 });
  const mark = await appPin.mark(pin, false).catch(() => undefined);
  // Signed out meanwhile, or the phone lost the key.
  if (!note || mark === null) return 'gone';
  if (mark === undefined) {
    // It wasn't looked at.
    write({ ...note, wrong: had.wrong });
    return 'again';
  }
  if (mark !== had.mark) {
    // The fifth, inside Settings: shut from there too.
    if (note.wrong >= TRIES) put({ is: 'locked' });
    return TRIES - note.wrong;
  }
  write({ ...note, wrong: 0 });
  await faceBack();
  return 'right';
}

const keepFace = async () => {
  const kept = await lockFace.keep(WORD).then(
    () => true,
    () => false,
  );
  if (note) write({ ...note, face: kept ? 'on' : 'waits' });
};
/** The phone let go of what it had, and a PIN says it is them. */
const faceBack = async () => {
  if (note?.face === 'waits' && lockFace.kind()) await keepFace();
};
/** They look or touch once, so it is they who turn it on. */
export async function faceOn(why: string): Promise<boolean> {
  if (!(await lockFace.ask(why)) || !note) return false;
  await keepFace();
  return true;
}
export function faceOff(): void {
  if (note) write({ ...note, face: 'off' });
  void lockFace.forget().catch(() => undefined);
}
/** The phone's own way in. It counts as no try: the phone counts those itself. */
export async function tryFace(
  why: string,
): Promise<'right' | Extract<FaceRead, string>> {
  if (!note || note.wrong >= TRIES) return 'gone';
  const read = await lockFace.read(why);
  if (!note) return 'gone';
  if (typeof read !== 'string') {
    write({ ...note, wrong: 0 });
    return 'right';
  }
  if (read === 'gone') write({ ...note, face: 'waits' });
  return read;
}

/** Off, and nothing of it is left. */
export function lockOff(): void {
  write(null, { is: 'open' });
  localStorage.removeItem(CODE);
  void appPin.forget().catch(() => undefined);
  void lockFace.forget().catch(() => undefined);
}
/** Signed out: the lock was this person's. */
export function forgetLock(): void {
  if (!note) return;
  localStorage.setItem(AGAIN, 'yes');
  lockOff();
}

/** Whether to offer it now; `tipped`: they had been tipped before. */
export const mayOffer = (tipped: boolean): boolean =>
  canLock() &&
  !note &&
  (localStorage.getItem(AGAIN) !== null ||
    (tipped && localStorage.getItem(ASKED) === null));
export function offered(): void {
  localStorage.removeItem(AGAIN);
  localStorage.setItem(ASKED, 'yes');
}
