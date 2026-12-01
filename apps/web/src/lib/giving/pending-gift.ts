/**
 * Per-tab hand-off between the giving flow and the gift receipt (sessionStorage), as pending-tip.ts
 * is for tips: the receipt token once it has left the URL fragment. Task 18's start-a-gift step
 * stores it here before it opens `/gift/<id>`.
 */
export const giftTokenKey = (giftId: string) => `tipme.gift-token.${giftId}`;

/**
 * The receipt token: from the `#t=` fragment, else from this tab's session. Null when absent.
 * Pure over its inputs so it is tested in Node (test/gift-status.test.mjs).
 */
export function currentGiftToken(
  giftId: string,
  hash: string,
  storage: Pick<Storage, 'getItem'> | undefined,
): string | null {
  const fromHash = new URLSearchParams(hash.replace(/^#/, '')).get('t');
  if (fromHash) return fromHash;
  try {
    return storage?.getItem(giftTokenKey(giftId)) || null;
  } catch {
    return null;
  }
}
