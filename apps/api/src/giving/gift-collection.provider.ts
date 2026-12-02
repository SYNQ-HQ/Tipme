import type { Provider } from '@nestjs/common';
import {
  pretendGiftCollection,
  unchosenGiftCollection,
  type GiftCollection,
} from '@tipme/database';
import { type MockProvider, wiredPaymentProvider } from '@tipme/payments';
import { API_CONFIG, type ApiConfig } from '../config.js';
import { PAYMENT_PROVIDER_TOKEN } from '../checkout/payment-provider.provider.js';

/**
 * TipMe Giving's collection boundary (Task 18, spec §4.2). Pretend money only (ruling G-R40): on the
 * pretend provider, gifts are pretend checkouts. A copy wired to the real partner (`bachs-sandbox`,
 * `bachs-live`) gets the unchosen collection: every gift start and read-back answers 503
 * GIVING_COLLECTION_NOT_CHOSEN, and building it never throws, so the API still starts (G-R20).
 * TODO(O1): the chosen money flow (option A or B) replaces the unchosen collection here.
 * TODO(giving-live): and only once the owner opens Giving to real money.
 */
export const GIFT_COLLECTION = Symbol('GIFT_COLLECTION');

export const giftCollectionProvider: Provider<GiftCollection> = {
  provide: GIFT_COLLECTION,
  inject: [API_CONFIG, PAYMENT_PROVIDER_TOKEN],
  useFactory: (config: ApiConfig, mock: MockProvider): GiftCollection =>
    wiredPaymentProvider(config.PAYMENT_PROVIDER) === 'mock'
      ? pretendGiftCollection(mock)
      : unchosenGiftCollection(config.PAYMENT_PROVIDER),
};
