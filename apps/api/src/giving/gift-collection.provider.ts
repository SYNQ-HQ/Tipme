import type { Provider } from '@nestjs/common';
import { recordedProviderName } from '@tipme/contracts';
import {
  collectGiftCollection,
  directGiftCollection,
  unchosenGiftCollection,
  type CollectGiftProvider,
  type Database,
  type DirectGiftProvider,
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
import { DatabaseProvider } from '../infra/database.js';

/**
 * TipMe Giving's collection boundary (spec §4.2, §5.3): one collection per route.
 * - The pretend provider takes gifts on both routes: the direct route's as pretend checkouts on the
 *   organisation's own pretend account, the You collect route's on TipMe's own pretend account.
 * - A sandbox copy wired to the partner takes the direct route's gifts on the organisation's own
 *   account (slice 2) and the You collect route's on TipMe's own; building it never throws, so the
 *   API still starts (G-R20).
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

/** The pretend provider as a direct gift's: a pretend checkout on the organisation's account. */
export function pretendDirect(mock: MockProvider): DirectGiftProvider {
  return {
    name: recordedProviderName(mock.name),
    startAccountCheckout: (input) =>
      mock.initializeGiftCheckout({
        giftId: input.giftId,
        amountMinor: input.amountMinor,
        currency: input.currency,
        paymentMethods: input.paymentMethods,
        successUrl: input.successUrl,
        cancelUrl: input.cancelUrl,
        idempotencyKey: input.idempotencyKey,
        accountReference: input.accountReference,
        platformFeeMinor: input.feeMinor,
      }),
    verifyTransaction: (ref, expectation) =>
      mock.verifyTransaction(ref, expectation),
  };
}

/** How long a partner checkout stays open (S10): the partner's own session life is 30 minutes. */
const DIRECT_CHECKOUT_MINUTES = 30;

/** The partner as a direct gift's: a checkout on the organisation's account, TipMe's fee on top. */
export function bachsDirect(bachs: BachsProvider): DirectGiftProvider {
  return {
    name: recordedProviderName(bachs.name),
    async startAccountCheckout(input) {
      const created = await bachs.initializePayment({
        attemptId: input.giftId,
        recipientAccountReference: input.accountReference,
        tipmeShareMinor: input.feeMinor,
        amountMinor: input.amountMinor,
        currency: input.currency,
        successUrl: input.successUrl,
        cancelUrl: input.cancelUrl,
        idempotencyKey: input.idempotencyKey,
        paymentMethods: input.paymentMethods,
      });
      if (!created.checkoutUrl)
        throw new Error('the partner answered without a checkout address');
      return {
        providerReference: created.providerReference,
        checkoutUrl: created.checkoutUrl,
        expiresAt: new Date(Date.now() + DIRECT_CHECKOUT_MINUTES * 60_000),
      };
    },
    verifyTransaction: (ref, expectation) =>
      bachs.verifyTransaction(ref, expectation),
  };
}

export function giftCollectionsFor(
  name: PaymentProviderName,
  deps: { mock: MockProvider; bachs: BachsProvider | null; db: Database },
): GiftCollections {
  const wired = wiredPaymentProvider(name);
  if (wired === 'mock')
    return {
      direct: directGiftCollection(deps.db, pretendDirect(deps.mock)),
      collect: collectGiftCollection(
        deps.mock as unknown as CollectGiftProvider,
      ),
    };
  const bachs = wired === 'bachs-sandbox' ? collectCapable(deps.bachs) : null;
  return {
    direct:
      wired === 'bachs-sandbox' && deps.bachs
        ? directGiftCollection(deps.db, bachsDirect(deps.bachs))
        : // TODO(giving-live): slice 3, and only with the P2-9 agreement on file.
          unchosenGiftCollection(name),
    collect: bachs
      ? collectGiftCollection(bachs)
      : // TODO(giving-live): slice 3, and only with the P2-9 agreement on file.
        unchosenGiftCollection(name),
  };
}

export const giftCollectionProvider: Provider<GiftCollections> = {
  provide: GIFT_COLLECTIONS,
  inject: [
    API_CONFIG,
    PAYMENT_PROVIDER_TOKEN,
    BACHS_PROVIDER_TOKEN,
    DatabaseProvider,
  ],
  useFactory: (
    config: ApiConfig,
    mock: MockProvider,
    bachs: BachsProvider | null,
    database: DatabaseProvider,
  ): GiftCollections =>
    giftCollectionsFor(config.PAYMENT_PROVIDER, {
      mock,
      bachs,
      db: database.db,
    }),
};
