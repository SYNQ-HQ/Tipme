import type { BusinessPlan } from '@tipme/domain';
import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import {
  businesses,
  businessManagers,
  proPeriods,
  profiles,
  proPurchases,
} from '../schema.js';
import { guarded, OperationError } from './errors.js';
import { managerOf } from './business-access.js';
import {
  prepareBusinessCustomer,
  assertCardIsTheirs,
  rememberBusinessCustomer,
} from './business-pro-renew.js';
import { type ProAutoRenewProvider, renewalRefused } from './pro-auto-renew.js';
import { paidMonthsAt } from './paid-months.js';
import { currentProPrice, type ProPriceRow } from './pro-price.js';
import {
  proPaymentUnderReview,
  openProCheckout,
  type ProCheckoutProvider,
  type ProPurchaseView,
  requestProPurchase,
  view,
} from './pro-purchases.js';

/*
 * Business Pro (owner, 14 Nov 2026; plan Task A3): a business's own plan, reusing personal Pro's
 * months, purchases and prices with the business as their subject. `businesses.plan` is a cache of
 * the paid months (recomputeBusinessPlan); a business's Pro never makes its owners' pages Pro.
 */

export interface BusinessPeriodView {
  startsAt: Date;
  endsAt: Date;
  graceEndsAt: Date;
  paidBy: string;
}

/** Everything the business's Plan section reads, at `now`. */
export async function businessProState(
  db: Database | Tx,
  businessId: string,
  now: Date = new Date(),
): Promise<{
  plan: BusinessPlan;
  current: BusinessPeriodView | null;
  next: BusinessPeriodView | null;
  /** `startsAutoRenew`: its checkout saves the card and turns auto-renew on, whoever pays it. */
  openPurchase: (ProPurchaseView & { startsAutoRenew: boolean }) | null;
  /** A payment was taken and staff haven't settled it (proPaymentUnderReview). */
  paymentUnderReview: boolean;
  price: ProPriceRow | null;
  lapsedAt: Date | null;
  /** The saved card was refused for this month (renewalRefused). */
  renewalRefused: boolean;
}> {
  const [business] = await db
    .select({ plan: businesses.plan, proLapsedAt: businesses.proLapsedAt })
    .from(businesses)
    .where(eq(businesses.id, businessId));
  if (!business) throw new OperationError('BUSINESS_NOT_FOUND');
  const periods = await db
    .select()
    .from(proPeriods)
    .where(eq(proPeriods.businessId, businessId))
    .orderBy(asc(proPeriods.startsAt));
  const asView = (row: (typeof periods)[number]): BusinessPeriodView => ({
    startsAt: row.startsAt,
    endsAt: row.endsAt,
    graceEndsAt: row.graceEndsAt,
    paidBy: row.paidBy,
  });
  const { current, next } = paidMonthsAt(periods, now);
  const [open] = await db
    .select()
    .from(proPurchases)
    .where(
      and(
        eq(proPurchases.businessId, businessId),
        inArray(proPurchases.status, ['PENDING', 'COLLECTING', 'UNKNOWN']),
      ),
    );
  return {
    plan: business.plan === 'pro' ? 'pro' : 'free',
    current: current ? asView(current) : null,
    next: next ? asView(next) : null,
    openPurchase: open
      ? { ...view(open), startsAutoRenew: open.saveCard }
      : null,
    paymentUnderReview: await proPaymentUnderReview(db, { businessId }),
    price: await currentProPrice(db, now, 'business'),
    lapsedAt: business.proLapsedAt,
    renewalRefused: await renewalRefused(db, { businessId }, now),
  };
}

