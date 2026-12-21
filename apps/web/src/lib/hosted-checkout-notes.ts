import { statusTokenKey } from './pending-tip.ts';

// The hosted checkout's notes on its tip card (the public board's C2, C3 and C6, owner 17 Dec 2026,
// "go with defaults"): what Pay's answer means, in words. Every word is the board's.

/** The note's colour: calm (the page's own card), warn (amber) or bad (red). */
export type NoteTone = 'calm' | 'warn' | 'bad';

export interface PayNote {
  tone: NoteTone;
  title: string;
  body: string;
  /**
   * The checkout can't be paid here any more (TIP_NOT_PAYABLE): no Pay or Try again, no trust line;
   * the way on is back to the site.
   */
  dead?: true;
  /** Pay continues the payment already started (409 PAYMENT_IN_PROGRESS, or status paying). */
  carryOn?: true;
}

/** The checkout is already paying (Pay was pressed earlier, and the person came back): C2. */
export const STARTED_NOTE: PayNote = {
  tone: 'calm',
  title: 'You started paying already',
  body: 'Continue to finish on our payment partner’s page. It’s still one tip and one payment.',
  carryOn: true,
};

/**
 * What Pay's refusal says (C3, C6). TIPPING_NOT_OPEN covers a paused or revoked key, the live
 * payments hold and a page not taking tips; PAYMENT_ACCOUNT_REQUIRED (the page can't be paid out
 * yet) gets the same words, since Try again can't help: one neutral message that never says which.
 */
export function payNoteOf(code: string, host: string | null): PayNote {
  switch (code) {
    case 'PAYMENT_IN_PROGRESS':
      return {
        tone: 'warn',
        title: 'This tip is already being paid',
        body: 'Pay was pressed in another tab or window. Finish there, or continue here: it’s still one tip and one payment.',
        carryOn: true,
      };
    case 'TIPPING_NOT_OPEN':
    case 'PAYMENT_ACCOUNT_REQUIRED':
      return {
        tone: 'calm',
        title: 'Tips can’t be taken here right now',
        body: 'You haven’t been charged. Please try again later.',
      };
    // Step 9 (review I-2): the app's fee changed since the page read it. The page reads again.
    case 'APP_FEE_CHANGED':
      return {
        tone: 'warn',
        title: 'The app’s fee changed',
        body: 'You haven’t been charged. Check the new total, then pay.',
        carryOn: true,
      };
    case 'TIP_NOT_PAYABLE':
      return {
        tone: 'calm',
        title: 'This tip can’t be paid any more',
        body: `Go back to ${host ?? 'the site you came from'} for a new one.`,
        dead: true,
      };
    case 'RATE_LIMITED':
      return {
        tone: 'warn',
        title: 'Please wait a minute',
        body: 'Too many tries from this connection. Wait a minute, then try again.',
      };
    case 'NETWORK':
      return {
        tone: 'bad',
        title: 'We couldn’t reach TipMe',
        body: 'Check your connection and try again.',
      };
    default:
      // Not on the board: today's words for any other refusal.
      return {
        tone: 'bad',
        title: 'Payment not started',
        body: 'Something went wrong. Please try again.',
      };
  }
}

/**
 * Whether this tab paid the tip (C5): it alone holds the receipt's status token, kept by Pay. Only
 * then can "See your receipt" open it.
 */
export function paidHere(
  storage: Pick<Storage, 'getItem'> | undefined,
  tipId: string | null | undefined,
): boolean {
  if (!tipId || !storage) return false;
  try {
    return Boolean(storage.getItem(statusTokenKey(tipId)));
  } catch {
    return false;
  }
}
