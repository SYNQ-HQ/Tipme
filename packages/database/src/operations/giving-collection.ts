import type { GivingRoute } from '@tipme/domain';
import { bachsEnvironment, recordedProviderName } from '@tipme/contracts';
import { OperationError } from './errors.js';
import type { PaidMethodName } from './paid-method.js';

// TipMe Giving, Task 18 (spec §4.2, §5.3): the collection boundary, one per route. Everything Giving
// knows about a payment provider is this interface. The pretend provider takes gifts on both routes;
// a sandbox copy takes You collect gifts on TipMe's own partner account (phase 2 slice 1). A route a
// copy doesn't take gifts on gets the "unchosen" collection, which refuses every call with
// GIVING_COLLECTION_NOT_CHOSEN (ruling G-R20).

/** The payment methods a checkout may offer (profit guards' `CheckoutMethod`). */
export type GiftCheckoutMethod = 'card' | 'bank_transfer';

/** What reading a gift's payment back said. The authority: never a webhook body or a return URL. */
export interface GiftVerified {
  status: 'succeeded' | 'failed' | 'pending' | 'not_found';
  amountMinor: bigint;
  currency: string;
  /** What the partner took for the payment (zero until it says). */
  feeMinor: bigint;
  method?: PaidMethodName;
  /** Pending, but the money is taken: the settlement evidence is not final yet. */
  collected?: true;
  /** TipMe's own account: the partner's charge, which a refund names. */
  chargeReference?: string;
}

/** What a gift's checkout is asked for, on either page. */
export type GiftCheckoutInput = Parameters<GiftCollection['start']>[0];

/** A gift's payment as a page needs it. The secret lets a browser pay it: never stored or logged. */
export type GiftPaymentSession = { expiresAt: Date | null } & (
  | { ui: 'hosted'; checkoutUrl: string; open: boolean }
  | { ui: 'embedded'; clientSecret: string; open: true }
  | { ui: 'embedded'; clientSecret: null; open: false }
);

/** Opening a gift's payment for TipMe's own page (own_checkout_gifts): only You collect gifts have it. */
export interface GiftOwnPage {
  /** The partner's browser script; null when it has none. */
  readonly scriptUrl: string | null;
  open(
    input: GiftCheckoutInput & { ui: 'embedded' | 'hosted' },
  ): Promise<{ providerReference: string; session: GiftPaymentSession }>;
  /** The payment as the partner has it now. */
  read(providerReference: string): Promise<GiftPaymentSession>;
}

export interface GiftCollection {
  /** Absent where a gift can only be paid on the partner's page. */
  readonly ownPage?: GiftOwnPage;
  /** Recorded on the gift as `provider`; reconciliation reads back only its own gifts. */
  readonly name: string;
  /**
   * The partner environment its payments are in, when its name is recorded without one ('bachs'):
   * a You collect gift it confirms sends its transfer there. None for the pretend provider.
   */
  readonly environment?: 'sandbox' | 'live' | undefined;
  start(input: {
    giftId: string;
    amountMinor: bigint;
    currency: 'NGN';
    paymentMethods: readonly GiftCheckoutMethod[];
    successUrl: string;
    cancelUrl: string;
    idempotencyKey: string;
    /** Whose gift it is (a direct charge is made on that organisation's own account). */
    organisationId: string;
    /** TipMe's platform fee for a direct charge (§5.1). */
    feeMinor: bigint;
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
    method?: PaidMethodName;
  }>;
}

/** Pretend money (G-R40): gifts on the pretend provider, recorded as `mock`. */
export function pretendGiftCollection(
  provider: PretendGiftProvider,
): GiftCollection {
  return {
    name: 'mock',
    start: (input) =>
      provider.initializeGiftCheckout({
        giftId: input.giftId,
        amountMinor: input.amountMinor,
        currency: input.currency,
        paymentMethods: input.paymentMethods,
        successUrl: input.successUrl,
        cancelUrl: input.cancelUrl,
        idempotencyKey: input.idempotencyKey,
      }),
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
  /** Own checkout: the payment opened for TipMe's page, read back, and the script that page runs. */
  readCheckoutSession?(providerReference: string): Promise<GiftPaymentSession>;
  checkoutScriptUrl?: string | null;
  verifyTransaction(providerReference: string): Promise<{
    status: string;
    amountMinor: bigint;
    currency: string;
    feeMinor: bigint;
    method?: PaidMethodName;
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

/** The same partner call as `start`, for the page named; `ui` is only sent for TipMe's own. */
function giftOwnPage(provider: CollectGiftProvider): GiftOwnPage | undefined {
  if (!provider.readCheckoutSession) return undefined;
  const read = (reference: string) => provider.readCheckoutSession!(reference);
  // Typed by what a provider answers for each page (packages/payments OpenCollectCheckout, by shape).
  const begin = provider.initializeCollectCheckout.bind(provider) as (
    input: Parameters<CollectGiftProvider['initializeCollectCheckout']>[0] & {
      ui?: 'embedded';
    },
  ) => Promise<{
    providerReference: string;
    checkoutUrl: string | null;
    clientSecret?: string;
    expiresAt: Date | null;
  }>;
  return {
    scriptUrl: provider.checkoutScriptUrl ?? null,
    read,
    async open(input) {
      const { providerReference, checkoutUrl, clientSecret, expiresAt } =
        await begin({
          attemptId: input.giftId,
          amountMinor: input.amountMinor,
          currency: input.currency,
          successUrl: input.successUrl,
          cancelUrl: input.cancelUrl,
          idempotencyKey: input.idempotencyKey,
          paymentMethods: input.paymentMethods,
          ...(input.ui === 'embedded' ? { ui: input.ui } : {}),
        });
      const session: GiftPaymentSession = clientSecret
        ? { ui: 'embedded', clientSecret, open: true, expiresAt }
        : checkoutUrl
          ? { ui: 'hosted', checkoutUrl, open: true, expiresAt }
          : await read(providerReference);
      return { providerReference, session };
    },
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
  const ownPage = giftOwnPage(provider);
  return {
    ...(ownPage ? { ownPage } : {}),
    name: recordedProviderName(provider.name),
    environment: bachsEnvironment(provider.name) ?? undefined,
    start: (input) =>
      provider.initializeCollectCheckout({
        attemptId: input.giftId,
        amountMinor: input.amountMinor,
        currency: input.currency,
        successUrl: input.successUrl,
        cancelUrl: input.cancelUrl,
        idempotencyKey: input.idempotencyKey,
        paymentMethods: input.paymentMethods,
      }),
    async verify(providerReference) {
      return giftVerifiedOf(
        await provider.verifyTransaction(providerReference),
      );
    },
  };
}

const UNCHOSEN = Symbol('giving.unchosen-collection');

/**
 * A route a copy doesn't take gifts on (the direct route on the partner until slice 2, and both on a
 * live copy until slice 3): every call is refused, 503 GIVING_COLLECTION_NOT_CHOSEN. Built without
 * throwing, so the API still starts (G-R20).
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

/** The provider each route's collection is on. */
export function providersOf(
  collections: GiftCollections,
): Record<GivingRoute, string> {
  return {
    direct: collections.direct.name,
    collect: collections.collect.name,
  };
}

/** Which routes this copy can take a gift on: the ones whose collection is chosen. */
export function wiredRoutes(
  collections: GiftCollections,
): Record<GivingRoute, boolean> {
  return {
    direct: collectionChosen(collections.direct),
    collect: collectionChosen(collections.collect),
  };
}
