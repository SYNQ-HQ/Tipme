import { and, asc, eq, inArray } from 'drizzle-orm';
import type { Database } from '../client.js';
import { givingOrganisations, proPeriods, proPurchases } from '../schema.js';
import { givingAdminOf } from './giving-access.js';
import { guarded, OperationError } from './errors.js';
import { currentProPrice } from './pro-price.js';
import {
  openProCheckout,
  type ProCheckoutProvider,
  type ProPurchaseView,
  requestProPurchase,
  view,
} from './pro-purchases.js';

// TipMe Giving, Task 13 (spec §7): Giving Pro for an organisation, reusing personal Pro's prices,
// purchases and months with the organisation as their subject (as Business Pro does). Only the
// owner reads or buys it (`manage_verification_plan`); anyone else reads as an unknown organisation.
// Paid by card or bank transfer on our payment partner's checkout only, never from gifts or a
// TipMe balance (§9a). TODO(giving-auto-renew): no auto-renew yet (ruling G-R23).

const NEED = { action: 'manage_verification_plan' } as const;

export interface GivingProState {
  plan: 'free' | 'pro';
  /** Kobo, an integer string; null while staff haven't set a price, so it isn't for sale (O3). */
  priceMinor: string | null;
  /** The month covering now, its grace included; GRACE once its end has passed. */
  period: {
    startsAt: Date;
    endsAt: Date;
    graceEndsAt: Date;
    status: 'ACTIVE' | 'GRACE';
  } | null;
  /** A month already paid for after this one. */
  next: { startsAt: Date; endsAt: Date } | null;
  /** A purchase still open (to continue at the checkout, or waiting for the partner). */
  openPurchase: ProPurchaseView | null;
  /** When Giving Pro last ended; null while on Pro or never on it. */
  lapsedAt: Date | null;
}

/** Everything the dashboard's Plan section shows, read at `now`, for the owner only. */
export function givingProState(
  db: Database,
  userId: string,
  organisationId: string,
  now: Date = new Date(),
): Promise<GivingProState> {
  return guarded(async () => {
    await givingAdminOf(db, userId, organisationId, NEED);
    const [organisation] = await db
      .select({
        plan: givingOrganisations.plan,
        proLapsedAt: givingOrganisations.proLapsedAt,
      })
      .from(givingOrganisations)
      .where(eq(givingOrganisations.id, organisationId));
    if (!organisation) throw new OperationError('NOT_A_GIVING_ADMIN');
    const periods = await db
      .select()
      .from(proPeriods)
      .where(eq(proPeriods.organisationId, organisationId))
      .orderBy(asc(proPeriods.startsAt));
    const current =
      periods.find((row) => row.startsAt <= now && now < row.graceEndsAt) ??
      null;
    const next = periods.find((row) => row.status === 'SCHEDULED') ?? null;
    const [open] = await db
      .select()
      .from(proPurchases)
      .where(
        and(
          eq(proPurchases.organisationId, organisationId),
          inArray(proPurchases.status, ['PENDING', 'COLLECTING', 'UNKNOWN']),
        ),
      );
    const price = await currentProPrice(db, now, 'giving');
    const plan = organisation.plan === 'pro' ? 'pro' : 'free';
    return {
      plan,
      priceMinor: price ? String(price.amountMinor) : null,
      period: current
        ? {
            startsAt: current.startsAt,
            endsAt: current.endsAt,
            graceEndsAt: current.graceEndsAt,
            status: now < current.endsAt ? 'ACTIVE' : 'GRACE',
          }
        : null,
      next:
        next && next !== current
          ? { startsAt: next.startsAt, endsAt: next.endsAt }
          : null,
      openPurchase: open ? view(open) : null,
      lapsedAt: plan === 'pro' ? null : organisation.proLapsedAt,
    };
  });
}

/**
 * Whether this copy sells Giving Pro: only through the pretend provider (ruling G-R40, Global
 * Constraints "pretend money only"), as gifts are. Not bachs-sandbox, not bachs-live.
 * TODO(giving-live): lifts when the owner opens Giving to real money (live activation, Task 20 or
 * later); a live allowlist then needs its own answer, since `liveCheckoutOpenFor` keys on a page.
 */
export const givingProSoldThrough = (providerName: string): boolean =>
  providerName === 'mock';

/**
 * The owner buys a month of Giving Pro by card (the partner's checkout also takes bank transfer):
 * opened at the server's giving price, then one checkout on TipMe's own partner account. With no
 * price it is GIVING_PRO_NOT_FOR_SALE and the partner is never asked. The owner check runs again
 * under the organisation's lock. The month starts only from the partner's confirmed payment, read
 * back (confirmProCheckout); a return from the checkout proves nothing.
 */
export async function buyGivingPro(
  db: Database,
  userId: string,
  organisationId: string,
  input: {
    method: 'card';
    expectedAmountMinor: bigint;
    idempotencyKey: string;
  },
  checkout: { provider: ProCheckoutProvider; name: string },
  urls: { successUrl: string; cancelUrl: string },
  now: Date = new Date(),
): Promise<ProPurchaseView> {
  await guarded(() => givingAdminOf(db, userId, organisationId, NEED));
  if (input.method !== 'card') throw new OperationError('INVALID_INPUT');
  // Pretend money only (G-R40): any real partner, its sandbox included, is never asked.
  if (!givingProSoldThrough(checkout.name))
    throw new OperationError('GIVING_PRO_NOT_FOR_SALE');
  const { purchase, replayed } = await requestProPurchase(db, {
    subject: { organisationId },
    boughtBy: userId,
    method: 'card',
    expectedAmountMinor: input.expectedAmountMinor,
    idempotencyKey: input.idempotencyKey,
    now,
    guard: async (tx) => {
      await givingAdminOf(tx, userId, organisationId, NEED);
    },
  });
  if (replayed) return view(purchase);
  return openProCheckout(db, purchase, {
    provider: checkout.provider,
    providerName: checkout.name,
    successUrl: urls.successUrl,
    cancelUrl: urls.cancelUrl,
    now,
  });
}

/** Where the pretend checkout returns after paying: the organisation's plan, or null for others. */
export async function givingProReturnPath(
  db: Database,
  purchaseId: string,
): Promise<string | null> {
  const [row] = await db
    .select({ organisationId: proPurchases.organisationId })
    .from(proPurchases)
    .where(eq(proPurchases.id, purchaseId));
  return row?.organisationId
    ? `/dashboard/giving?org=${row.organisationId}#plan`
    : null;
}
