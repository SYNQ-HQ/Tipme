import type { CSSProperties } from 'react';
import { DEFAULT_PLAN_FEE_PERCENTS } from '@/lib/fee-share';
import { naira, percentOff, PRICES } from '@/lib/landing/copy';
import { DASHBOARD_HREF } from '@/lib/landing/member';
import { defaultBusinessCta, type BusinessCta } from './business-band';
import { Pill } from './pill';
import { Sticker } from './sticker';
import { WithFees, type FeesInput } from './with-fees';

/**
 * The struck old price with its discount beside it, on one line. Read aloud as "Was ₦5,000,
 * 40% off," then the new price ("Now ₦3,000 a month"); the strike alone is not announced.
 */
function Was({ n, now }: { n: number; now: number }) {
  return (
    <div className="wasrow">
      <del>
        <span className="sr">Was </span>
        {naira(n)}
      </del>
      <span className="off">
        <span className="sr">, </span>
        {`${percentOff(n, now)}% off`}
        <span className="sr">, </span>
      </span>
    </div>
  );
}

function Now({ n }: { n: number }) {
  return (
    <ins>
      <span className="sr">Now </span>
      {naira(n)}
    </ins>
  );
}

const delay = (s: string) => ({ '--d': s }) as CSSProperties;

/** Free, Pro and Business. Prices are display-only (lib/landing/copy.ts). */
export function Pricing({
  businessCta = defaultBusinessCta,
  fees = DEFAULT_PLAN_FEE_PERCENTS,
}: {
  businessCta?: BusinessCta;
  fees?: FeesInput;
}) {
  return (
    <div className="wrap">
      <section
        className="sec"
        id="pricing"
        data-scene="base"
        aria-labelledby="priceH"
      >
        <div className="head">
          <h2 className="h2 rl" id="priceH">
            Simple pricing. Now lower.
          </h2>
          <p className="small rr pricenote">
            We’ve cut the price of Pro and Business. The fee per tip stays the
            same.
          </p>
        </div>
        <div className="plans" id="plans">
          <div className="plan rl" style={delay('0s')}>
            <div className="pname">Free</div>
            <div className="price">
              <ins>{naira(PRICES.free.now)}</ins>
              <span className="per">a month</span>
            </div>
            <div className="fee">
              <WithFees fees={fees}>
                {(f) => `${f.freePercent}% of each tip`}
              </WithFees>
            </div>
            <ul>
              <li>Your own handle, link and QR code</li>
              {/* One text run: the li is a flex box, so an element in it is its own column. */}
              <li>Tips from ₦2,000, in naira, dollars, euros or pounds</li>
              <li>Every tip and note in one place</li>
              <li>Withdraw to your bank</li>
            </ul>
            <Pill href="/sign-up" variant="ink" className="for-guest">
              Start free
            </Pill>
            {/* Signed in (owner, 15 Dec 2026): CSS shows this twin instead (lib/landing/member.ts).
            No prefetch: the dashboard's styles would be preloaded on Home and go unused. */}
            <Pill
              href={DASHBOARD_HREF}
              variant="ink"
              className="for-member"
              prefetch={false}
            >
              Go to your dashboard
            </Pill>
          </div>
          <div className="plan pro rv" style={delay('.12s')}>
            <Sticker
              kind="heart"
              style={{ top: -30, right: 20, '--sr': '-14deg' } as CSSProperties}
            />
            <div className="drop">Price drop</div>
            <div className="pname">Pro · for individuals</div>
            <div className="price">
              <Was n={PRICES.pro.was} now={PRICES.pro.now} />
              <Now n={PRICES.pro.now} />
              <span className="per">a month</span>
            </div>
            <div className="fee">
              <WithFees fees={fees}>
                {(f) => `${f.proPercent}% of each tip`}
              </WithFees>
            </div>
            <ul>
              <li>Set your own minimum tip</li>
              <li>More ways to customise your tip page</li>
              <li>Arrange your page like a link-in-bio</li>
              <li>Lots of QR code styles</li>
              <li>More charts and insights on your tips</li>
              <li>The Pro badge, and new features first</li>
            </ul>
            <Pill href="/pro" variant="purple">
              {/* One string: the pill is a flex box, which trims the space before an element. */}
              {`Go Pro for ${naira(PRICES.pro.now)}`}
            </Pill>
          </div>
          <div className="plan bz rr" style={delay('.24s')}>
            <div className="drop">Price drop</div>
            <div className="pname">Business</div>
            <div className="price">
              <Was n={PRICES.business.was} now={PRICES.business.now} />
              <Now n={PRICES.business.now} />
              <span className="per">a month</span>
            </div>
            <div className="fee">
              For restaurants, salons, hotels and venues
            </div>
            <ul>
              <li>Branches and locations</li>
              <li>One QR code for each place</li>
              <li>A tip page for every staff member</li>
              <li>Split tips across staff</li>
              <li>Printed QR codes</li>
            </ul>
            {businessCta('Start with your business')}
          </div>
        </div>
        <div className="swipe" aria-hidden="true">
          Swipe to compare plans →
        </div>
      </section>
    </div>
  );
}
