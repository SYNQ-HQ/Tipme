/**
 * Pro sold by the App Store and Google Play (ADR-0019). The store charges, renews and refunds; TipMe
 * only reads what it says. These are the two rules TipMe adds: when a subscription keeps Pro on, and
 * when to ask the store about it again.
 */

const MINUTE_MS = 60_000;
/** How long Pro outlives its paid date while the store can't be read. */
export const STORE_SLACK_MS = 3 * 24 * 60 * MINUTE_MS;
/** How often a subscription is read, so a refund made at the store is noticed. */
export const STORE_RECHECK_MS = 6 * 60 * MINUTE_MS;
/** While a renewal is due, or a read failed. */
export const STORE_RETRY_MS = 5 * MINUTE_MS;

interface Dated {
  /** As the contracts' StoreSubscriptionState. */
  state: 'ACTIVE' | 'GRACE' | 'RETRY' | 'ENDED' | 'REVOKED';
  /** The paid date, or the end of the store's own grace. */
  coveredUntil: Date;
}

export const storeCovers = (sub: Dated, now: Date): boolean =>
  (sub.state === 'ACTIVE' || sub.state === 'GRACE') &&
  now.getTime() < sub.coveredUntil.getTime() + STORE_SLACK_MS;

/** When to read it again; null when the store has nothing more to say about it. */
export function nextStoreCheck(sub: Dated, now: Date): Date | null {
  if (sub.state === 'ENDED' || sub.state === 'REVOKED') return null;
  const routine = now.getTime() + STORE_RECHECK_MS;
  if (sub.state === 'RETRY') return new Date(routine);
  const due = sub.coveredUntil.getTime();
  if (due <= now.getTime()) return new Date(now.getTime() + STORE_RETRY_MS);
  return new Date(Math.min(routine, due + MINUTE_MS));
}
