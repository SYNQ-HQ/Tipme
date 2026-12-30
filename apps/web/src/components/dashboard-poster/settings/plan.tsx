'use client';
import Link from 'next/link';
import { useEffect, useId, useState, type ReactNode } from 'react';
import type { MyBusinessRoles } from '@tipme/contracts';
import { CURRENT_FEE_POLICY } from '@tipme/domain';
import { Card } from '@tipme/ui';
import { useProPlan } from '@/app/dashboard/settings/sections/plan';
import { SettingsChapter } from '@/app/dashboard/settings/sections/section';
import { useLiveEvents } from '@/components/live/live-provider';
import { Money } from '@/components/money';
import { businessProPrice } from '@/lib/api-client';
import { loadBusinessRoles } from '@/lib/business/roles-api';
import { formatNaira } from '@/lib/demo-amount';
import { dateOf } from '@/lib/lagos-time';
import type { BannerIcon } from '@/lib/poster-banners';
import {
  businessCardAction,
  planIncludes,
  planNotices,
  planTiles,
  struckOldPrice,
  type PlanNotice,
} from '@/lib/poster-settings';
import { storeWords } from '@/lib/pro-store';
import { ASK_FOR_PRO, RENEWAL_REFUSED } from '@/lib/pro-buy';
import { Banner } from '../banner';

/** The plan reads again when it changes (a purchase confirmed, staff turned Pro on). */
const PRO_SIGNALS = ['pro.changed', 'profile.changed'] as const;

type Plan = ReturnType<typeof useProPlan>;

/**
 * One notice above the tiles, in today's Pro card's words (sections/plan.tsx FollowedSlip and its
 * slips), as the poster's Banner. Only the server's reading of the payment says paid.
 */
function PlanBanner({ id, plan }: { id: PlanNotice; plan: Plan }) {
  const { pro } = plan;
  const say = (
    icon: BannerIcon,
    title: string,
    body: ReactNode,
    action?: Parameters<typeof Banner>[0]['action'],
  ) => (
    <Banner icon={icon} title={title} action={action}>
      {body}
    </Banner>
  );
  switch (id) {
    case 'renew-off':
      return say(
        'info',
        'Auto-renew is off',
        'Your saved card won’t be charged. Your paid month is unchanged, and we’ll remind you before it ends.',
      );
    case 'renew-still-on':
      return say(
        'info',
        'Auto-renew is still on',
        'We couldn’t turn it off. Please try again.',
      );
    case 'grace':
      return say(
        'clock',
        'Your Pro month has ended',
        `Pay by ${pro?.current ? dateOf(pro.current.graceEndsAt) : ''} to keep Pro. After that your page goes back to Free; nothing is deleted.`,
      );
    case 'confirming-balance':
      return say(
        'clock',
        'We’re checking this payment',
        'Our payment partner hasn’t confirmed the payment from your balance yet. This page updates by itself, and your plan changes only once it’s confirmed.',
      );
    case 'confirming':
      return say(
        'clock',
        'We’re confirming your payment',
        plan.resumeHref
          ? 'We’re waiting for our payment partner to confirm it. This page updates by itself. If you didn’t finish paying, continue to payment.'
          : 'We’re waiting for our payment partner to confirm it. This page updates by itself.',
        plan.resumeHref
          ? { label: 'Continue to payment', href: plan.resumeHref }
          : undefined,
      );
    case 'paid':
      return say(
        'info',
        'Payment confirmed',
        pro?.next
          ? `Thank you. Your next month runs to ${dateOf(pro.next.endsAt)}.`
          : pro?.current
            ? `Thank you. You’re on Pro until ${dateOf(pro.current.endsAt)}.`
            : 'Thank you. Your page is on Pro.',
      );
    case 'failed':
      return say(
        'info',
        'The payment didn’t go through',
        'Your plan hasn’t changed. You can try again.',
      );
    case 'expired':
      return say(
        'info',
        'This payment timed out',
        'Your plan hasn’t changed. You can start again.',
      );
    case 'review':
      return say(
        'lock',
        'We’re checking this payment',
        'Something about it needs a person to look. We’ll email you when it’s sorted.',
      );
    case 'gave-up':
      return say(
        'clock',
        'We haven’t heard back about your payment yet',
        'Our payment partner hasn’t confirmed it. Your plan changes only once they do.',
        { label: 'Check again', onClick: plan.checkAgain },
      );
    case 'load-failed':
      return say('info', 'We couldn’t load your plan', null, {
        label: 'Try again',
        onClick: () => void plan.load(),
      });
    case 'open':
      return say(
        'clock',
        'You started a payment',
        plan.open ? (
          <>
            <Money minor={plan.open.amountMinor} /> for one month of Pro, not
            paid yet.
          </>
        ) : null,
        plan.openHref
          ? { label: 'Continue to payment', href: plan.openHref }
          : undefined,
      );
  }
}

/**
 * Paying for a month, on the Pro tile: today's Pro card's steps (sections/plan.tsx), with its
 * words. The first press opens the confirm step; the checkout opens only from "Continue to
 * payment" (startPurchase), and the balance pays only from its own button.
 */
