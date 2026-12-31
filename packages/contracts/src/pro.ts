import type { ProWorth } from './suggestions.js';
import { z } from 'zod';
import { withdrawalPinSchema } from './withdrawal-pin.js';
import { opsReasonSchema } from './ops.js';
import type { MyProStore, ProStoreSales } from './store-pro.js';

/**
 * Paid Pro (ADR-0015; the owner's decisions of 4, 5 and 9 Nov 2026). Amounts are kobo, sent as
 * strings of digits; the server is the only source of the price.
 */

/** ₦100 to ₦1,000,000, whole naira (the owner, 5 Nov 2026). */
export const PRO_PRICE_MIN_MINOR = 10_000n;
export const PRO_PRICE_MAX_MINOR = 100_000_000n;

/** Whether a kobo amount is an allowed Pro price. */
export function isAllowedProPrice(amountMinor: bigint): boolean {
  return (
    amountMinor >= PRO_PRICE_MIN_MINOR &&
    amountMinor <= PRO_PRICE_MAX_MINOR &&
    amountMinor % 100n === 0n
  );
}

const kobo = z
  .string()
  .regex(/^[1-9][0-9]{0,11}$/)
  .refine(
    (value) => /^[0-9]+$/.test(value) && isAllowedProPrice(BigInt(value)),
  );

/**
 * Why an old price may not go with a price, or null when it may (owner, 13 Dec 2026): none, or an
 * allowed price above the price. Kobo.
 */
export function oldPriceProblem(
  amountMinor: bigint,
  oldAmountMinor: bigint | null,
): 'not_allowed' | 'not_above' | null {
  if (oldAmountMinor === null) return null;
  if (!isAllowedProPrice(oldAmountMinor)) return 'not_allowed';
  return oldAmountMinor > amountMinor ? null : 'not_above';
}

/** What a month of Pro costs today. */
export interface ProPrice {
  amountMinor: string;
  currency: 'NGN';
  interval: 'month';
  /**
   * The old price staff set to show struck through next to it ("was ₦5,000"), above the price.
   * Present only when set (owner, 13 Dec 2026).
   */
  oldAmountMinor?: string;
}

/**
 * `GET /v1/pro/price`, for anyone: the price, and whether buying is switched on on this copy
 * (PRO_BILLING_ENABLED), so the /pro page can say "Get Pro" or "coming soon to buy" before anyone
 * signs in. Whether this person's page can buy is `MyPro.billingOn`.
 */
export interface PublicProPrice extends ProPrice {
  billingOn: boolean;
}

/** One row of the price history, for staff. */
export interface OpsProPriceRow {
  id: string;
  amountMinor: string;
  currency: 'NGN';
  effectiveFrom: string;
  /** Null for the launch price, which a migration set. */
  setBy: string | null;
  approvedBy: string | null;
  reason: string;
  createdAt: string;
  /** The old price shown struck through next to this one; null when none (owner, 13 Dec 2026). */
  oldAmountMinor: string | null;
  /** Which Pro the price is for (Business Pro, plan Task A5; Giving Pro, Giving Task 13). */
  plan: 'personal' | 'business' | 'giving';
}

/**
 * `GET /v1/ops/pro-price` and, for Business Pro, `GET /v1/ops/business-pro-price` (Giving Pro:
 * `GET /v1/ops/giving-pro-price`, whose `current` is null until staff set it, O3).
 */
export interface OpsProPrice {
  current: OpsProPriceRow | null;
  history: OpsProPriceRow[];
  limits: { minMinor: string; maxMinor: string };
  /** A change already waiting for a second person, if any. */
  waitingRequestId: string | null;
}

/** `POST /v1/ops/pro-price`: a new price for new months, with a reason. */
export const opsProPriceChangeSchema = opsReasonSchema
  .extend({ amountMinor: kobo })
  .strict();
export type OpsProPriceChangeRequest = z.infer<typeof opsProPriceChangeSchema>;

/**
 * `POST /v1/ops/pro-price` and `POST /v1/ops/business-pro-price`: the same, with an optional old
 * price shown struck through (owner, 13 Dec 2026). Left out or null, the new price has none.
 */
export const opsProPriceWithOldChangeSchema = opsReasonSchema
  .extend({ amountMinor: kobo, oldAmountMinor: kobo.nullable().optional() })
  .strict()
  .refine(
    (body) => {
      // Zod still runs this when a field failed: only well-formed digits are compared.
      const digits = (value: unknown): value is string =>
        typeof value === 'string' && /^[0-9]{1,12}$/.test(value);
      if (!digits(body.amountMinor)) return true;
      if (body.oldAmountMinor == null) return true;
      if (!digits(body.oldAmountMinor)) return true;
      return (
        oldPriceProblem(
          BigInt(body.amountMinor),
          BigInt(body.oldAmountMinor),
        ) === null
      );
    },
    { path: ['oldAmountMinor'], message: 'must be above the price' },
  );
