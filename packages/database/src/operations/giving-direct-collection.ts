import { and, eq, or } from 'drizzle-orm';
import type { Database } from '../client.js';
import { givingGifts } from '../schema.js';
import { guarded, OperationError } from './errors.js';
import {
  giftVerifiedOf,
  type CollectGiftProvider,
  type GiftCheckoutMethod,
  type GiftCollection,
  type GiftVerified,
} from './giving-collection.js';
import { directAccountReady } from './giving-direct-account.js';
import { organisationPaymentAccounts } from './giving-accounts.js';

// Giving phase 2, slice 2 (§5.1): the direct route's collection. A gift is charged on the
// organisation's own merchant account at the partner, with TipMe's fee taken from it. Everything
// here reads the organisation's account from our own table; the partner is only ever asked through
// the provider handed in.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The calls a direct gift needs of a provider. `name` is the recorded name (`mock` or `bachs`). */
export interface DirectGiftProvider {
  name: string;
  startAccountCheckout(input: {
    accountReference: string;
    giftId: string;
    amountMinor: bigint;
    feeMinor: bigint;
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
  verifyTransaction: (
    ref: string,
    expectation?: { platformFeeMinor: bigint },
  ) => ReturnType<CollectGiftProvider['verifyTransaction']>;
}

/**
 * Direct (§5.1): start reads the organisation's merchant row on `provider.name`; an account that is
 * not ready answers GIVING_NOT_TAKING_GIFTS (the gift stays pending with no reference, as a lost
 * answer does).
 */
export function directGiftCollection(
  db: Database,
  provider: DirectGiftProvider,
): GiftCollection {
  return {
    name: provider.name,
    async start(input) {
      const ready = await directAccountReady(db, {
        organisationId: input.organisationId,
        provider: provider.name,
      });
      const { merchant } = await organisationPaymentAccounts(db, {
        organisationId: input.organisationId,
        provider: provider.name,
      });
      const accountReference = merchant?.providerAccountReference;
      if (!ready || !accountReference)
        throw new OperationError('GIVING_NOT_TAKING_GIFTS');
      return provider.startAccountCheckout({
        accountReference,
        giftId: input.giftId,
        amountMinor: input.amountMinor,
        feeMinor: input.feeMinor,
        currency: input.currency,
        paymentMethods: input.paymentMethods,
        successUrl: input.successUrl,
        cancelUrl: input.cancelUrl,
        idempotencyKey: input.idempotencyKey,
      });
    },
    verify: giftReadBack(db, provider),
  };
}

/**
 * S8: reads a gift back with the gift's own fee snapshot as the platform-fee expectation, found by
 * its reference (0 when no gift holds it). Used for both routes: a `platform:` read-back ignores it.
 *
 * A real direct gift's payment method is left out. Real direct gifts have never stored one; the
 * partner's direct read now names it for tips (plan 2026-12-22), and organisations and their reports
 * would show it, which was approved for tips only. Pretend direct gifts (`mock`) and You collect
 * gifts have always stored theirs, and keep it.
 */
export function giftReadBack(
  db: Database,
  provider: Pick<DirectGiftProvider, 'verifyTransaction'>,
): (providerReference: string) => Promise<GiftVerified> {
  return async (providerReference) => {
    const [row] = await guarded(() =>
      db
        .select({
          feeMinor: givingGifts.feeMinor,
          route: givingGifts.route,
          provider: givingGifts.provider,
        })
        .from(givingGifts)
        .where(eq(givingGifts.providerReference, providerReference))
        .limit(1),
    );
    const verified = giftVerifiedOf(
      await provider.verifyTransaction(providerReference, {
        platformFeeMinor: row?.feeMinor ?? 0n,
      }),
    );
    if (row?.route === 'direct' && row.provider !== 'mock')
      delete verified.method;
    return verified;
  };
}

/**
 * The direct gift an event on an organisation's account is about: route `direct`, that
 * organisation, by stored reference or by TipMe's reference (the gift id).
 */
export async function matchDirectGift(
  db: Database,
  input: {
    organisationId: string;
    providerReference: string | null;
    operationReference: string | null;
  },
): Promise<{ giftId: string; providerReference: string | null } | null> {
  if (!UUID.test(input.organisationId)) return null;
  const operation =
    input.operationReference && UUID.test(input.operationReference)
      ? input.operationReference
      : null;
  const matches = [
    input.providerReference
      ? eq(givingGifts.providerReference, input.providerReference)
      : undefined,
    operation ? eq(givingGifts.id, operation) : undefined,
  ].filter((match) => match !== undefined);
  if (matches.length === 0) return null;
  const [row] = await guarded(() =>
    db
      .select({
        id: givingGifts.id,
        providerReference: givingGifts.providerReference,
      })
      .from(givingGifts)
      .where(
        and(
          eq(givingGifts.route, 'direct'),
          eq(givingGifts.organisationId, input.organisationId),
          or(...matches),
        ),
      )
      .limit(1),
  );
  return row
    ? { giftId: row.id, providerReference: row.providerReference }
    : null;
}
