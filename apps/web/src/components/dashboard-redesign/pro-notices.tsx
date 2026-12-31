'use client';
import type { ReactNode } from 'react';
import type { useProPlan } from '@/app/dashboard/settings/sections/plan';
import { dateOf } from '@/lib/lagos-time';
import { planNotices } from '@/lib/poster-settings';
import { payWords } from '@/lib/redesign-pro';
import { Price } from './pro-pay';

export type Plan = ReturnType<typeof useProPlan>;

/** Nothing can be paid now: it is already being paid, or being looked at. */
export const inHand = (plan: Plan) =>
  plan.following ||
  plan.open !== null ||
  plan.followed?.kind === 'review' ||
  plan.followed?.kind === 'gave-up';

/** Whether a month can be bought now. A card that renews by itself needs nothing, unless it was refused. */
export const canPay = (plan: Plan) =>
  plan.canBuy &&
  !inHand(plan) &&
  (!plan.renewOn || Boolean(plan.pro?.autoRenew.refused));

/**
 * What is happening with a payment or the plan, above the plan itself: on the Pro page and in Settings.
 * Only the server's reading of a payment says it was paid. Plain words, no heart: some of these are
 * about money that didn't go through (owner, 24 Dec 2026).
 */
export function PlanNotices({
  plan,
  onPay,
  welcomed = false,
  graceSaid = false,
}: {
  plan: Plan;
  /** Opens the pay sheet; undefined when nothing can be paid now. */
  onPay?: () => void;
  /** The Pro page's own welcome already says the payment is in. */
  welcomed?: boolean;
  /** Settings' plan card already says the month ended, with its own button. */
  graceSaid?: boolean;
}) {
  const { pro, open } = plan;
  const ids = planNotices({
    hasPlan: pro !== null,
    // The page says it itself, in the plan's place.
    loadFailed: false,
    followed: plan.followed,
    graceEndsAt:
      !graceSaid && plan.grace && pro?.current ? pro.current.graceEndsAt : null,
    openPending: plan.openHref !== null,
    renewOff: plan.renewOff,
    renewOn: plan.renewOn,
  });
  const notices: ReactNode[] = [];
  const say = (
    key: string,
    title: string,
    words: ReactNode,
    action?: ReactNode,
  ) =>
    notices.push(
      <div key={key} className="dr-notice" role="status">
        <span>
          <b>{title}</b>
          {words}
        </span>
        {action}
      </div>,
    );
  const go = (href: string | null) =>
    href ? (
      <a className="dr-btn dr-btn--black dr-btn--small" href={href}>
        Continue to payment
      </a>
    ) : undefined;
  const press = (label: string, act: (() => void) | undefined) =>
    act && (
      <button
        type="button"
        className="dr-btn dr-btn--black dr-btn--small"
        onClick={act}
      >
        {label}
      </button>
    );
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
  if (plan.retrying)
    say('retrying', 'Your last payment didn’t go through', plan.retrying);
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
      case 'grace':
        say(
          id,
          'Your Pro month has ended',
          `Pay by ${pro?.current ? dateOf(pro.current.graceEndsAt) : ''} to keep Pro. After that your page goes back to Free. Nothing is deleted.`,
          press(payWords(true, true), onPay),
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
      case 'paid':
        if (!welcomed)
          say(
            id,
            'Payment confirmed',
            pro?.next
              ? `Thank you. You’re on Pro until ${dateOf(pro.next.endsAt)}.`
              : pro?.current
                ? `Thank you. You’re on Pro until ${dateOf(pro.current.endsAt)}.`
                : 'Thank you. You’re on Pro.',
          );
        break;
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
      case 'load-failed':
        break;
    }
  // Paid from the balance on another screen, and not answered yet: nothing to continue, but say so.
  if (open && !plan.openHref) checking();
  return notices.length > 0 ? <>{notices}</> : null;
}
