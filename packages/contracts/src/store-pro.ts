import { z } from 'zod';

/**
 * TipMe Pro sold in the phone app by Apple and Google (ADR-0019). The store sets the price, takes the
 * payment and renews it; TipMe's server asks the store what was bought and believes only that.
 */
export const STORE_NAMES = ['apple', 'google'] as const;
export type StoreName = (typeof STORE_NAMES)[number];

/** The app's id in both stores, and the monthly subscription made in each. Both can never be reused. */
export const PRO_STORE_APP_ID = 'xyz.usetipme.app';
export const PRO_STORE_PRODUCTS: Readonly<Record<StoreName, string>> = {
  apple: 'xyz.usetipme.app.pro.month',
  google: 'pro_month',
};

/**
 * ACTIVE: paid. GRACE: a renewal failed and the store keeps access on meanwhile. RETRY: it failed and
 * the store has stopped access, but may still collect. ENDED: over. REVOKED: refunded or taken back.
 */
export const STORE_SUBSCRIPTION_STATES = [
  'ACTIVE',
  'GRACE',
  'RETRY',
  'ENDED',
  'REVOKED',
] as const;
export type StoreSubscriptionState = (typeof STORE_SUBSCRIPTION_STATES)[number];

/** A person's Pro at a store. */
export interface MyProStore {
  name: StoreName;
  /** It renews by itself on `paidUntil`. False once they cancelled it with the store. */
  renews: boolean;
  paidUntil: string;
  /** The store couldn't take the last payment and is still trying. */
  paymentFailed: boolean;
}

export interface ProStoreSales {
  /** What the app hands the store with a purchase, so it can only ever belong to this page. */
  account: string;
  /** The product to sell in each store; null where this copy can't check a purchase. */
  products: Record<StoreName, string | null>;
}

/**
 * `POST /v1/me/pro/store-purchases`: something the phone's store says was bought. `purchase` is Apple's
 * transaction id or Google's purchase token, never a price or a result: the server asks the store.
 */
export const storePurchaseRequestSchema = z
  .object({
    store: z.enum(STORE_NAMES),
    purchase: z
      .string()
      .min(1)
      .max(1000)
      .regex(/^[\w.-]+$/),
  })
  .strict();
export type StorePurchaseRequest = z.infer<typeof storePurchaseRequestSchema>;

/** Recorded: the store confirmed it, and this page is on Pro. The phone may now close the purchase. */
export interface StorePurchaseResult {
  plan: 'free' | 'pro';
}
