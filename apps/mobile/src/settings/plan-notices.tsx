import type { ReactNode } from 'react';
import type { useProPlan } from '@/app/dashboard/settings/sections/plan';
import { dateOf, dateTimeOf } from '@/lib/lagos-time';
import {
  MANAGE,
  retryWords,
  shop,
  startAgain,
  startedByCard,
  sweep,
  THE_STORE,
  useBuying,
} from '~/pro/buying';
import { PHONE_STORE } from '~/pro/shop';
import { Notice } from '~/ui/parts';
import { Button } from '~/ui/press';

export type Plan = ReturnType<typeof useProPlan>;

/** To the store's own list of subscriptions, where one bought on this kind of phone is changed. */
export const ManageStore = ({ plan }: { plan: Plan }) =>
  plan.inStore?.name === PHONE_STORE ? (
    <Button
      full
      kind="quiet"
      label={MANAGE}
      onPress={() => void shop().manage()}
    />
  ) : null;

/**
 * What is happening with a payment or the plan, above the plan itself. Only our server's word says
 * something was paid. The plan's own card already says when a month has ended.
 */
export function PlanNotices({ plan }: { plan: Plan }) {
  const { pro, open } = plan;
  const { said } = useBuying();
  const notices: ReactNode[] = [];
  const say = (
    key: string,
    title: string,
    body: string,
    action?: { label: string; onPress: () => void },
  ) =>
    notices.push(
      <Notice key={key} title={title} body={body} action={action} />,
    );

  if (said === 'checking' && !plan.inStore)
    say(
      'checking',
      'We’re confirming your payment',
      `${THE_STORE} has it. Your plan changes as soon as we’ve checked with them, and you don’t need to buy it again.`,
      { label: 'Check again', onPress: () => void sweep(true) },
    );
  if (said === 'waiting' && !plan.inStore)
    say(
      'waiting',
      'Your purchase is waiting',
      `${THE_STORE} is waiting for it to be approved or paid for. Pro starts by itself after that. If it was declined, you can start again.`,
      { label: 'Start again', onPress: startAgain },
    );
  const started = startedByCard(plan);
  if (started && !plan.inStore)
    say(
      'started',
      'You started paying for Pro with a card',
      `It isn’t finished. If you leave it, you can get Pro here after ${dateTimeOf(started)}, so you never pay twice.`,
    );
  if (plan.retrying && pro?.store)
    say(
      'retrying',
      pro.store.name === PHONE_STORE
        ? `${THE_STORE} couldn’t take your payment for Pro`
        : 'The app store on your other phone couldn’t take your payment for Pro',
      retryWords(pro),
      pro.store.name === PHONE_STORE
        ? { label: MANAGE, onPress: () => void shop().manage() }
        : undefined,
    );
  if (pro?.autoRenew.refused && pro.current && !pro.next && !plan.grace)
    say(
      'refused',
      'Your card was refused',
      `Pro won’t renew by itself this month. You keep it until ${dateOf(pro.current.endsAt)}.`,
    );
  if (plan.renewOff === 'done' && !plan.renewOn)
    say(
      'renew-off',
      'Auto-renew is off',
      'Your card won’t be charged. We’ll remind you before your month ends.',
    );
  if (plan.renewOff === 'failed')
    say(
      'renew-still-on',
      'Auto-renew is still on',
      'We couldn’t turn it off. Please try again.',
      { label: 'Try again', onPress: () => void plan.stopRenewing() },
    );
  // Paid from the balance on the website, and not answered yet.
  if (open && open.status !== 'PENDING')
    say(
      'open',
      'We’re checking this payment',
      'It hasn’t been confirmed yet. Your plan changes only once it is.',
    );
  return notices;
}