export type OpsProPriceWithOldChangeRequest = z.infer<
  typeof opsProPriceWithOldChangeSchema
>;

/**
 * `POST /v1/me/pro/purchases`: the amount the person saw (to refuse a changed price) and how they
 * pay. `balance` needs PRO_PAY_FROM_BALANCE; `autoRenew` (card only) needs PRO_AUTO_RENEW.
 */
export const proPurchaseRequestSchema = z
  .object({
    expectedAmountMinor: z.string().regex(/^[1-9][0-9]{0,11}$/),
    method: z.enum(['card', 'balance']).optional(),
    autoRenew: z.boolean().optional(),
  })
  .strict();
export type ProPurchaseRequest = z.infer<typeof proPurchaseRequestSchema>;

/**
 * A person's own Pro: the same, with their withdrawal PIN for a payment from the balance, needed while
 * `GET /v1/me/withdrawal-pin` says `required` (ADR-0017). Checked, never stored or logged. A card
 * payment has no PIN and refuses one, as do Business Pro and Giving Pro.
 */
export const myProPurchaseRequestSchema = proPurchaseRequestSchema
  .extend({ pin: withdrawalPinSchema.optional() })
  .strict()
  .refine((body) => body.pin === undefined || body.method === 'balance', {
    path: ['pin'],
    message: 'only with a payment from the balance',
  });
export type MyProPurchaseRequest = z.infer<typeof myProPurchaseRequestSchema>;

export const PRO_PURCHASE_STATUSES = [
  'PENDING',
  'COLLECTING',
  'UNKNOWN',
  'PAID',
  'FAILED',
  'EXPIRED',
  'REVIEW',
] as const;
export type ProPurchaseStatus = (typeof PRO_PURCHASE_STATUSES)[number];

/** One purchase, for its owner. The checkout URL is there only while it can be paid. */
export interface ProPurchase {
  purchaseId: string;
  status: ProPurchaseStatus;
  amountMinor: string;
  currency: 'NGN';
  checkoutUrl: string | null;
  expiresAt: string | null;
  paidAt: string | null;
}

/**
 * What Pro kept for this page in the last 12 weeks (plan `pro`), or would have kept (plan `free`),
 * owner 13 Dec 2026. Worked out on the server from each confirmed tip's recorded fee: on Pro, what
 * the Free rate in force then would have taken less the fee taken; on Free, the fee taken less what
 * today's Pro rate would take. Refunded or charged-back tips are not counted (the person kept
 * nothing of them). Tips priced under a staff deal, a fee-free reward or a fee waiver, tips shared
 * with a business, and any whose stored figures disagree are left out (`leftOut`), never estimated.
 */
export interface ProSavings {
  amountMinor: string;
  currency: 'NGN';
  /** The Lagos dates counted: this week so far and the 11 before it. */
  from: string;
  to: string;
  /** Tips the amount is made of. */
  counted: number;
  /** Tips of this plan left out: a deal, reward or waiver, a business share, or figures that disagree. */
  leftOut: number;
}

/** `GET /v1/me/pro`: the page's plan, why, the months paid, and how to buy the next one. */
export interface MyPro {
  plan: 'free' | 'pro';
  source: 'staff' | 'paid' | null;
  current: {
    startsAt: string;
    endsAt: string;
    graceEndsAt: string;
    /** `app_store` and `google_play`: a subscription the store renews (`store`). */
    paidBy:
      | 'card'
      | 'bank_transfer'
      | 'balance'
      | 'saved_card'
      | 'app_store'
      | 'google_play';
  } | null;
  /**
   * Pro bought in the phone app, while it is on or its store is still trying to be paid. Only the store
   * can cancel it. While it is on, paying here is refused (PRO_PAID_IN_STORE).
   */
  store: MyProStore | null;
  /** What the phone app needs to sell Pro; null while `pro_store_sales` is off. */
  storeSales: ProStoreSales | null;
  next: { startsAt: string; endsAt: string } | null;
  openPurchase: ProPurchase | null;
  price: ProPrice | null;
  /** `balance` only with PRO_PAY_FROM_BALANCE on. */
  methods: ('card' | 'balance')[];
  /** Buying is open on this copy (PRO_BILLING_ENABLED). */
  billingOn: boolean;
  /**
   * Auto-renew on a saved card (PRO_AUTO_RENEW). `available`: the tick can be offered on a card
   * checkout. `on`: a saved card will be charged a day before the month ends. `refused`: it was refused
   * for this month and isn't tried again for it, so only paying by hand keeps Pro.
   */
  autoRenew: { available: boolean; on: boolean; refused: boolean };
  /** Null when no tip could be counted: nothing to say, never a made-up number. */
  savings: ProSavings | null;
  /** On Free, with `pro_suggestions` on: whether Pro is worth it. Older APIs send nothing. */
  worth?: ProWorth | null;
}

