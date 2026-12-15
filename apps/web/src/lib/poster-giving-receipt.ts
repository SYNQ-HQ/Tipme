// The poster Gift receipt's decisions as pure functions (the Giving board's G7, approved 15 Dec 2026:
// L1 calm, the receipt on paper, on the base scene in light and dark). One receipt, two pages: the
// organisation's printable copy in the dashboard and the giver's own at /gift/<id>. Relative imports
// only: node --test reads this file. Nothing here makes a number, a status or a word up: every one is
// today's receipt read's (GIVING_COPY.receipt).

/** A gift's status as its receipt reads it (contracts GiftReceiptStatus). */
export type ReceiptStatus = 'pending' | 'successful' | 'failed' | 'refunded';

/**
 * A gift's receipt in the dashboard (/dashboard/giving/gifts/<id>/receipt). Next keeps a hidden
 * earlier route mounted (cacheComponents), so the poster checks its own path.
 */
export const isGivingReceiptPath = (pathname: string): boolean =>
  /^\/dashboard\/giving\/gifts\/[^/]+\/receipt\/?$/.test(pathname);

/**
 * What sits above the receipt's heading (board rcpt): the purple tick on a confirmed gift, the amber
 * "Checking" tag while it is pending, nothing on a failed or refunded one.
 */
export function receiptMark(status: ReceiptStatus): 'tick' | 'checking' | null {
  if (status === 'successful') return 'tick';
  if (status === 'pending') return 'checking';
  return null;
}

/**
 * The printed "CONFIRMED" stamp beside the amount (board note: printed, still, and only on a
 * confirmed gift). Never on a pending, failed or refunded one.
 */
export const receiptStamped = (status: ReceiptStatus): boolean =>
  status === 'successful';

/** The giver's page states (board G7's giver states), from today's own reads. */
export type GiverReceiptView =
  'loading' | 'unreachable' | 'incomplete' | 'not-found' | 'gift';

/**
 * Which of the giver's screens shows, exactly as today's page chooses: still loading, but the API
 * gave no answer or the checks stopped, is "can't reach TipMe"; otherwise the screen's own kind.
 */
export function giverReceiptView(
  kind: 'loading' | 'incomplete' | 'not-found' | 'gift',
  noAnswer: boolean,
  stopped: boolean,
): GiverReceiptView {
  if (kind === 'loading' && (noAnswer || stopped)) return 'unreachable';
  return kind;
}

/**
 * The "Connection lost" slip over the receipt (board "Giver: connection lost"), on today's rule: the
 * API gave no answer, or the browser is offline while the gift can still change.
 */
export const receiptConnectionLost = (
  noAnswer: boolean,
  online: boolean,
  final: boolean,
): boolean => noAnswer || (!online && !final);

/**
 * The giant amount's size measure (board .gbig --n): the characters of the formatted amount less the
 * currency sign, plus 0.6 for the smaller sign. Sized for the final figure.
 */
export const receiptAmountMeasure = (formatted: string): number =>
  formatted.replace(/^₦/, '').length + 0.6;
