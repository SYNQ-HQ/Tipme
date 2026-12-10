import type { GivingRoute } from '@tipme/domain';
import { recordedProviderName } from '@tipme/contracts';
import { OperationError } from './errors.js';

// TipMe Giving, Task 18 (spec §4.2): the collection boundary. How a gift's money is taken is open
// (O1: option A, the organisation's own partner account; option B, TipMe's), so everything Giving
// knows about a payment provider is this interface. Until the owner opens Giving to real money
// (ruling G-R40) the only collection is the pretend provider's; a copy wired to the real partner gets
// the "unchosen" one, which refuses every call with GIVING_COLLECTION_NOT_CHOSEN (ruling G-R20).

/** The payment methods a checkout may offer (profit guards' `CheckoutMethod`). */
export type GiftCheckoutMethod = 'card' | 'bank_transfer';

/** What reading a gift's payment back said. The authority: never a webhook body or a return URL. */
export interface GiftVerified {
  status: 'succeeded' | 'failed' | 'pending' | 'not_found';
  amountMinor: bigint;
  currency: string;
  /** What the partner took for the payment (zero until it says). */
  feeMinor: bigint;
  method?: 'NGN_CARD' | 'NGN_BANK_TRANSFER';
  /** Pending, but the money is taken: the settlement evidence is not final yet. */
  collected?: true;
  /** TipMe's own account: the partner's charge, which a refund names. */
  chargeReference?: string;
}

export interface GiftCollection {
  /** Recorded on the gift as `provider`; reconciliation reads back only its own gifts. */
  readonly name: string;
  start(input: {
    giftId: string;
    amountMinor: bigint;
    currency: 'NGN';
    paymentMethods: readonly GiftCheckoutMethod[];
    successUrl: string;
    cancelUrl: string;
    idempotencyKey: string;
  }): Promise<{
    providerReference: string;
    checkoutUrl: string;
    expiresAt: Date;
  }>;
  verify(providerReference: string): Promise<GiftVerified>;
}

/** The pretend provider's calls a gift needs (packages/payments `MockProvider`, by shape). */
export interface PretendGiftProvider {
  initializeGiftCheckout(input: {
    giftId: string;
    amountMinor: bigint;
    currency: 'NGN';
    paymentMethods: readonly GiftCheckoutMethod[];
    successUrl: string;
    cancelUrl: string;
    idempotencyKey: string;
  }): Promise<{
    providerReference: string;
    checkoutUrl: string;
    expiresAt: Date;
  }>;
  verifyTransaction(providerReference: string): Promise<{
    status: 'succeeded' | 'failed' | 'pending' | 'not_found';
    amountMinor: bigint;
    currency: string;
    feeMinor: bigint;
    method?: 'NGN_CARD' | 'NGN_BANK_TRANSFER';
  }>;
}

/** Pretend money (G-R40): gifts on the pretend provider, recorded as `mock`. */
export function pretendGiftCollection(
  provider: PretendGiftProvider,
): GiftCollection {
  return {
    name: 'mock',
    start: (input) => provider.initializeGiftCheckout(input),
    async verify(providerReference) {
      const read = await provider.verifyTransaction(providerReference);
      return {
        status: read.status,
        amountMinor: read.amountMinor,
        currency: read.currency,
        feeMinor: read.feeMinor,
        ...(read.method ? { method: read.method } : {}),
      };
    },
  };
}

/** The calls a You collect gift needs of a provider (`initializeCollectCheckout` and read-back). */
export interface CollectGiftProvider {
  name: string;
  initializeCollectCheckout(input: {
    attemptId: string;
    amountMinor: bigint;
    currency: 'NGN';
    successUrl: string;
    cancelUrl: string;
    idempotencyKey: string;
    paymentMethods?: readonly GiftCheckoutMethod[];
  }): Promise<{
    providerReference: `platform:${string}`;
    checkoutUrl: string;
    expiresAt: Date;
  }>;
  verifyTransaction(providerReference: string): Promise<{
    status: string;
    amountMinor: bigint;
    currency: string;
    feeMinor: bigint;
    method?: 'NGN_CARD' | 'NGN_BANK_TRANSFER';
    collected?: true;
    chargeReference?: string;
  }>;
}

const GIFT_STATUSES: ReadonlySet<string> = new Set([
  'succeeded',
  'failed',
  'pending',
  'not_found',
]);

/** A provider's read-back as a gift's: a status a gift doesn't know (`review`, ...) is still pending. */
export function giftVerifiedOf(
  read: Awaited<ReturnType<CollectGiftProvider['verifyTransaction']>>,
): GiftVerified {
  return {
    status: GIFT_STATUSES.has(read.status)
      ? (read.status as GiftVerified['status'])
      : 'pending',
    amountMinor: read.amountMinor,
    currency: read.currency,
    feeMinor: read.feeMinor,
    ...(read.method ? { method: read.method } : {}),
    ...(read.collected ? { collected: true as const } : {}),
    ...(read.chargeReference ? { chargeReference: read.chargeReference } : {}),
  };
}

/**
 * You collect (spec §5.3): the gift is charged on TipMe's own account, the gift's id as the
 * partner's reference. The collection's name is the one recorded on the gift (`bachs` for either
 * partner environment, `mock` for the pretend one).
 */
export function collectGiftCollection(
  provider: CollectGiftProvider,
): GiftCollection {
  return {
    name: recordedProviderName(provider.name),
    start: ({ giftId, ...rest }) =>
      provider.initializeCollectCheckout({ attemptId: giftId, ...rest }),
    async verify(providerReference) {
      return giftVerifiedOf(
        await provider.verifyTransaction(providerReference),
      );
    },
  };
}

const UNCHOSEN = Symbol('giving.unchosen-collection');

/**
 * A copy wired to the real partner (`bachs-sandbox`, `bachs-live`): no money flow is chosen (O1), so
 * every call is refused, 503 GIVING_COLLECTION_NOT_CHOSEN. Built without throwing, so the API still
 * starts (G-R20). TODO(O1): the chosen option's collection replaces this.
 */
export function unchosenGiftCollection(name: string): GiftCollection {
  const refuse = () =>
    Promise.reject(new OperationError('GIVING_COLLECTION_NOT_CHOSEN'));
  return Object.assign(
    { name, start: refuse, verify: refuse },
    { [UNCHOSEN]: true },
  );
}

/** True for the unchosen collection: a gift start refuses it before storing anything. */
export const collectionChosen = (collection: GiftCollection): boolean =>
  !(UNCHOSEN in collection);

/** One collection per route (§5.3): a gift is taken, and read back, by the collection of its own route. */
export type GiftCollections = Readonly<Record<GivingRoute, GiftCollection>>;

/** Which routes this copy can take a gift on: the ones whose collection is chosen. */
export function wiredRoutes(
  collections: GiftCollections,
): Record<GivingRoute, boolean> {
  return {
    direct: collectionChosen(collections.direct),
    collect: collectionChosen(collections.collect),
  };
}
