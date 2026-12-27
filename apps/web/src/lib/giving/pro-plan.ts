import type {
  GivingLapseKeep,
  GivingLapseKeepRequest,
  GivingPro,
} from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';

// TipMe Giving, Task 13: what the dashboard's Plan section shows, decided from the server's answer
// alone (pure, so it is tested without React). The server owns the price, the plan and the months.

export type GivingPlanView =
  /** No price set (O3), or this copy doesn't sell it. */
  | { kind: 'not_for_sale' }
  /** Priced, but TipMe hasn't verified the organisation (or has paused it). */
  | { kind: 'not_verified'; priceMinor: string }
  /** Priced and buyable; `lapsedAt` when Giving Pro ended before. */
  | { kind: 'for_sale'; priceMinor: string; lapsedAt: string | null }
  /** A payment our payment partner hasn't confirmed yet. */
  | { kind: 'confirming'; checkoutUrl: string | null }
  | {
      kind: 'pro' | 'grace';
      endsAt: string;
      graceEndsAt: string;
      nextEndsAt: string | null;
      priceMinor: string | null;
      /** Whether another month can be bought now (none already queued, and it's for sale). */
      renewable: boolean;
    };

export function givingPlanView(
  state: GivingPro,
  status: 'pending' | 'verified' | 'suspended',
  now: number = Date.now(),
): GivingPlanView {
  const forSale = state.billingOn && state.priceMinor !== null;
  if (state.openPurchase)
    return {
      kind: 'confirming',
      checkoutUrl:
        state.openPurchase.status === 'PENDING'
          ? state.openPurchase.checkoutUrl
          : null,
    };
  const period = state.period;
  if (period && now < Date.parse(period.graceEndsAt))
    return {
      kind:
        period.status === 'GRACE' || now >= Date.parse(period.endsAt)
          ? 'grace'
          : 'pro',
      endsAt: period.endsAt,
      graceEndsAt: period.graceEndsAt,
      nextEndsAt: state.next?.endsAt ?? null,
      priceMinor: state.priceMinor,
      renewable: forSale && state.next === null && status === 'verified',
    };
  if (!forSale || state.priceMinor === null) return { kind: 'not_for_sale' };
  if (status !== 'verified')
    return { kind: 'not_verified', priceMinor: state.priceMinor };
  return {
    kind: 'for_sale',
    priceMinor: state.priceMinor,
    lapsedAt: state.lapsedAt,
  };
}

/** The last day paid for, the next month included; null when none is. */
export const paidUntil = ({
  period,
  next,
}: Pick<GivingPro, 'period' | 'next'>): string | null =>
  next?.endsAt ?? period?.endsAt ?? null;

const WORDS = GIVING_COPY.setup.plan;

/**
 * What the Plan section says when buying is refused. Only a failure on TipMe's side says so; a
 * refusal that isn't (no price, not verified, not the owner, a payment already open) has its own.
 */
const REFUSALS: Record<string, string> = {
  GIVING_PRO_NOT_FOR_SALE: WORDS.notForSaleNow,
  PRO_BILLING_OFF: WORDS.notForSaleNow,
  GIVING_NOT_VERIFIED: WORDS.notVerifiedYet,
  GIVING_ORGANISATION_NOT_FOUND: WORDS.ownerOnly,
  PRO_PURCHASE_OPEN: WORDS.purchaseOpen,
  PRO_PAYMENT_IN_REVIEW: WORDS.paymentInReview,
  PRO_PRICE_CHANGED: WORDS.priceChanged,
  PRO_CHECKOUT_UNAVAILABLE: WORDS.unavailable,
  PRO_ALREADY_RENEWED: WORDS.alreadyRenewed,
  NETWORK: GIVING_COPY.setup.offline,
};

export const planRefusal = (code: string): string =>
  REFUSALS[code] ?? WORDS.failed;

// ---- Task 14 (spec §7.1): what stays when Giving Pro ends ----

/**
 * Which parts of the keep chooser have a choice to make: categories only when more than Free's
 * limit are active (otherwise they all stay), the admin only when there are two HQ admins or more.
 */
export function keepChoices(keep: GivingLapseKeep): {
  categories: boolean;
  admins: boolean;
} {
  return {
    categories: keep.categories.length > keep.limit,
    admins: keep.admins.length > 1,
  };
}

/** Ticks or unticks a category to keep; a tick beyond the limit is ignored. */
export function toggleKept(
  picked: readonly string[],
  id: string,
  limit: number,
): string[] {
  if (picked.includes(id)) return picked.filter((one) => one !== id);
  return picked.length >= limit ? [...picked] : [...picked, id];
}

/**
 * What "Save what stays" sends (fix 1, M3). The categories go only when there is a choice to make
 * and the owner made it (ticked here, or saved before); otherwise an empty list keeps them on the
 * default, worked out from the gifts of the 90 days before the lapse, not frozen today.
 */
export function keepRequest(
  keep: GivingLapseKeep,
  picked: readonly string[],
  adminId: string | null,
  touched: boolean,
): GivingLapseKeepRequest {
  const choose =
    keepChoices(keep).categories && (touched || keep.categoriesChosen);
  return { categoryIds: choose ? [...picked] : [], adminId };
}
