import { useEffect } from 'react';
import type { BusinessDetail } from '@tipme/contracts';
import { useBusinessPlan } from '@/components/dashboard-poster/business/use-business-plan';
import { useOnline } from '@/components/use-online';
import { planView, thanksLine } from '@/lib/business/pro-plan';
import { say } from '~/ui/toast';

/**
 * Business → Plan's reads and requests (usePlan() in the website's business-plan.tsx, whose file draws a
 * web page): useBusinessPlan() with what it says here. The app doesn't sell Business Pro, so nothing here
 * offers it or asks for a payment (ADR-0019).
 */
export function usePlan(business: BusinessDetail, refresh: () => void) {
  const model = useBusinessPlan(business.id, business.you.role !== 'owner');
  const online = useOnline();
  const { pro, thanked } = model;
  const view = pro
    ? planView({
        name: business.name,
        role: business.you.role,
        status: business.status,
        pro,
        followed: model.followed,
        online,
        resumeHref: null,
        free: business.freeLimits,
      })
    : null;
  // Thanks only for what the API says: the plan is on, and the payment is in.
  const thanks = model.thanks && pro ? thanksLine(business.name, pro) : null;
  useEffect(() => {
    if (!thanks) return;
    say(thanks);
    thanked();
    // The new limits show everywhere once the business is read again.
    refresh();
  }, [thanks, thanked, refresh]);
  const grace = view?.slips.some((slip) => slip.id === 'grace') ?? false;
  return {
    ...model,
    online,
    view,
    state: view?.state ?? null,
    /** When Business Pro stops, once its month has ended and nothing is being checked. */
    graceEndsAt:
      grace && !pro?.paymentUnderReview
        ? (pro?.current?.graceEndsAt ?? null)
        : null,
  };
}
export type PlanModel = ReturnType<typeof usePlan>;
