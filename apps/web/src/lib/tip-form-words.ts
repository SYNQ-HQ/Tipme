// What the tip form says when a tip needs more than another try. Named here so each look of the form
// can tell these apart (components/pub/tip-trouble.ts) without a second copy of the words.

export const AMOUNT_MISMATCH =
  'We couldn’t confirm this amount, so nothing was charged. Please refresh the page and try again.';
/** Our payment partner's answer never came: paying again now could pay twice. */
export const START_UNKNOWN =
  'We couldn’t confirm whether your payment started. Please don’t tip again yet: wait a few minutes, and TipMe will check. Nothing is shown as paid until it is confirmed.';
/** Checking on that payment got no answer: what became of it is still not known. */
export const CHECK_UNREACHED =
  'We couldn’t reach TipMe to check your payment. Please don’t tip again yet: check your connection, then try again.';
/** That payment is over without having opened, so a new tip can't pay twice. */
export const START_ENDED =
  'That payment can’t go ahead any more. You can tip again.';
/** Refused before any payment: usually the page's amounts changed since it loaded (PR-012). */
export const amountsChanged = (rangeText: string) =>
  `That amount can’t be tipped here right now (this page allows ${rangeText}). Please refresh the page to see the current amounts.`;
/** Tips from abroad (ADR-0018): refused before any payment. Naira still works. */
export const DOLLARS_CLOSED = 'Dollar tips are closed right now';
export const QUOTE_STALE = 'That took a little too long. Please tap Tip again.';
