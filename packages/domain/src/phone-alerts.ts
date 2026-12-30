import { nairaText } from './earnings.js';

/** Something that sends a phone notification (ADR-0020). */
export type PhoneAlertEvent =
  | { kind: 'tip'; netMinor: bigint; from: string | null }
  | {
      kind: 'withdrawal_paid' | 'withdrawal_failed';
      amountMinor: bigint;
      /** The business or organisation it was for; null when it was the person's own. */
      whose: string | null;
    }
  /** The bell's own words, which can name an amount or a business. */
  | { kind: 'account'; title: string; body: string };

const SEE_IT = 'Open TipMe to see it.';
const SEE_WHAT_TO_DO = 'Open TipMe to see what to do.';
/** A lock screen shows about four lines. */
const LONGEST = 180;
const cut = (words: string) =>
  words.length > LONGEST ? `${words.slice(0, LONGEST - 1).trimEnd()}…` : words;

/**
 * What the lock screen says. `details`: this phone's owner chose to show names and amounts there; without
 * it the words only say what happened, because anyone holding the phone can read them.
 */
export function phoneAlertWords(
  event: PhoneAlertEvent,
  details: boolean,
): { title: string; body: string } {
  if (event.kind === 'account')
    return details
      ? { title: cut(event.title), body: cut(event.body) }
      : { title: 'Your account needs attention', body: SEE_WHAT_TO_DO };
  if (event.kind === 'tip')
    return {
      title: 'You got a tip',
      body: details
        ? cut(`${nairaText(event.netMinor)} from ${event.from ?? 'Anonymous'}`)
        : SEE_IT,
    };
  const landed = event.kind === 'withdrawal_paid';
  const amount = nairaText(event.amountMinor);
  return {
    title: `${event.whose === null ? 'Your' : 'A'} withdrawal ${landed ? 'has landed' : 'didn’t go through'}`,
    body: !details
      ? landed
        ? SEE_IT
        : SEE_WHAT_TO_DO
      : event.whose !== null
        ? cut(`${amount} for ${event.whose}`)
        : landed
          ? `${amount} is in your bank account.`
          : `${amount} is back in your balance.`,
  };
}

const MINUTE_MS = 60_000;
const WAITS = [
  MINUTE_MS / 4,
  MINUTE_MS,
  5 * MINUTE_MS,
  30 * MINUTE_MS,
  120 * MINUTE_MS,
];

/** How long to wait after this many tries that got no answer; null once it is not worth another. */
export const phoneAlertRetryMs = (attempts: number): number | null =>
  WAITS[attempts - 1] ?? null;
