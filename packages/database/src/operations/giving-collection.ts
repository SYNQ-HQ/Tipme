import type { GivingRoute } from '@tipme/domain';
import type { Tx } from '../client.js';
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
  method?: 'NGN_CARD' | 'NGN_BANK_TRANSFER';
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

/**
 * TODO(O1): no-op until the money flow is chosen; then A or B books the gift here, and with it the
 * fee TipMe pays on a waived gift (`giving_gifts.fee_waiver_id`), at the cost O2 decides (TODO(O2)).
 */
export async function bookGift(tx: Tx, giftId: string): Promise<void> {
  // Nothing to book yet: no ledger posting until the money flow (and who holds the money) is chosen.
  void tx;
  void giftId;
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
        ...(read.method ? { method: read.method } : {}),
      };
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
