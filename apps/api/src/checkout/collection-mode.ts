import { bachsEnvironment, recordedProviderName } from '@tipme/contracts';
import {
  decideCollectionMode,
  featureOn,
  previewCollectionMode,
  screenCollectionMode,
  type CollectionMode,
  type Database,
  type TipReadiness,
} from '@tipme/database';
import type { PaymentProviderName } from '@tipme/payments';

/**
 * The provider and environment a recipient's mode is decided with: the checkout provider as payment
 * rows record it, and its Bachs environment (sandbox when there is none). Checkout passes its own
 * provider (checkout.service.ts); a screen's preview passes the configured one, the same provider
 * in a running copy. One function, so the two ask the same way.
 */
export function quoteRouting(
  providerName: string,
  environment: 'sandbox' | 'live' | null | undefined,
): { provider: string; environment: 'sandbox' | 'live' } {
  return {
    provider: recordedProviderName(providerName),
    environment: environment ?? 'sandbox',
  };
}

/** The configured copy's routing, for a screen: as checkout's for the same PAYMENT_PROVIDER. */
export const configuredRouting = (paymentProvider: PaymentProviderName) =>
  quoteRouting(paymentProvider, bachsEnvironment(paymentProvider));

/**
 * You collect (Task 14, re-review 2 R2-I1): the mode a recipient is on, or, undecided, the one their
 * next quote would fix now (the switch and the same inputs), without writing. What the screens use,
 * so they say what a supporter's tip would do.
 */
export async function effectiveCollectionMode(
  db: Database,
  profileId: string,
  paymentProvider: PaymentProviderName,
): Promise<CollectionMode> {
  return previewCollectionMode(db, {
    profileId,
    switchOn: await featureOn(db, 'you_collect'),
    ...configuredRouting(paymentProvider),
  });
}

/**
 * What the recipient's own screens show (owner, 18 Dec 2026): their mode, or undecided, the one
 * their next quote would fix, and You collect during the sign-ups pause too (`startsSoon`: tips
 * start once it lifts). Never writes. Checkout and public pages use effectiveCollectionMode.
 */
export async function ownCollectionMode(
  db: Database,
  profileId: string,
  paymentProvider: PaymentProviderName,
): Promise<{ mode: CollectionMode; startsSoon: boolean }> {
  return screenCollectionMode(db, {
    profileId,
    switchOn: await featureOn(db, 'you_collect'),
    ...configuredRouting(paymentProvider),
  });
}

/**
 * Fixes an undecided recipient's mode through the quote's own decision (decideCollectionMode, in
 * its own transaction), for a step that needs it settled: adding bank details. Only when their
 * screens say collect: a recipient they keep direct is left exactly as they are (nothing is
 * written), and a decided recipient keeps theirs. During the sign-ups pause nothing is written
 * either (owner, 18 Dec 2026): the bank is added on You collect's path, and their next quote after
 * the pause lifts decides collect.
 */
export async function fixCollectionMode(
  db: Database,
  profileId: string,
  paymentProvider: PaymentProviderName,
): Promise<CollectionMode> {
  const inputs = {
    profileId,
    switchOn: await featureOn(db, 'you_collect'),
    ...configuredRouting(paymentProvider),
  };
  const screen = await screenCollectionMode(db, inputs);
  if (screen.mode !== 'collect') return 'direct';
  if (screen.startsSoon) return 'collect';
  return db.transaction((tx) => decideCollectionMode(tx, inputs));
}

/**
 * What a public page passes to tell whether checkout can take a new tip (re-review 3 R3-C1): on
 * Bachs, a direct tip needs the recipient's own ready account in this copy's environment, and a
 * recipient effectiveCollectionMode puts on collect needs none, as checkout itself. The pretend
 * provider needs neither, as before. A page told "tips start soon" is never ready (fix round 2).
 */
export function tipReadiness(
  db: Database,
  paymentProvider: PaymentProviderName,
): TipReadiness {
  // Fix round 2 (I-A): a page its screens tell "tips start soon" is not ready, on every provider.
  const startsSoon = async (profileId: string) =>
    (await ownCollectionMode(db, profileId, paymentProvider)).startsSoon;
  const environment = bachsEnvironment(paymentProvider);
  if (!environment) return { startsSoon };
  return {
    requiredAccount: { provider: 'bachs', environment },
    modeOf: (profileId) =>
      effectiveCollectionMode(db, profileId, paymentProvider),
    startsSoon,
  };
}
