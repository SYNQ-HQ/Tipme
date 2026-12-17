// A share change made on this page (today's Share of tips section), told to the rest of the page
// so the poster's staff card re-reads it. Local only: no server signal is sent, because a ping to
// the business when a staff member answers would tell it when they answered (spec 11, M14).
// Relative imports only: node --test reads this file.

export const SHARES_CHANGED = 'tipme:business-shares-changed';

export type SharesChange = { kind: 'proposed' | 'answered' };

export function announceSharesChanged(
  kind: SharesChange['kind'],
  target: EventTarget = window,
): void {
  target.dispatchEvent(
    new CustomEvent<SharesChange>(SHARES_CHANGED, { detail: { kind } }),
  );
}
