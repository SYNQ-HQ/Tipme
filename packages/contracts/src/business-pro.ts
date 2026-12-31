import type { BusinessPlanName, BusinessUsage } from './business.js';
import type { MyPro, ProPrice, ProPurchase } from './pro.js';

/**
 * Buying Business Pro (owner, 14 Nov and 22 Dec 2026): a business's own plan, paid by an owner on our
 * payment partner's checkout. Amounts are kobo, sent as strings of digits; the server is the only
 * source of the price. Buying takes `proPurchaseRequestSchema` and answers a `ProPurchase`.
 */

/** How a paid month was paid. */
export type ProPaidByName = Exclude<
  NonNullable<MyPro['current']>['paidBy'],
  // Only a person's own Pro is sold in the phone app's stores.
  'app_store' | 'google_play'
>;

/**
 * `GET /v1/me/businesses/:id/pro`, for the business's owners and location managers. A location
 * manager gets the plan, its months and the limits, and whom to ask; never the price, the open
 * purchase or how it renews.
 */
export interface BusinessPro {
  plan: BusinessPlanName;
  usage: BusinessUsage;
  /** The month covering now, its grace included. */
  current: {
    startsAt: string;
    endsAt: string;
    graceEndsAt: string;
    paidBy: ProPaidByName;
  } | null;
  /** A month already paid for after this one. */
  next: { startsAt: string; endsAt: string } | null;
  /** A purchase still open, whichever owner opened it. */
  openPurchase:
    | (ProPurchase & {
        /** Paying it by card saves that card and turns auto-renew on, whichever owner pays. */
        startsAutoRenew: boolean;
      })
    | null;
  /**
   * Money was taken for this business and staff are checking it: buying is refused
   * (PRO_PAYMENT_IN_REVIEW) and no card is charged until they settle it. Owners only.
   */
  paymentUnderReview: boolean;
  /** Null for a location manager. */
  price: ProPrice | null;
  /** Card only for now (the partner's page also takes bank transfer). Empty for a location manager. */
  methods: ('card' | 'balance')[];
  /** The business's balance, once paying from it is offered; null until then. */
  balanceMinor: string | null;
  /** Buying is open for this business on this copy. */
  billingOn: boolean;
  /** The reader is an owner of a verified business. Buying also needs `billingOn`. */
  canBuy: boolean;
  autoRenew: {
    /** What the opt-in can be offered for. `card` is false while another owner's card renews it. */
    available: { card: boolean; balance: boolean };
    /** A saved card pays a day before each month ends, while `billingOn` and the business is verified. */
    on: boolean;
    /** The card was refused for this month and isn't tried again for it: only paying by hand keeps the plan. */
    refused: boolean;
    source: 'balance' | 'saved_card' | null;
  };
  /** When Business Pro last ended; null while it runs or never ran. */
  lapsedAt: string | null;
  /** For a location manager's "Ask the owner, …"; null for an owner. */
  ownerName: string | null;
}

/** `POST /v1/me/businesses/:id/pro/auto-renew/off`, for any owner. */
export interface BusinessProAutoRenew {
  on: boolean;
}
