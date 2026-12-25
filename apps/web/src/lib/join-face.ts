import type { HeartMood } from '@/components/dashboard-redesign/heart';

/**
 * Words that stop someone rather than ask them to look again: locked out, too many codes, or the
 * security check. The heart keeps away from those (owner, 25 Dec 2026).
 */
const STOPS = [
  /^Too many /,
  /^You’ve asked for /,
  /security check/,
  /can’t get a code right now/,
];
export const isStop = (words: string) => STOPS.some((stop) => stop.test(words));

/** The heart over the email and code steps; null where no face belongs. */
export function codeFace({
  step,
  busy,
  error,
  spent,
}: {
  step: 'email' | 'code';
  busy: boolean;
  error: string;
  /** The code can't work any more: a new one is the way on. */
  spent: boolean;
}): HeartMood | null {
  if (error && isStop(error)) return null;
  if (busy) return 'busy';
  if (spent || error.startsWith('Enter ')) return 'wonder';
  if (error) return 'oops';
  return step === 'code' ? 'busy' : 'glad';
}

/** The heart over choosing a username. */
export function usernameFace({
  looking,
  busy,
  refused,
  failed,
}: {
  looking: boolean;
  busy: boolean;
  /** Taken, kept or too short: another name is the way on. */
  refused: boolean;
  failed: boolean;
}): HeartMood {
  if (busy || looking) return 'busy';
  if (refused) return 'wonder';
  return failed ? 'oops' : 'glad';
}
