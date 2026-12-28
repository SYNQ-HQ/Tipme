import { useEffect } from 'react';
import type { BusinessDetail } from '@tipme/contracts';
import { useBusinessPlan } from '@/components/dashboard-poster/business/use-business-plan';
import { useOnline } from '@/components/use-online';
import { planView, thanksLine } from '@/lib/business/pro-plan';
import { unfinishedCheckout } from '@/lib/pro-buy';
import { PRO_BUYING } from '~/pro/buying';
import { say } from '~/ui/toast';

/**
 * Business → Plan's reads and requests (usePlan() in the website's business-plan.tsx, whose file draws a
 * web page): useBusinessPlan() with what it says here.
 */
export function usePlan(business: BusinessDetail, refresh: () => void) {
  const model = useBusinessPlan(business.id, business.you.role !== 'owner');
  const online = useOnline();
  const { pro, thanked } = model;
  const buying = PRO_BUYING === 'web';
  const resumeHref =
    pro && buying ? unfinishedCheckout(pro.openPurchase) : null;
  const view = pro
    ? planView({
        name: business.name,
        role: business.you.role,
        status: business.status,
        pro,
        followed: model.followed,
        online,
        resumeHref,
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
    resumeHref,
    state: view?.state ?? null,
    /** The last day to pay for the next month, while in those days and nothing is being checked. */
    graceEndsAt:
      grace && !pro?.paymentUnderReview
        ? (pro?.current?.graceEndsAt ?? null)
        : null,
    /** False too where the app may not sell it: nothing about buying shows then. */
    canBuy: buying && (view?.acts.some((act) => act.kind === 'buy') ?? false),
    buying,
  };
}
export type PlanModel = ReturnType<typeof usePlan>;