function BuyPro({ plan, next }: { plan: Plan; next: boolean }) {
  const renewId = useId();
  const { price } = plan;
  if (!price) return null;
  return (
    <div className="dpst-planx-buy">
      {plan.confirmingBuy ? (
        <>
          <p className="dpst-planx-note">
            <Money minor={price.amountMinor} /> for one month of Pro, from{' '}
            {plan.fromDate}.
          </p>
          {plan.renewOffered && (
            <div className="tip-remember">
              <input
                id={renewId}
                type="checkbox"
                checked={plan.renew}
                aria-describedby={`${renewId}-hint`}
                disabled={plan.busy}
                onChange={(e) => plan.setRenew(e.target.checked)}
              />
              <span>
                <label htmlFor={renewId}>
                  Renew automatically on this card
                </label>
                <small id={`${renewId}-hint`}>
                  If you pay by card, it’s charged a day before each month ends.
                  You can turn this off here at any time.
                </small>
              </span>
            </div>
          )}
          <div className="dpst-planx-keys">
            <button
              type="button"
              className="dpst-pill dpst-pill-p"
              aria-busy={plan.busy}
              disabled={plan.busy}
              onClick={() => void plan.buy()}
            >
              Continue to payment
            </button>
            {plan.balanceOn && (
              <button
                type="button"
                className="dpst-pill"
                aria-busy={plan.busy}
                disabled={plan.busy}
                onClick={() => void plan.buyFromBalance()}
              >
                Pay <Money minor={price.amountMinor} /> from your balance
              </button>
            )}
            <button
              type="button"
              className="dpst-pill dpst-pill-q"
              disabled={plan.busy}
              onClick={() => plan.setConfirmingBuy(false)}
            >
              Not now
            </button>
          </div>
        </>
      ) : (
        <button
          type="button"
          className="dpst-pill dpst-pill-p dpst-planx-go"
          onClick={() => plan.setConfirmingBuy(true)}
        >
          {next ? 'Pay for next month' : 'Go Pro'}
        </button>
      )}
      <p className="dpst-planx-note">
        Pay by card or bank transfer. You choose which on our payment partner’s
        page.
        {plan.balanceOn && ' You can also pay from your TipMe balance.'}
        {plan.paidMonth && ' You can pay one month ahead.'}
      </p>
      {plan.problem && (
        <p className="dpst-planx-problem" role="alert">
          {plan.problem}
        </p>
      )}
    </div>
  );
}

/**
 * The reference's Free and Pro tiles (#/settings/plan .plans2): the current plan black, what each
 * includes as bullets, with today's prices and fees from the server only (/v1/me/pro,
 * /v1/plan-fees). The stored old price is struck through only while above the price. The old Pro card is gone (owner, 13 Dec):
 * its notices are banners above the tiles, and paying, renewing and asking sit on the Pro tile.
 */
