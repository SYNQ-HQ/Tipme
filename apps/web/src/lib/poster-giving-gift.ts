// The poster Gift detail's decisions as pure functions (the Giving board's G4, 15 Dec 2026: L1 calm,
// the gift on paper, on the base scene in light and dark). Relative imports only: node --test reads
// this file. Nothing here makes a number or a step up: every one is today's gift read's.

/**
 * A gift's own page (/dashboard/giving/gifts/<id>). Its receipt (…/receipt) is the board's G7 and
 * still today's. Next keeps a hidden earlier route mounted (cacheComponents), so the poster checks.
 */
export const isGivingGiftPath = (pathname: string): boolean =>
  /^\/dashboard\/giving\/gifts\/[^/]+\/?$/.test(pathname);

/** A gift's status as the board draws it (stTag): the word always, a tone only when it is not done. */
export type GiftStatusTag = { tone: 'warn' | 'bad' | null; dot: boolean };

export function giftStatusTag(
  status: 'pending' | 'successful' | 'failed' | 'refunded',
): GiftStatusTag {
  if (status === 'pending') return { tone: 'warn', dot: true };
  if (status === 'refunded') return { tone: 'warn', dot: false };
  if (status === 'failed') return { tone: 'bad', dot: false };
  return { tone: null, dot: false };
}

/** A timeline step's lamp (board .gsteps): ticked, lit as the one still to come, or waiting. */
export type TimelineLamp = 'done' | 'now' | 'todo';

/**
 * The lamps of today's timeline steps (giftTimelineSteps), as the board's g4 lights them: a done
 * step is ticked; the first one not done (first of all, or right after a done one) is lit; a failed
 * gift's single step is never lit, since nothing more is coming.
 */
export function timelineLamps(
  steps: readonly { step: string; done: boolean }[],
): TimelineLamp[] {
  return steps.map((entry, index) => {
    if (entry.done) return 'done';
    if (entry.step === 'failed') return 'todo';
    return index === 0 || steps[index - 1]?.done ? 'now' : 'todo';
  });
}
