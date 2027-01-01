import { CONNECTION_COPY } from '@/lib/connection-copy';
import {
  AMOUNT_MISMATCH,
  CHECK_UNREACHED,
  DOLLARS_CLOSED,
  QUOTE_STALE,
  START_ENDED,
  START_UNKNOWN,
  amountsChanged,
} from '@/lib/tip-form-words';

export type TipTrouble = {
  title: string;
  words: string;
  /**
   * `warn` when paying again now could pay twice, or only dollars are closed; every other tip never
   * started.
   */
  tone: 'bad' | 'warn';
  /**
   * The one button's job: send it again, load the page again, tap Tip again, tip in naira instead,
   * nothing yet, or ask about the same tip (`check`). At `wait` and `check` the tip can't be changed: it may have started.
   */
  next: 'again' | 'refresh' | 'tip' | 'naira' | 'wait' | 'check';
};

const NOT_SENT = 'Not sent yet';
const NOT_YET = {
  title: 'Don’t tip again yet',
  tone: 'warn',
} as const;
/** Only for a tip that never reached TipMe: the form pays nothing before our API has answered. */
const NOT_PAID = 'You haven’t paid anything.';

/**
 * The tip form's answer in the review board's words (25 Dec 2026), or null when nothing is wrong.
 * Which answer it is comes from the form (use-appreciation-form.ts); one the board doesn't show
 * keeps the form's own words.
 */
export function tipTrouble({
  answer,
  recipient,
  rangeText,
  waited = false,
}: {
  answer: string;
  recipient: string;
  /** The amounts this page allows, as the form says them. */
  rangeText: string;
  /** The few minutes TipMe needs to check a payment have passed. */
  waited?: boolean;
}): TipTrouble | null {
  if (!answer) return null;
  const notSent = { title: NOT_SENT, tone: 'bad' } as const;
  switch (answer) {
    case START_UNKNOWN:
      return waited
        ? {
            ...NOT_YET,
            words:
              'We still don’t know whether your payment started. Check again: it’s the same tip, so you can’t pay twice.',
            next: 'check',
          }
        : {
            ...NOT_YET,
            words:
              'We couldn’t confirm whether your payment started. Wait a few minutes while TipMe checks.',
            next: 'wait',
          };
    case CHECK_UNREACHED:
      return {
        ...NOT_YET,
        words:
          'We couldn’t reach TipMe to check your payment. Check your connection, then check again.',
        next: 'check',
      };
    case amountsChanged(rangeText):
      return {
        title: `${recipient}’s amounts have changed`,
        words: 'Nothing was charged. Refresh the page to see the new ones.',
        tone: 'bad',
        next: 'refresh',
      };
    case DOLLARS_CLOSED:
      return {
        title: DOLLARS_CLOSED,
        words: 'You can still tip in naira.',
        tone: 'warn',
        next: 'naira',
      };
    case AMOUNT_MISMATCH:
      return { ...notSent, words: answer, next: 'refresh' };
    case CONNECTION_COPY.tipOffline:
      return { ...notSent, words: `${answer} ${NOT_PAID}`, next: 'again' };
    case CONNECTION_COPY.tipDropped:
      return {
        ...notSent,
        words: `The connection dropped before your tip reached us. ${NOT_PAID}`,
        next: 'again',
      };
    case QUOTE_STALE:
    case START_ENDED:
      return { ...notSent, words: answer, next: 'tip' };
    default:
      return { ...notSent, words: answer, next: 'again' };
  }
}
