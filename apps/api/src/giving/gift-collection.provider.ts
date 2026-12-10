import type { Provider } from '@nestjs/common';
import {
  collectGiftCollection,
  pretendGiftCollection,
  unchosenGiftCollection,
  type CollectGiftProvider,
  type GiftCollections,
} from '@tipme/database';
import {
  type BachsProvider,
  type MockProvider,
  type PaymentProviderName,
  wiredPaymentProvider,
} from '@tipme/payments';
import { API_CONFIG, type ApiConfig } from '../config.js';
import {
  BACHS_PROVIDER_TOKEN,
  PAYMENT_PROVIDER_TOKEN,
} from '../checkout/payment-provider.provider.js';

/**
 * TipMe Giving's collection boundary (spec §4.2, §5.3): one collection per route.
 * - The pretend provider takes gifts on both routes: the direct route's as pretend checkouts, the
 *   You collect route's on TipMe's own pretend account.
 * - A sandbox copy wired to the partner takes the You collect route's gifts on TipMe's own account;
 *   its direct route stays unchosen (503 GIVING_COLLECTION_NOT_CHOSEN), and building it never throws,
 *   so the API still starts (G-R20).
 * - A live copy takes none: production can't take a real gift.
 */
export const GIFT_COLLECTIONS = Symbol('GIFT_COLLECTIONS');

/** A provider as a You collect gift's, or null when it can't create a checkout on TipMe's account. */
function collectCapable(
  provider: MockProvider | BachsProvider | null,
): CollectGiftProvider | null {
  return provider?.initializeCollectCheckout
    ? (provider as unknown as CollectGiftProvider)
    : null;
}

export function giftCollectionsFor(
  name: PaymentProviderName,
  deps: { mock: MockProvider; bachs: BachsProvider | null },
): GiftCollections {
  const wired = wiredPaymentProvider(name);
  if (wired === 'mock')
    return {
      direct: pretendGiftCollection(deps.mock),
      collect: collectGiftCollection(
        deps.mock as unknown as CollectGiftProvider,
      ),
    };
  const bachs = wired === 'bachs-sandbox' ? collectCapable(deps.bachs) : null;
  return {
    direct: unchosenGiftCollection(name),
    collect: bachs
      ? collectGiftCollection(bachs)
      : // TODO(giving-live): slice 3, and only with the P2-9 agreement on file.
        unchosenGiftCollection(name),
  };
}

export const giftCollectionProvider: Provider<GiftCollections> = {
  provide: GIFT_COLLECTIONS,
  inject: [API_CONFIG, PAYMENT_PROVIDER_TOKEN, BACHS_PROVIDER_TOKEN],
  useFactory: (
    config: ApiConfig,
    mock: MockProvider,
    bachs: BachsProvider | null,
  ): GiftCollections =>
    giftCollectionsFor(config.PAYMENT_PROVIDER, { mock, bachs }),
};