function PlanTiles() {
  const plan = useProPlan();
  const { pro } = plan;
  useLiveEvents(PRO_SIGNALS, plan.load, { resync: false });

  const includes = planIncludes(formatNaira(CURRENT_FEE_POLICY.minTipMinor));
  const tiles = planTiles({
    onPro: plan.onPro,
    priceMinor: plan.price?.amountMinor ?? null,
    oldPriceMinor: plan.price?.oldAmountMinor ?? null,
    paidUntil:
      plan.grace || plan.inStore?.renews
        ? null
        : (pro?.next?.endsAt ?? pro?.current?.endsAt ?? null),
    canBuy: plan.canBuy,
    billingOn: pro ? pro.billingOn : null,
    paidMonth: plan.paidMonth,
    following: plan.following,
    openPending: plan.open !== null,
    renewOn: plan.renewOn || plan.inStore !== null,
    nextPaid: Boolean(pro?.next),
    fees: plan.planFeeRead,
  });
  const notices = planNotices({
    hasPlan: pro !== null,
    loadFailed: plan.loadFailed,
    followed: plan.followed,
    graceEndsAt: plan.grace && pro?.current ? pro.current.graceEndsAt : null,
    openPending: plan.openHref !== null,
    renewOff: plan.renewOff,
    renewOn: plan.renewOn,
  });
  const feesFailed = plan.planFeeRead.state === 'failed';
  const { inStore } = plan;

  return (
    <Card className="settings-section">
      <h3>Your plan</h3>
      {notices.length > 0 && (
        <div className="dp-banners dpst-plan-notices">
          {notices.map((id) => (
            <PlanBanner key={id} id={id} plan={plan} />
          ))}
        </div>
      )}
      {plan.retrying && (
        <Banner icon="info" title="Your last payment didn’t go through">
          {plan.retrying}
        </Banner>
      )}
      <div className="dpst-plans2" aria-busy={!pro && !plan.loadFailed}>
        {tiles.map((tile) => (
          <div
            key={tile.id}
            id={tile.id === 'pro' ? 'pro' : undefined}
            className={`dpst-planx${tile.current ? ' is-current' : ''}`}
          >
            <b>
              {tile.id === 'free' ? 'Free' : 'Pro'}
              {tile.priceDrop && (
                <span className="dpst-planx-drop">Price drop</span>
              )}
            </b>
            {tile.priceMinor !== null && (
              <div className="dpst-planx-pr">
                <Money minor={tile.priceMinor} />
                {tile.oldPriceMinor !== null && (
                  <del>
                    <Money minor={tile.oldPriceMinor} />
                  </del>
                )}
              </div>
            )}
            <span className="dpst-planx-fee">
              {tile.id === 'pro' && tile.priceMinor !== null && 'a month'}
              {tile.id === 'pro' &&
                tile.priceMinor !== null &&
                (tile.feePercent !== null || feesFailed) &&
                ' · '}
              {tile.feePercent !== null
                ? `${tile.feePercent}% of each tip`
                : feesFailed && 'a share of each tip'}
            </span>
            <ul>
              {includes[tile.id].map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
            {tile.current && (
              <span className="dpst-planx-tag">
                Current plan
                {tile.until ? ` · until ${dateOf(tile.until)}` : ''}
              </span>
            )}
            {tile.id === 'pro' && tile.current && (
              <>
                {inStore && (
                  <p className="dpst-planx-note">{storeWords(inStore)}</p>
                )}
                {pro?.source === 'staff' && (
                  <p className="dpst-planx-note">
                    Turned on by the TipMe team.
                  </p>
                )}
                {pro?.next && (
                  <p className="dpst-planx-note">
                    Next month is paid: Pro until {dateOf(pro.next.endsAt)}.
                  </p>
                )}
                {tile.movesToFree && (
                  <p className="dpst-planx-note dpst-planx-tofree">
                    You’ll move to Free on {dateOf(tile.movesToFree)}.
                  </p>
                )}
                {plan.renewOn && (
                  <div className="dpst-planx-renew">
                    <p className="dpst-planx-note">
                      {pro?.autoRenew.refused
                        ? RENEWAL_REFUSED
                        : 'Renews automatically on your saved card.'}
                    </p>
                    <button
                      type="button"
                      className="dpst-pill"
                      aria-busy={plan.busy}
                      disabled={plan.busy}
                      onClick={() => void plan.stopRenewing()}
                    >
                      Turn off auto-renew
                    </button>
                  </div>
                )}
              </>
            )}
            {tile.action === 'buy' || tile.action === 'next' ? (
              <BuyPro plan={plan} next={tile.action === 'next'} />
            ) : tile.action === 'ask' ? (
              <div className="dpst-planx-buy">
                <a className="dpst-pill dpst-planx-go" href={ASK_FOR_PRO}>
                  Ask for Pro
                </a>
                <p className="dpst-planx-note">
                  Pro is coming soon to buy. Until then, the TipMe team can turn
                  Pro on for your page.
                </p>
              </div>
            ) : null}
          </div>
        ))}
      </div>
      <p className="tm-hint">
        {/* A plain link, as today's: the @header/@footer slot catch-alls make this rule read every URL as a page. */}
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
        <a href="/pro">More about Pro</a>
      </p>
    </Card>
  );
}

/**
 * The reference's Business card: only while TipMe for businesses answers (the roles read is null
 * while it is off), with the Business price the server sends and today's business links. Its words
 * are the dashboard's business band's.
 */
function BusinessCard() {
  const [roles, setRoles] = useState<MyBusinessRoles | null>(null);
  const [priceMinor, setPriceMinor] = useState<string | null>(null);
  const [oldMinor, setOldMinor] = useState<string | null>(null);
  useEffect(() => {
    let current = true;
    void loadBusinessRoles().then((read) => {
      if (current) setRoles(read);
    });
    void businessProPrice().then((result) => {
      if (current && result.ok) {
        setPriceMinor(result.data.amountMinor);
        setOldMinor(result.data.oldAmountMinor ?? null);
      }
    });
    return () => {
      current = false;
    };
  }, []);
  const action = businessCardAction(roles);
  if (!action) return null;
  // The stored old price, struck only while above the live one (the Home band reads the same).
  const was = struckOldPrice(priceMinor, oldMinor);
  return (
    <Card className="settings-section">
      <h3>Business</h3>
      <p className="tm-hint">One QR for each place. Tips reach your staff.</p>
      {priceMinor !== null && (
        <p className="dpst-bizprice">
          <b>
            <Money minor={priceMinor} />
          </b>{' '}
          {was !== null && (
            <>
              <del>
                <Money minor={was} />
              </del>{' '}
            </>
          )}
          <span>a month</span>
        </p>
      )}
      <div>
        {action === 'apply' ? (
          <Link
            className="dpst-pill dpst-pill-k"
            href="/dashboard/business/apply"
          >
            Add your business
          </Link>
        ) : (
          <Link className="dpst-pill dpst-pill-k" href="/dashboard/business">
            Open your business
          </Link>
        )}
      </div>
    </Card>
  );
}

/** Plan, as the reference's: the Free and Pro tiles (with everything the old Pro card did), then Business. */
export function PosterPlan() {
  return (
    <SettingsChapter id="plan">
      <PlanTiles />
      <BusinessCard />
    </SettingsChapter>
  );
}
