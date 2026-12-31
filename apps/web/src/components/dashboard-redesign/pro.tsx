'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState } from 'react';
import { STUDIO_FREE_STYLES, STUDIO_STYLE_IDS } from '@tipme/contracts';
import { useProPlan } from '@/app/dashboard/settings/sections/plan';
import { useStudioOn } from '@/components/dashboard-poster/lower/use-studio-on';
import { NavIcon } from '@/components/dashboard-poster/nav-icons';
import { useLiveEvents } from '@/components/live/live-provider';
import { useOnline } from '@/components/use-online';
import { PRO } from '@/lib/dashboard-nav';
import { formatNaira } from '@/lib/demo-amount';
import { dateOf } from '@/lib/lagos-time';
import { ASK_FOR_PRO, PLAN_HREF } from '@/lib/pro-buy';
import {
  IF_YOU_STOP,
  IF_YOU_STOP_SHORT,
  keptOf,
  onProWords,
  paysForItselfMinor,
  payWords,
  PRO_LIST,
  PRO_TICKS,
  worthOf,
  type Worth,
} from '@/lib/redesign-pro';
import { Heart } from './heart';
import { MonthRow } from './look-back';
import { Bone, GoRow, Money } from './parts';
import { canPay, PlanNotices, type Plan } from './pro-notices';
import { PaySheet, Price } from './pro-pay';

const PRO_SIGNALS = ['pro.changed', 'profile.changed'] as const;
/** The tip the two rates are shown on. */
// Not ₦5,000: that is what Pro costs, and the page must never look like it holds a typed-in price.
const SAMPLE_TIP_MINOR = 1_000_000;

/**
 * The redesigned Pro page (approved on the review board, 24 Dec 2026): what Pro costs and gives, when
 * it pays for itself, and paying for it. Drawing only: the plan and the payments are useProPlan()'s,
 * the hook Settings uses, and no price, rate or saving is written here.
 */
export function RedesignPro() {
  // Next keeps a page you left hidden in the document: draw nothing behind another screen.
  return usePathname() === PRO ? <ProPage /> : null;
}

