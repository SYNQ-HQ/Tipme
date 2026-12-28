import type { ReactNode } from 'react';
import type { useProPlan } from '@/app/dashboard/settings/sections/plan';
import { dateOf } from '@/lib/lagos-time';
import { planNotices } from '@/lib/poster-settings';
import { payWords } from '@/lib/redesign-pro';
import { openOutside } from '~/native/leave';
import { PRO_BUYING } from '~/pro/buying';
import { Notice } from '~/ui/parts';
import { Price } from './parts';

export type Plan = ReturnType<typeof useProPlan>;

/** Nothing can be paid now: it is already being paid, or being looked at. */
export const inHand = (plan: Plan) =>
  plan.following ||
  plan.open !== null ||
  plan.followed?.kind === 'review' ||
  plan.followed?.kind === 'gave-up';

/** Whether a month can be bought now. A card that renews by itself needs nothing, unless it was refused. */
export const canPay = (plan: Plan) =>
  PRO_BUYING === 'web' &&
  plan.canBuy &&
  !inHand(plan) &&
  (!plan.renewOn || Boolean(plan.pro?.autoRenew.refused));

/**
 * What is happening with a payment or the plan, above the plan itself. Only the server's reading of a
 * payment says it was paid. The plan's own card already says when a month has ended.
 */
export function PlanNotices({
  plan,
  onPay,
}: {
  plan: Plan;
  /** Opens the pay sheet; undefined when nothing can be paid now. */
  onPay?: () => void;
}) {
  const { pro, open } = plan;
  const ids = planNotices({
    hasPlan: pro !== null,
    // The page says it itself, in the plan's place.
    loadFailed: false,
    followed: plan.followed,
    graceEndsAt: null,
    openPending: plan.openHref !== null,
    renewOff: plan.renewOff,
    renewOn: plan.renewOn,
  });
  const notices: ReactNode[] = [];
  const say = (
    key: string,
    title: string,
    body: ReactNode,
    action?: { label: string; onPress: () => void },
  ) =>
    notices.push(
      <Notice key={key} title={title} body={body} action={action} />,
    );
  const go = (href: string | null) =>
    href && PRO_BUYING === 'web'
      ? { label: 'Continue to payment', onPress: () => void openOutside(href) }
      : undefined;
  const press = (label: string, act: (() => void) | undefined) =>
    act && { label, onPress: act };
  const checking = () =>
    say(
      'checking',
      'We’re checking this payment',
      'It hasn’t been confirmed yet. Your plan changes only once it is.',
    );

  if (pro?.autoRenew.refused && pro.current && !pro.next && !plan.grace)
    say(
      'refused',
      'Your card was refused',
      `Pro won’t renew by itself this month. Pay before ${dateOf(pro.current.endsAt)} to keep it.`,
      press(payWords(true, false), onPay),
    );
  for (const id of ids)
    switch (id) {
      case 'renew-off':
        say(
          id,
          'Auto-renew is off',
          'Your card won’t be charged. We’ll remind you before your month ends.',
        );
        break;
      case 'renew-still-on':
        say(
          id,
          'Auto-renew is still on',
          'We couldn’t turn it off. Please try again.',
          press('Try again', () => void plan.stopRenewing()),
        );
        break;
      case 'confirming':
        say(
          id,
          'We’re confirming your payment',
          'We’re waiting for our payment partner. This page updates by itself.',
          go(plan.resumeHref),
        );
        break;
      case 'confirming-balance':
        checking();
        break;
      case 'paid': {
        const until = pro?.next ?? pro?.current;
        say(
          id,
          'Payment confirmed',
          until
            ? `Thank you. You’re on Pro until ${dateOf(until.endsAt)}.`
            : 'Thank you. You’re on Pro.',
        );
        break;
      }
      case 'failed':
        say(
          id,
          'The payment didn’t go through',
          'Your plan hasn’t changed. You can try again.',
          press('Try again', onPay),
        );
        break;
      case 'expired':
        say(
          id,
          'This payment timed out',
          'Your plan hasn’t changed. You can start again.',
          press('Start again', onPay),
        );
        break;
      case 'review':
        say(
          id,
          'We’re checking this payment',
          'A person needs to look at it. We’ll email you when it’s sorted.',
        );
        break;
      case 'gave-up':
        say(
          id,
          'We haven’t heard back about your payment',
          'Your plan changes only once it’s confirmed.',
          press('Check again', plan.checkAgain),
        );
        break;
      case 'open':
        say(
          id,
          'Your payment isn’t finished',
          <>
            {open && <Price minor={open.amountMinor} />} for one month of Pro,
            not paid yet.
          </>,
          go(plan.openHref),
        );
        break;
      case 'grace':
      case 'load-failed':
        break;
    }
  // Paid from the balance on another screen, and not answered yet: nothing to continue, but say so.
  if (open && !plan.openHref) checking();
  return notices;
}
