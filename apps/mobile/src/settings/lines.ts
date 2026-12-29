import type { OwnPayoutDestinationState } from '@tipme/contracts';
import { useProPlan } from '@/app/dashboard/settings/sections/plan';
import { useCollectStatus } from '@/components/dashboard/collect-status';
import { usePanel } from '@/components/dashboard/use-panel';
import { useLiveEvents } from '@/components/live/live-provider';
import { dateOf } from '@/lib/lagos-time';

const PLAN_SIGNALS = ['pro.changed', 'profile.changed'] as const;
/** The plan, read again when a payment or the store changes it. */
export function usePlanLive() {
  const plan = useProPlan();
  useLiveEvents(PLAN_SIGNALS, plan.load, { resync: false });
  return plan;
}

/** The plan in one line; empty until it is known. */
export function planLine(plan: ReturnType<typeof useProPlan>): string {
  const { pro } = plan;
  return !pro
    ? ''
    : !plan.onPro
      ? 'Free'
      : pro.next
        ? `Pro until ${dateOf(pro.next.endsAt)}`
        : plan.grace && pro.current
          ? `Pro ended. Free after ${dateOf(pro.current.graceEndsAt)}`
          : pro.source === 'staff' || !pro.current
            ? 'Pro, from the TipMe team'
            : plan.inStore?.paymentFailed
              ? 'Pro. Your last payment failed'
              : plan.inStore?.renews
                ? `Pro. Renews on ${dateOf(plan.inStore.paidUntil)}`
                : `Pro until ${dateOf(pro.current.endsAt)}`;
}
/** Something about the plan needs the person. */
export const planNeeds = (plan: ReturnType<typeof useProPlan>): boolean =>
  plan.grace ||
  Boolean(plan.retrying) ||
  plan.inStore?.paymentFailed === true;

/** The bank in one line; empty until it is known, so nothing wrong is said for a moment. */
export function useBankLine() {
  const status = useCollectStatus();
  const own = usePanel<OwnPayoutDestinationState>('/v1/me/payout-destination', {
    resync: false,
  });
  const { collect, known, failed } = status;
  const reload = async () => {
    await Promise.all([status.reload(), own.reload()]);
  };
  if (failed || !known || (!collect && !own.data)) return { line: '', reload };
  const bank = collect
    ? collect.readdBank
      ? null
      : collect.bank
    : own.data?.destination;
  return {
    line: bank ? `${bank.bankName} ••${bank.last4}` : 'Not added yet',
    reload,
  };
}