function ProPage() {
  const plan = useProPlan();
  const online = useOnline();
  const [paying, setPaying] = useState(false);
  const studioOn = useStudioOn(plan.pro?.plan);
  useLiveEvents(PRO_SIGNALS, plan.load, { resync: false });
  const { pro, price, onPro } = plan;

  if (!pro && !plan.loadFailed)
    return (
      <>
        <Title />
        <div className="dr-two" role="status">
          <span className="sr-only">Loading Pro</span>
          <div className="dr-panel dr-bones">
            <Bone height={26} width="40%" />
            <Bone height={56} width="70%" />
            <Bone height={90} />
            <Bone height={56} />
          </div>
          <div className="dr-card dr-bones">
            <Bone height={22} width="50%" />
            <Bone height={120} />
          </div>
        </div>
      </>
    );

  const rates =
    plan.planFeeRead.state === 'read' ? plan.planFeeRead.fees : null;
  const pay = canPay(plan) ? () => setPaying(true) : undefined;
  // Joined just now, from the server's own reading of the payment: the one place the heart is glad here.
  const joined = plan.followed?.kind === 'paid' && onPro && !pro?.next;
  const even =
    price && rates ? paysForItselfMinor(price.amountMinor, rates) : null;
  // Only while suggestions are on (pro_suggestions): what Pro does first, then their own numbers.
  const worth = (!onPro && pro?.worth) || null;
  const said = worth && price ? worthOf(worth, price.amountMinor, rates) : null;

  return (
    <>
      <Title />
      {joined && (
        <section className="dr-won" role="status">
          <Heart mood="glad" />
          <span>
            <h2>You’re on Pro</h2>
            <p>
              {pro?.current && `Until ${dateOf(pro.current.endsAt)}. `}
              {rates &&
                `From now, you keep ${100 - rates.proPercent}% of every tip.`}
            </p>
            {studioOn && (
              <Link
                className="dr-btn dr-btn--black dr-btn--small"
                href="/dashboard/studio"
              >
                Design my page
              </Link>
            )}
          </span>
        </section>
      )}
      <PlanNotices plan={plan} onPay={pay} welcomed={joined} />
      <div className="dr-two">
        <section className="dr-panel dr-pro">
          {!pro ? (
            <div role="alert">
              <h2>We couldn’t load your plan</h2>
              <p className="dr-soft">Nothing about it has changed.</p>
              <button
                type="button"
                className="dr-btn dr-btn--black"
                onClick={() => void plan.load()}
              >
                Try again
              </button>
            </div>
          ) : onPro ? (
            <Mine plan={plan} online={online} onPay={pay} />
          ) : (
            <Offer plan={plan} online={online} onPay={pay} />
          )}
        </section>
        <div className="dr-col">
          {onPro ? (
            <UseIt studioOn={studioOn} />
          ) : (
            <>
              {said ? (
                <WorthIt said={said} />
              ) : (
                even !== null &&
                price && (
                  <section className="dr-card">
                    <div className="dr-card__top">
                      <h2>When Pro pays for itself</h2>
                    </div>
                    <p className="dr-lead">
                      <Price minor={even.toString()} /> in tips a month
                    </p>
                    <p className="dr-quiet">
                      Above that, the lower fee saves you more than{' '}
                      <Price minor={price.amountMinor} />. Below it, you’re
                      paying for what’s in the list.
                    </p>
                  </section>
                )
              )}
              <section className="dr-card">
                <div className="dr-card__top">
                  <h2>If you stop</h2>
                </div>
                <p className="dr-quiet">
                  {worth ? IF_YOU_STOP_SHORT : IF_YOU_STOP}
                </p>
              </section>
            </>
          )}
        </div>
      </div>
      <h2 className="dr-pro__h">What’s in Pro</h2>
      <div className="dr-pro__list">
        {PRO_LIST.map((group) => (
          <section key={group.title} className="dr-card">
            <div className="dr-card__top">
              <h3>{group.title}</h3>
            </div>
            <ul>
              {group.items.map((item) => (
                <li key={item.name} className="dr-row">
                  <span className="dr-row__words">
                    <b>{item.name}</b>
                    <small>{item.detail}</small>
                  </span>
                  {item.coming && (
                    <span className="dr-tag dr-tag--plain">Coming</span>
                  )}
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
      {paying && (
        <PaySheet
          plan={plan}
          online={online}
          onClose={() => {
            setPaying(false);
            plan.clearProblem();
          }}
        />
      )}
    </>
  );
}

const Title = () => (
  <div className="dr-title">
    <h1>TipMe Pro</h1>
  </div>
);

/** Whether it is worth it for them, from what they were tipped (board batch 42). Never a promise. */
function WorthIt({ said }: { said: Worth }) {
  return (
    <section className="dr-card dr-worth">
      <div className="dr-card__top">
        <h2>
          {said.kind === 'saved'
            ? 'Pro would have saved you'
            : 'Is it worth it for you?'}
        </h2>
      </div>
      {said.kind === 'saved' ? (
        <>
          <p className="dr-lead">
            <Money minor={said.savedMinor} /> last month
          </p>
          <p className="dr-quiet">
            You got <Money minor={said.tipsMinor} /> in tips. That’s after
            paying <Price minor={said.priceMinor} /> for Pro.
          </p>
        </>
      ) : (
        <>
          <p className="dr-lead">Free is enough for now</p>
          <p className="dr-quiet">
            You got <Money minor={said.tipsMinor} /> in tips in the last 30
            days. The lower fee only pays for Pro above{' '}
            <Price minor={said.evenMinor} />. Below that, get it for what it
            does.
          </p>
        </>
      )}
    </section>
  );
}

/** On Free: the price, what is kept of the same tip on each plan, and buying it. */
function Offer({
  plan,
  online,
  onPay,
}: {
  plan: Plan;
  online: boolean;
  onPay?: () => void;
}) {
  const { price, pro, planFeeRead } = plan;
  const rates = planFeeRead.state === 'read' ? planFeeRead.fees : null;
  const saved = pro?.savings?.amountMinor;
  // With suggestions on, what Pro does leads, and their own sums are in the card beside this.
  const does = Boolean(pro?.worth);
  return (
    <>
      <h2>{does ? 'Do more with your page' : 'Keep more of every tip'}</h2>
      {price ? (
        <p className="dr-pro__price">
          <Price minor={price.amountMinor} /> <small>a month</small>
          {price.oldAmountMinor && (
            <del>
              <span className="sr-only">It was </span>
              <Price minor={price.oldAmountMinor} />
            </del>
          )}
        </p>
      ) : (
        <p className="dr-pro__price">Price coming soon</p>
      )}
      {does && (
        <ul className="dr-ticks">
          {PRO_TICKS.map((tick) => (
            <li key={tick}>
              <NavIcon name="check" />
              {tick}
            </li>
          ))}
        </ul>
      )}
      {rates && (
        <>
          {!does && (
            <dl className="dr-keep">
              <Kept plan="Free" percent={rates.freePercent} />
              <Kept plan="Pro" percent={rates.proPercent} />
            </dl>
          )}
          <p className="dr-soft">
            TipMe keeps {rates.proPercent}% of each tip, not {rates.freePercent}
            %.
            {!does && saved && BigInt(saved) > BigInt(0) && (
              <>
                {' '}
                On Pro you’d have kept <Money minor={saved} /> more in the last
                12 weeks.
              </>
            )}
          </p>
        </>
      )}
      {onPay ? (
        <>
          <button
            type="button"
            className="dr-btn dr-btn--purple dr-btn--full"
            disabled={!online}
            onClick={onPay}
          >
            {online ? 'Get Pro' : 'Get Pro when you’re back online'}
          </button>
          <p className="dr-fine">
            One month at a time. It doesn’t renew unless you turn that on.
          </p>
        </>
      ) : (
        !plan.canBuy && (
          <>
            <a
              className="dr-btn dr-btn--purple dr-btn--full"
              href={ASK_FOR_PRO}
            >
              Ask for Pro
            </a>
            <p className="dr-fine">
              Pro isn’t open to buy yet. The TipMe team can turn it on for your
              page.
            </p>
          </>
        )
      )}
    </>
  );
}

function Kept({ plan, percent }: { plan: 'Free' | 'Pro'; percent: number }) {
  return (
    <div data-on={plan === 'Pro' || undefined}>
      <dt>
        On a <Price minor={String(SAMPLE_TIP_MINOR)} /> tip, {plan}
      </dt>
      <dd>
        <Price minor={keptOf(SAMPLE_TIP_MINOR, percent).toString()} />
      </dd>
    </div>
  );
}

/** On Pro: until when, what it kept, and the next month. */
function Mine({
  plan,
  online,
  onPay,
}: {
  plan: Plan;
  online: boolean;
  onPay?: () => void;
}) {
  const { pro, price, grace } = plan;
  if (!pro) return null;
  const words = onProWords(pro, {
    grace,
    price: price && formatNaira(price.amountMinor),
  });
  const saved = pro.savings?.amountMinor;
  return (
    <>
      <h2>{words.title}</h2>
      {words.body && <p className="dr-soft">{words.body}</p>}
      {saved && BigInt(saved) > BigInt(0) && (
        <dl className="dr-keep dr-keep--one">
          <div data-on>
            <dt>Pro kept you, in the last 12 weeks</dt>
            <dd>
              <Money minor={saved} />
            </dd>
          </div>
        </dl>
      )}
      {onPay && (
        <button
          type="button"
          className="dr-btn dr-btn--purple dr-btn--full"
          disabled={!online}
          onClick={onPay}
        >
          {online ? payWords(true, grace) : 'Pay when you’re back online'}
        </button>
      )}
      <Link className="dr-btn dr-btn--quiet dr-btn--full" href={PLAN_HREF}>
        See my plan
      </Link>
    </>
  );
}

/** Where what they pay for is used. */
function UseIt({ studioOn }: { studioOn: boolean }) {
  const more = STUDIO_STYLE_IDS.length - STUDIO_FREE_STYLES.length;
  return (
    <section className="dr-card">
      <div className="dr-card__top">
        <h2>Use what you’re paying for</h2>
      </div>
      {studioOn && (
        <GoRow
          title="Design my page"
          small={`${more} more styles and every cover`}
          href="/dashboard/studio"
        />
      )}
      <GoRow title="My QR" small="30 more designs" href="/dashboard/qr" />
      <MonthRow />
      <GoRow
        title="Tip amounts"
        small="Set your own"
        href="/dashboard/settings#tip-amounts"
      />
    </section>
  );
}