/** What the plan page needs to know of the business besides its Pro. */
export async function businessForPro(
  db: Database,
  businessId: string,
): Promise<{ slug: string; verified: boolean; ownerName: string | null }> {
  const [business] = await db
    .select({ slug: businesses.slug, status: businesses.status })
    .from(businesses)
    .where(eq(businesses.id, businessId));
  if (!business) throw new OperationError('BUSINESS_NOT_FOUND');
  // The first of its owners, named as the managers list names them: never a phone or an email.
  const [owner] = await db
    .select({
      displayName: profiles.displayName,
      handle: profiles.handle,
      shownName: businessManagers.shownName,
    })
    .from(businessManagers)
    .leftJoin(profiles, eq(profiles.userId, businessManagers.userId))
    .where(
      and(
        eq(businessManagers.businessId, businessId),
        eq(businessManagers.role, 'owner'),
        isNull(businessManagers.removedAt),
      ),
    )
    .orderBy(asc(businessManagers.createdAt), asc(businessManagers.id))
    .limit(1);
  return {
    slug: business.slug,
    verified: business.status === 'verified',
    ownerName: owner
      ? owner.displayName ||
        (owner.handle ? `@${owner.handle}` : owner.shownName || 'A TipMe user')
      : null,
  };
}

/** Where a business's checkout returns: its own plan section. */
export const businessPlanPath = (businessId: string) =>
  `/dashboard/business?business=${businessId}#plan`;

/**
 * An owner buys a month of Business Pro by card (the partner's checkout also takes bank transfer):
 * opened at the server's business price under the business's lock, where ownership is checked again,
 * then one checkout on TipMe's own partner account. The month starts only from the partner's
 * confirmed payment, read back (confirmProCheckout), and that never reads a switch: money taken
 * counts. Paying from the business's balance isn't built (R9 waits on the partner's answer).
 */
export async function buyBusinessPro(
  db: Database,
  input: {
    businessId: string;
    userId: string;
    expectedAmountMinor: bigint;
    idempotencyKey: string;
    provider: ProCheckoutProvider;
    providerName: string;
    successUrl: string;
    cancelUrl: string;
    /** Auto-renew ticked: save the paying owner's card for this business. */
    autoRenew?: ProAutoRenewProvider;
    /** The live payments hold (spec 2026-12-14): only a replay by this key answers. */
    held?: boolean;
    now: Date;
  },
): Promise<ProPurchaseView> {
  const { businessId, userId, now, providerName } = input;
  await guarded(() => managerOf(db, userId, businessId, { owner: true }));
  let customerReference: string | null = null;
  // Held, no partner customer is made: only a replay can answer, and it needs none.
  if (input.autoRenew && !input.held) {
    await guarded(() => assertCardIsTheirs(db, businessId, userId));
    customerReference = await prepareBusinessCustomer(db, {
      businessId,
      userId,
      provider: input.autoRenew,
      providerName,
    });
  }
  const { purchase, replayed } = await requestProPurchase(db, {
    subject: { businessId },
    boughtBy: userId,
    method: 'card',
    expectedAmountMinor: input.expectedAmountMinor,
    idempotencyKey: input.idempotencyKey,
    now,
    ...(input.held ? { held: true } : {}),
    extra: {
      provider: providerName,
      ...(customerReference ? { saveCard: true } : {}),
    },
    guard: async (tx) => {
      await managerOf(tx, userId, businessId, { owner: true });
      if (customerReference)
        await rememberBusinessCustomer(tx, {
          businessId,
          userId,
          providerName,
          customerReference,
          now,
        });
    },
  });
  if (replayed) return view(purchase);
  return openProCheckout(db, purchase, {
    provider: input.provider,
    providerName,
    successUrl: input.successUrl,
    cancelUrl: input.cancelUrl,
    ...(customerReference ? { saveCard: { customerReference } } : {}),
    now,
  });
}

/** One of the business's purchases, or null. The caller has checked who is asking. */
export async function businessProPurchase(
  db: Database,
  input: { businessId: string; purchaseId: string },
): Promise<ProPurchaseView | null> {
  const [row] = await db
    .select()
    .from(proPurchases)
    .where(
      and(
        eq(proPurchases.id, input.purchaseId),
        eq(proPurchases.businessId, input.businessId),
      ),
    );
  return row ? view(row) : null;
}

/** Where the pretend checkout returns after paying: the business's plan, or null for others. */
export async function businessProReturnPath(
  db: Database,
  purchaseId: string,
): Promise<string | null> {
  const [row] = await db
    .select({ businessId: proPurchases.businessId })
    .from(proPurchases)
    .where(eq(proPurchases.id, purchaseId));
  return row?.businessId ? businessPlanPath(row.businessId) : null;
}
