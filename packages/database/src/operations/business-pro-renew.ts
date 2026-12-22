import { and, eq, isNotNull, isNull, sql } from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import {
  businesses,
  businessManagers,
  businessProAutoRenew,
  users,
} from '../schema.js';
import { guarded, OperationError } from './errors.js';
import type { ProAutoRenewProvider } from './pro-auto-renew.js';

/*
 * Business Pro on a saved naira card (plan Task B2), behind `pro_auto_renew` as personal Pro's is,
 * with its own row (`business_pro_auto_renew`): never the owner's personal one. The card belongs to
 * the owner who ticked it at the checkout (`set_by`), and only while they are still an open owner is
 * it charged. TipMe schedules the charges; the partner's subscriptions are never used.
 */

export interface BusinessAutoRenewState {
  on: boolean;
  source: 'saved_card' | null;
  /** Whose card it is, while on. */
  setBy: string | null;
}

export async function businessAutoRenewState(
  db: Database | Tx,
  businessId: string,
): Promise<BusinessAutoRenewState> {
  const [row] = await db
    .select({ setBy: businessProAutoRenew.setBy })
    .from(businessProAutoRenew)
    .innerJoin(
      businessManagers,
      and(
        eq(businessManagers.businessId, businessProAutoRenew.businessId),
        eq(businessManagers.userId, businessProAutoRenew.setBy),
        eq(businessManagers.role, 'owner'),
        isNull(businessManagers.removedAt),
      ),
    )
    .where(
      and(
        eq(businessProAutoRenew.businessId, businessId),
        eq(businessProAutoRenew.source, 'saved_card'),
        eq(businessProAutoRenew.enabled, true),
        isNotNull(businessProAutoRenew.paymentMethodReference),
      ),
    );
  return row
    ? { on: true, source: 'saved_card', setBy: row.setBy }
    : { on: false, source: null, setBy: null };
}

/** Refused while another owner's card renews the business: they turn that off first. */
export async function assertCardIsTheirs(
  db: Database | Tx,
  businessId: string,
  userId: string,
): Promise<void> {
  const { on, setBy } = await businessAutoRenewState(db, businessId);
  if (on && setBy !== userId) throw new OperationError('INVALID_INPUT');
}

/**
 * Before a checkout with auto-renew ticked: the paying owner's customer on TipMe's own partner
 * account, for this business. Its key names both, so asking again makes no second one. Nothing is
 * stored here: rememberBusinessCustomer does that under the business's lock, once the purchase is
 * certain to open, so a checkout already open keeps its own customer.
 */
export async function prepareBusinessCustomer(
  db: Database,
  input: {
    businessId: string;
    userId: string;
    provider: ProAutoRenewProvider;
  },
): Promise<string> {
  if (!input.provider.createPlatformCustomer)
    throw new OperationError('PRO_AUTO_RENEW_OFF');
  const [owner] = await db
    .select({ email: users.email, name: businesses.name })
    .from(businesses)
    .innerJoin(users, eq(users.id, input.userId))
    .where(
      and(
        eq(businesses.id, input.businessId),
        isNotNull(users.emailVerifiedAt),
      ),
    );
  if (!owner?.email) throw new OperationError('PRO_AUTO_RENEW_NEEDS_EMAIL');
  const { customerReference } = await input.provider.createPlatformCustomer({
    email: owner.email,
    name: owner.name,
    idempotencyKey: `tipme-pro-customer-business-${input.businessId}-${input.userId}`,
  });
  return customerReference;
}

/** Stores the opted-in customer, off until its card is saved. Under the business's lock. */
export async function rememberBusinessCustomer(
  tx: Tx,
  input: {
    businessId: string;
    userId: string;
    providerName: string;
    customerReference: string;
    now: Date;
  },
): Promise<void> {
  await assertCardIsTheirs(tx, input.businessId, input.userId);
  const row = {
    source: 'saved_card',
    provider: input.providerName,
    customerReference: input.customerReference,
    setBy: input.userId,
    updatedAt: input.now,
  };
  await tx
    .insert(businessProAutoRenew)
    .values({ businessId: input.businessId, enabled: false, ...row })
    .onConflictDoUpdate({
      target: businessProAutoRenew.businessId,
      set: { ...row, enabled: false, paymentMethodReference: null },
      // The same customer again keeps the card it has.
      setWhere: sql`(${businessProAutoRenew.customerReference}, ${businessProAutoRenew.provider})
        IS DISTINCT FROM (${input.customerReference}, ${input.providerName})`,
    });
}

/**
 * The partner saved a card for a customer an owner opted in with: auto-renew goes on. Any other
 * customer is ignored. Returns the business, or null.
 */
export async function recordBusinessSavedCard(
  tx: Database | Tx,
  input: {
    provider: string;
    customerReference: string;
    paymentMethodReference: string;
    now: Date;
  },
): Promise<string | null> {
  const [row] = await tx
    .update(businessProAutoRenew)
    .set({
      paymentMethodReference: input.paymentMethodReference,
      enabled: true,
      failedPeriodId: null,
      updatedAt: input.now,
    })
    .where(
      and(
        eq(businessProAutoRenew.source, 'saved_card'),
        eq(businessProAutoRenew.provider, input.provider),
        eq(businessProAutoRenew.customerReference, input.customerReference),
      ),
    )
    .returning({ businessId: businessProAutoRenew.businessId });
  return row?.businessId ?? null;
}

/** "Turn off auto-renew", for any owner: the saved card is forgotten, so nothing is charged. */
export async function turnOffBusinessAutoRenew(
  db: Database,
  input: { businessId: string; now: Date },
): Promise<{ on: boolean }> {
  await guarded(() =>
    db
      .update(businessProAutoRenew)
      .set({
        enabled: false,
        paymentMethodReference: null,
        updatedAt: input.now,
      })
      .where(eq(businessProAutoRenew.businessId, input.businessId)),
  );
  return { on: false };
}
