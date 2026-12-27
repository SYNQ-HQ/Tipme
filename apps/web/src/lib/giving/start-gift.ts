import type { GiftStart } from '@tipme/contracts';
import { startGift } from '@/lib/api-client';
import { giveDeviceKey } from './give-api';
import { giftTokenKey } from './pending-gift';

/**
 * Starts a gift and leaves for our payment partner's page: null when leaving, else the API's code
 * for why it didn't start. Shared by today's giving form and the redesigned one.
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
  location.assign(result.data.checkoutUrl);
  return null;
}
