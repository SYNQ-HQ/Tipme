import type { Provider } from '@nestjs/common';
import {
  pretendGiftCollection,
  unchosenGiftCollection,
  type GiftCollections,
} from '@tipme/database';
import {
  type BachsProvider,
  type MockProvider,
  type PaymentProviderName,
  wiredPaymentProvider,
} from '@tipme/payments';
import { API_CONFIG, type ApiConfig } from '../config.js';
import { PAYMENT_PROVIDER_TOKEN } from '../checkout/payment-provider.provider.js';

/**
 * TipMe Giving's collection boundary (spec §4.2, §5.3): one collection per route. Pretend money only
 * (ruling G-R40): on the pretend provider the direct route's gifts are pretend checkouts. A copy
 * wired to the real partner (`bachs-sandbox`, `bachs-live`) gets the unchosen collection on both
 * routes: every gift start and read-back answers 503 GIVING_COLLECTION_NOT_CHOSEN, and building it
 * never throws, so the API still starts (G-R20), and production can't take a real gift.
 * TODO(giving-collect): the You collect route's collection replaces the unchosen one (Task 6).
 */
export const GIFT_COLLECTIONS = Symbol('GIFT_COLLECTIONS');

export function giftCollectionsFor(
  name: PaymentProviderName,
  // `bachs` is for the You collect collection (Task 6).
  deps: { mock: MockProvider; bachs: BachsProvider | null },
): GiftCollections {
  return wiredPaymentProvider(name) === 'mock'
    ? {
        direct: pretendGiftCollection(deps.mock),
        collect: unchosenGiftCollection('mock'),
      }
    : {
        direct: unchosenGiftCollection(name),
        collect: unchosenGiftCollection(name),
      };
}

export const giftCollectionProvider: Provider<GiftCollections> = {
  provide: GIFT_COLLECTIONS,
  inject: [API_CONFIG, PAYMENT_PROVIDER_TOKEN],
  useFactory: (config: ApiConfig, mock: MockProvider): GiftCollections =>
    giftCollectionsFor(config.PAYMENT_PROVIDER, { mock, bachs: null }),
};
