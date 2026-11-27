import type { GivingPro } from '@tipme/contracts';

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
