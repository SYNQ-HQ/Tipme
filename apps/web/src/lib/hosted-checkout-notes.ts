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
  /** What to pay is not what it was: the redesign's Pay says the new total. */
  newTotal?: true;
}

/** The checkout is already paying (Pay was pressed earlier, and the person came back): C2. */
export const STARTED_NOTE: PayNote = {
  tone: 'calm',
  title: 'You started paying already',
  body: 'Continue to finish on our payment partner’s page. It’s still one tip and one payment.',
  carryOn: true,
};

/**
 * The words around Pay. `ownPage` (board PY5, owner 22 Dec 2026): Pay leads to TipMe's own payment
 * page, so nothing here sends anyone to the partner's. Without it, everything reads as it did.
 */
export function nextWordsOf(view: { ownPage?: true }): {
  own: boolean;
  busy: string;
  trust: string;
  started: PayNote;
} {
  return view.ownPage
    ? {
        own: true,
        busy: 'One moment',
        trust:
          'Next, pay by card or bank transfer. TipMe never sees your card details.',
        started: {
          ...STARTED_NOTE,
          body: 'Continue to finish. It’s still one tip and one payment.',
        },
      }
    : {
        own: false,
        busy: 'Taking you there',
        trust:
          'You pay on our payment partner’s secure page, by card or bank. TipMe never stores your card details.',
        started: STARTED_NOTE,
      };
}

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
        newTotal: true,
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

/**
 * Where the sharing line links (owner, 20 Dec 2026): the privacy notice. It has no apps-and-sites
 * section yet (the draft isn't published), so the notice itself rather than an anchor to nothing.
 */
export const SHARE_LINK = '/legal/privacy';

/**
 * C1's line above Pay (owner, 20 Dec 2026): who may see the supporter's name and message. An app's
 * checkout names the app; a key's names the return URL's host, or "the site that sent you here".
 */
export function shareLineOf(view: {
  appName?: string | null;
  viaApp?: boolean;
  returnHost: string | null;
}): string {
  const who =
    view.appName?.trim() ||
    (view.viaApp
      ? 'the app that sent you here'
      : view.returnHost || 'the site that sent you here');
  return `Your name and message may be shared with ${who}.`;
}

interface WordsView {
  status: string;
  /** Present (even null) only from an API that takes Pay's words. */
  message?: string | null;
}

const takesWords = (view: WordsView) => 'message' in view;

/**
 * Whether C1's fields and sharing line show: pending, from an API that takes Pay's words (an older
 * one ignores them, review I-2), with no note on the card (board C6 draws none, review I-1), and
 * only until Pay is first pressed in this tab: boards C2 (taking you there) and C6 draw neither, so
 * they never come back for a busy press or a Try again (review I-B). After a press the words stay as
 * left, but can't change, so a replay never drops an edit.
 */
export function wordsEditable(
  view: WordsView,
  note: PayNote | null,
  pressed = false,
): boolean {
  return view.status === 'pending' && takesWords(view) && !note && !pressed;
}

/**
 * The name on C2, C3 and C6's "Tip from" line, or null for no line. From an API that takes Pay's
 * words, once Pay is pressed it is what the supporter left in this tab, trimmed (none when cleared),
 * never the site's pre-fill (review I-A); the view carries no name after Pay (ruling m-A), so a tab
 * reloaded mid-payment shows no line. Before a press the field shows the name instead. An older API
 * keeps its read-only line from the view.
 */
export function tipFromOf(
  view: WordsView & { supporterName: string | null },
  typedName: string,
  pressed: boolean,
): string | null {
  if (!takesWords(view)) return view.supporterName || null;
  if (pressed) return typedName.trim() || null;
  return view.status === 'pending' ? null : view.supporterName || null;
}

/**
 * Pay's body: the fields as left while the checkout is pending on an API that takes them; otherwise
 * nothing (paying: the tip holds its words; an older API: nothing the supporter didn't see).
 */
export function payBodyOf(
  view: WordsView,
  words: { name: string; message: string },
): { supporterName?: string; message?: string } {
  if (view.status !== 'pending' || !takesWords(view)) return {};
  return payWordsOf(words.name, words.message);
}

/**
 * Step 9 (review I-2; round 7, R6-1): the app's fee Pay sends, only when the page showed one. With
 * none it is left out: the API reads absent as no fee, and an API without the field still takes Pay.
 */
export function payFeeOf(
  view: { appFee?: { feeMinor: string } | null } | null,
): { appFeeMinor?: string } {
  const fee = view?.appFee?.feeMinor;
  return fee && fee !== '0' ? { appFeeMinor: fee } : {};
}

/**
 * What Pay sends from C1's fields: each as left, trimmed. An empty one is sent empty, so the tip
 * has none (the site's own words are used only when a page sends nothing at all).
 */
export function payWordsOf(
  name: string,
  message: string,
): { supporterName: string; message: string } {
  return { supporterName: name.trim(), message: message.trim() };
}
