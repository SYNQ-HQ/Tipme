import { CONNECTION_COPY } from '@/lib/connection-copy';
import {
  AMOUNT_MISMATCH,
  QUOTE_STALE,
  START_UNKNOWN,
  amountsChanged,
} from '@/lib/tip-form-words';

export type TipTrouble = {
  title: string;
  words: string;
  /** `warn` only when paying again now could pay twice; every other tip never started. */
  tone: 'bad' | 'warn';
  /** The one button's job: send it again, load the page again, tap Tip again, or nothing yet. */
  next: 'again' | 'refresh' | 'tip' | 'wait';
};

const NOT_SENT = 'Not sent yet';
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
}: {
  answer: string;
  recipient: string;
  /** The amounts this page allows, as the form says them. */
  rangeText: string;
}): TipTrouble | null {
  if (!answer) return null;
  const notSent = { title: NOT_SENT, tone: 'bad' } as const;
  switch (answer) {
    case START_UNKNOWN:
      return {
        title: 'Don’t tip again yet',
        words:
          'We couldn’t confirm whether your payment started. Wait a few minutes while TipMe checks.',
        tone: 'warn',
        next: 'wait',
      };
    case amountsChanged(rangeText):
      return {
        title: `${recipient}’s amounts have changed`,
        words: 'Nothing was charged. Refresh the page to see the new ones.',
        tone: 'bad',
        next: 'refresh',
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
      return { ...notSent, words: answer, next: 'tip' };
    default:
      return { ...notSent, words: answer, next: 'again' };
  }
}
