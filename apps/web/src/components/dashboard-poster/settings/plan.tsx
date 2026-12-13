'use client';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import type { MyBusinessRoles, MyPro } from '@tipme/contracts';
import { Card } from '@tipme/ui';
import { ProPlan } from '@/app/dashboard/settings/sections/plan';
import { SettingsChapter } from '@/app/dashboard/settings/sections/section';
import { useRecipient } from '@/components/account/recipient-context';
import { useLiveEvents } from '@/components/live/live-provider';
import { Money } from '@/components/money';
import { businessProPrice } from '@/lib/api-client';
import { loadBusinessRoles } from '@/lib/business/roles-api';
import { dateOf } from '@/lib/lagos-time';
import { businessCardAction, planTiles } from '@/lib/poster-settings';
import { ASK_FOR_PRO, readMyPro } from '@/lib/pro-buy';
import { offersProPurchase } from '@/lib/pro-offer';
import { usePlanFees } from '@/lib/use-plan-fees';

/** The plan reads again when it changes (a purchase confirmed, staff turned Pro on). */
const PRO_SIGNALS = ['pro.changed', 'profile.changed'] as const;

/**
 * What each plan includes, shortened from today's Plan card (sections/plan.tsx) and Make it yours:
 * only what the product does today. The full list stays at "More about Pro".
 */
const INCLUDES = {
  free: [
    'Your own username, link and QR code',
    'The three standard QR looks',
    'Up to 3 links on your page',
    'Three animated covers that play once',
  ],
  pro: [
    'Your own tip amounts',
    'Every animated cover, in any colour',
    'Pro QR designs and print formats',
    'Earnings analytics',
  ],
} as const;

/**
 * The reference's Free and Pro tiles (#/settings/plan .plans2): the current plan black, with
 * today's prices and fees from the server only (/v1/me/pro, /v1/plan-fees). No "was" price: the
 * product has none. Go Pro goes to today's purchase on this page (#pro, the card below).
 */
function PlanTiles() {
  const fees = usePlanFees();
  const { profile } = useRecipient();
  const [pro, setPro] = useState<MyPro | null>(null);
  const load = useCallback(async () => {
    const result = await readMyPro();
    if (result.ok) setPro(result.data);
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- nothing is set before the await
    void load();
  }, [load]);
  useLiveEvents(PRO_SIGNALS, load, { resync: false });

  const tiles = planTiles({
    onPro: (pro?.plan ?? profile.plan) === 'pro',
    priceMinor: pro?.price?.amountMinor ?? null,
    paidUntil: pro?.next?.endsAt ?? pro?.current?.endsAt ?? null,
    canBuy: offersProPurchase(pro),
    billingOn: pro ? pro.billingOn : null,
    fees,
  });

  return (
    <Card className="settings-section">
      <h3>Your plan</h3>
      <div className="dpst-plans2">
        {tiles.map((tile) => (
          <div
            key={tile.id}
            className={`dpst-planx${tile.current ? ' is-current' : ''}`}
          >
            <b>{tile.id === 'free' ? 'Free' : 'Pro'}</b>
            {tile.priceMinor !== null && (
              <div className="dpst-planx-pr">
                <Money minor={tile.priceMinor} />
              </div>
            )}
            <span className="dpst-planx-fee">
              {tile.id === 'pro' && tile.priceMinor !== null && 'a month'}
              {tile.id === 'pro' &&
                tile.priceMinor !== null &&
                tile.feePercent !== null &&
                ' · '}
              {tile.feePercent !== null && `${tile.feePercent}% of each tip`}
            </span>
            <ul>
              {INCLUDES[tile.id].map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
            {tile.current ? (
              <span className="dpst-planx-tag">
                Current plan
                {tile.until ? ` · until ${dateOf(tile.until)}` : ''}
              </span>
            ) : tile.action === 'buy' ? (
              <a className="dpst-pill dpst-pill-p dpst-planx-go" href="#pro">
                Go Pro
              </a>
            ) : tile.action === 'ask' ? (
              <a className="dpst-pill dpst-planx-go" href={ASK_FOR_PRO}>
                Ask for Pro
              </a>
            ) : null}
          </div>
        ))}
      </div>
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
  useEffect(() => {
    let current = true;
    void loadBusinessRoles().then((read) => {
      if (current) setRoles(read);
    });
    void businessProPrice().then((result) => {
      if (current && result.ok) setPriceMinor(result.data.amountMinor);
    });
    return () => {
      current = false;
    };
  }, []);
  const action = businessCardAction(roles);
  if (!action) return null;
  return (
    <Card className="settings-section">
      <h3>Business</h3>
      <p className="tm-hint">One QR for each place. Tips reach your staff.</p>
      {priceMinor !== null && (
        <p className="dpst-bizprice">
          <b>
            <Money minor={priceMinor} />
          </b>{' '}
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

/**
 * Plan, as the reference's: the Free and Pro tiles, then today's Pro card (paying, auto-renew, a
 * payment coming back from the checkout to #plan), then Business.
 */
export function PosterPlan() {
  return (
    <SettingsChapter id="plan">
      <PlanTiles />
      <ProPlan />
      <BusinessCard />
    </SettingsChapter>
  );
}