/** `POST /v1/me/pro/auto-renew/off`: always allowed. */
export interface ProAutoRenew {
  on: boolean;
}

/** One Pro payment of a page, for staff deciding a refund (plan Task 9). */
export interface OpsProPayment {
  purchaseId: string;
  amountMinor: string;
  currency: 'NGN';
  paidAt: string | null;
  paidBy: 'card' | 'bank_transfer' | 'balance' | 'saved_card' | null;
  refundable: boolean;
  /** Why not, or that it can be, in plain words. */
  words: string;
  refund: {
    status: 'REQUESTED' | 'PROCESSING' | 'UNKNOWN' | 'PAID' | 'FAILED';
  } | null;
  /** The Pro month this payment bought; null for a payment with no month recorded. */
  period: { startsAt: string; endsAt: string } | null;
}

/**
 * `GET /v1/ops/pro/pages/:profileId/payments`: a page's paid Pro months, newest first. Readable
 * whatever the `pro_refunds` switch; `refundsOn` says whether staff can ask for a refund now.
 */
export interface OpsProPayments {
  refundsOn: boolean;
  payments: OpsProPayment[];
}

/** `GET /v1/ops/pro/businesses/:businessId/payments`: the same for a business's Business Pro months. */
export interface OpsBusinessProPayments extends OpsProPayments {
  businessName: string;
}

/** `POST /v1/ops/pro/purchases/:purchaseId/refund`: the member's request, in staff's words. */
export const opsProRefundSchema = opsReasonSchema.strict();
export type OpsProRefundRequest = z.infer<typeof opsProRefundSchema>;

/**
 * Staff "Refund tip" (owner, 14 Nov 2026), `GET /v1/ops/tips/:tipId/refund`: what the supporter gets
 * back (the tip minus TipMe's fee), who gives back what, and whether it can be refunded now.
 */
export interface OpsTipRefund {
  tipId: string;
  refundable: boolean;
  refusal:
    | 'not_paid'
    | 'team'
    | 'already'
    | 'bank_transfer'
    | 'no_charge'
    | 'in_flight'
    | 'disputed'
    | 'paid_unbooked'
    | null;
  /** Why not, or that it can be, in plain words. */
  words: string;
  handle: string | null;
  businessName: string | null;
  currency: 'NGN';
  grossMinor: string;
  /** TipMe's fee on the tip's quote: kept. */
  feeMinor: string;
  /** What the supporter gets back. */
  refundMinor: string;
  personMinor: string;
  businessMinor: string;
  refund: {
    status: 'REQUESTED' | 'PROCESSING' | 'UNKNOWN' | 'PAID' | 'FAILED';
  } | null;
  /**
   * You collect (plan Task 10): the tip was charged to TipMe's own account, so the refund comes from
   * TipMe's balance once the recipient's part is back. `cancel_held`: their share never moved and is
   * cancelled; `take_back`: it is taken back from their account first; `staff_decides`: up to
   * `gapMinor` can't be taken back, and going ahead (`POST …/refund/absorb-gap`) has TipMe absorb it,
   * with a second person; `wait`: their share is moving now. Absent for a direct tip.
   */
  collect?: {
    plan: 'cancel_held' | 'take_back' | 'staff_decides' | 'wait';
    gapMinor: string;
  };
  /**
   * A collect tip: why its latest refund failed, in plain words, when it did and none is open.
   */
  lastFailure?: string | null;
  /**
   * A collect tip (fix round 2, RI1): what its refunds already took back from the recipient and
   * TipMe holds for the tip's refund. Staff may return it (`POST …/refund/return`).
   */
  heldMinor?: string;
  /**
   * Task 15 follow-up (Task 11): what a failed refund of a collect tip pulled back from the business,
   * held by TipMe; `tip_refund.return` sends it back to the business with the person's part.
   */
  businessHeldMinor?: string;
  /** A collect tip (fix round 3, RI3): what the partner refunded that TipMe didn't book. */
  unbookedMinor?: string;
  /**
   * A tip from abroad (ADR-0018): what the supporter gets back, and what the partner refunded that
   * TipMe didn't book, both in cents. The amounts above stay in naira. Absent on a naira tip.
   */
  dollars?: { refundMinor: string; unbookedMinor: string };
}

/** `POST /v1/ops/tips/:tipId/refund`: why, in staff's words (a second person approves). */
export const opsTipRefundSchema = opsReasonSchema.strict();
export type OpsTipRefundRequest = z.infer<typeof opsTipRefundSchema>;
