'use client';
import Link from 'next/link';
import type { CollectStatusView } from '@tipme/contracts';
import { useRecipient } from '@/components/account/recipient-context';
import { usePaymentMode } from '@/components/payment-mode-context';
import { isPaymentAttention } from '@/lib/owner-attention';
import { paymentModeCopy } from '@/lib/payment-mode-copy';
import { OFFLINE_PROMPT } from '@/lib/poster-home';
import { resetSetupSteps } from '@/lib/reset-setup';

/**
 * Today's Home's setup steps, moved here from poster-home.tsx unchanged: the reset steps after a
 * page reset, and the first-day steps on a new page. Neither is in the reference (Task 15 restyles
 * them as a poster card: a black .dp-card, 52px rows, a 44px pill or a green tag).
 */
export function SetupSteps({
  setup,
  firstDay,
  collect,
  collectKnown,
}: {
  setup: 'reset' | 'first-day' | 'none';
  firstDay: boolean;
  collect: CollectStatusView | null;
  collectKnown: boolean;
}) {
  const { profile, attention, paymentsNeedSetup } = useRecipient();
  const copy = paymentModeCopy(usePaymentMode());
  const profileDetailsComplete =
    profile.displayName !== profile.handle &&
    Boolean(profile.role?.trim() || profile.bio?.trim());
  // The first payment-related notice, if any (they are listed most urgent first).
  const paymentTodo = attention?.find(isPaymentAttention);
  const pageReady =
    profileDetailsComplete && profile.pageState === 'live' && !paymentTodo;
  const live = profile.pageState === 'live';
  const goLiveStep = (
    <li>
      <div>
        <strong>Put your page online</strong>
        <p>You can take it offline again whenever you want.</p>
      </div>
      {live ? (
        <span className="dp-tag dp-ok">Live</span>
      ) : (
        <Link className="dp-lpill dp-w" href="/dashboard/settings">
          Go live
        </Link>
      )}
    </li>
  );
  // Nothing until known, so the step never flips from one story to another. A recipient on You
  // collect has nothing to set up: TipMe takes their tips.
  const paymentStep =
    collect ||
    !collectKnown ||
    paymentsNeedSetup === null ? null : paymentsNeedSetup ? (
      <li>
        <div>
          <strong>Set up payments</strong>
          <p>{paymentTodo ? paymentTodo.body : copy.dashboardPaymentStep}</p>
        </div>
        {paymentTodo ? (
          paymentTodo.action ? (
            <Link className="dp-lpill" href={paymentTodo.action.href}>
              {paymentTodo.action.label}
            </Link>
          ) : (
            <span className="dp-tag dp-k">
              {paymentTodo.id === 'payments_checking' ? 'Checking' : 'To do'}
            </span>
          )
        ) : (
          <span className="dp-tag dp-ok">Done</span>
        )}
      </li>
    ) : (
      <li>
        <div>
          <strong>Set up payments and payouts</strong>
          <p>
            You can’t set this up yet. Real payments and payouts stay off until
            TipMe opens them.
          </p>
        </div>
        <span className="dp-tag dp-k">Coming later</span>
      </li>
    );

  if (setup === 'reset')
    return (
      <section
        className="dp-card dp-setup"
        aria-labelledby="next"
        data-testid="reset-setup"
      >
        <div>
          {/* h2: the poster's greeting is the page's h1. */}
          <h2 id="next">Your page isn&apos;t set up yet</h2>
        </div>
        <ol className="dp-setup-steps">
          {resetSetupSteps(profile).map((step) => (
            <li key={step.id}>
              <div>
                <strong>{step.title}</strong>
              </div>
              {step.done ? (
                <span className="dp-tag dp-ok">Done</span>
              ) : (
                <Link className="dp-lpill" href={step.href}>
                  {step.action}
                </Link>
              )}
            </li>
          ))}
          {paymentStep}
          {goLiveStep}
        </ol>
      </section>
    );
  if (setup !== 'first-day' || !firstDay) return null;
  return (
    <section className="dp-card dp-setup" aria-labelledby="next">
      <div>
        <h2 id="next">
          {pageReady
            ? 'Your page is ready to share'
            : 'Get your page ready to share'}
        </h2>
        <p>
          {pageReady
            ? 'Your page is live. Share your link or QR code so supporters can find you.'
            : profile.pageState === 'not_live' && !profile.suspended
              ? OFFLINE_PROMPT
              : 'Set up the page supporters will see, then share your link or QR code.'}
        </p>
      </div>
      <ol className="dp-setup-steps">
        <li>
          <div>
            <strong>Make your page feel like you</strong>
            <p>
              Add what you do and a short introduction. A photo is optional.
            </p>
          </div>
          {profileDetailsComplete ? (
            <span className="dp-tag dp-ok">Done</span>
          ) : (
            <Link className="dp-lpill" href="/dashboard/settings">
              Edit page
            </Link>
          )}
        </li>
        {goLiveStep}
        {paymentStep}
        <li className={live ? undefined : 'dp-later'}>
          <div>
            <strong>Share your link or QR</strong>
            <p>Let people know where to send their tips.</p>
          </div>
          {live ? (
            <Link className="dp-lpill" href="/dashboard/qr">
              Sharing tools
            </Link>
          ) : (
            <span className="dp-tag dp-k">After going live</span>
          )}
        </li>
      </ol>
    </section>
  );
}
