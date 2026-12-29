import type { GiftStart } from '@tipme/contracts';
import { startGift } from '../api-client.ts';
import { leaveEmail } from '../pay/own-email.ts';
import { isPayPath } from '../pay/pay-path.ts';
import { giveDeviceKey } from './give-api.ts';
import { withGiftToken } from './gift-pay.ts';
import { giftTokenKey } from './pending-gift.ts';

/**
 * Starts a gift and leaves for its payment page, our payment partner's or our own: null when leaving,
 * else the API's code for why it didn't start. Shared by today's giving form and the redesigned one.
 * The email typed for the receipt waits for our own page in this tab alone, so it is in no address.
 */
export async function startGiftAndLeave(
  gift: GiftStart,
): Promise<string | null> {
  let storage: Storage | undefined;
  try {
    storage = sessionStorage;
  } catch {
    storage = undefined;
  }
  const result = await startGift(gift, giveDeviceKey(storage));
  if (!result.ok) return result.code;
  // The receipt's token stays in this tab, never in an address a server logs (as for tips).
  try {
    storage?.setItem(
      giftTokenKey(result.data.giftId),
      result.data.receiptToken,
    );
  } catch {
    // Without session storage the receipt asks for its link; the email carries it too.
  }
  const next = withGiftToken(
    result.data.checkoutUrl,
    result.data.giftId,
    result.data.receiptToken,
  );
  const page = new URL(next, location.origin);
  if (page.origin === location.origin && isPayPath(page.pathname))
    leaveEmail(result.data.giftId, gift.email ?? null);
  location.assign(next);
  return null;
}
