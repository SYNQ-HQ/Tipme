'use client';
import Link from 'next/link';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type {
  BusinessFreeLimits,
  BusinessStatus,
  ManagerRole,
} from '@tipme/contracts';
import { usePageScene } from '@/app/dashboard/page-scene';
import { useOnline } from '@/components/use-online';
import { ASK_FOR_BUSINESS_PRO, businessHref } from '@/lib/business/pro-api';
import {
  PLAN_MISSING,
  planView,
  thanksLine,
  type PlanAct,
} from '@/lib/business/pro-plan';
import { readDashboardLite } from '@/lib/dashboard-lite';
import { naira } from '@/lib/money';
import { unfinishedCheckout } from '@/lib/pro-buy';
import { Chip } from '../chip';
import { buzz, reducedMotion } from '../effects';
import { GiantMoney } from '../giant-money';
import { NavIcon } from '../nav-icons';
import { Pill } from '../pill';
import { PosterSticker } from '../poster-sticker';
import { useSheetHistory } from '../pro/use-sheet-history';
import { burst } from '../withdraw/burst';
import { PosterToast } from '../withdraw/toast';
import { PlanSheet } from './plan-sheet';
import { BusinessSlip } from './slip';
import { useBusinessPlan } from './use-business-plan';

// Business → Plan (board BP1, approved 22 Dec 2026): the poster Pro's screen for a business, on the
// purple scene, at /dashboard/business#plan, where the checkout returns. Presentation only: what it
// says is lib/business/pro-plan.ts, what it reads is useBusinessPlan().

/** The purple page: the way back to the business, the heart, the chip, then the state's own parts. */
function Poster({
  business,
  children,
  below,
}: {
  /** Null until the business is known, or when it isn't theirs. */
  business: { businessId: string; name: string } | null;
  children: ReactNode;
  below?: ReactNode;
}) {
  usePageScene('purple');
  // It takes the business home's place, so it opens at its own top, not where the home was scrolled.
  // The link that opened it is gone with the home: reading carries on from the heading.
  useEffect(() => {
    window.scrollTo(0, 0);
    document.getElementById('dpbz-hi')?.focus({ preventScroll: true });
  }, []);
  return (
    <div className="dp dppro dpbz">
      <section className="dppro-hd" aria-labelledby="dpbz-hi">
        <PosterSticker
          kind="heart"
          style={
            { top: '6%', right: '5%', '--sr': '14deg' } as React.CSSProperties
          }
        />
        <Link
          className="dpbz-back"
          href={
            business ? businessHref(business.businessId) : '/dashboard/business'
          }
        >
          <NavIcon name="chev" />
          <span>{business?.name ?? 'Business'}</span>
        </Link>
        <div className="dp-rl">
          <Chip>Business Pro</Chip>
        </div>
        {children}
      </section>
      {below}
    </div>
  );
}

function Heading({ children }: { children: ReactNode }) {
  return (
    <h1 id="dpbz-hi" className="dp-hi" tabIndex={-1}>
      {children}
    </h1>
  );
}

/** Loading (board BP1.11): light tints in the page's own shape, a faint band of light over them. */
function LoadingBody() {
  return (
    <>
      <Heading>Business Pro</Heading>
      <div className="dpbz-ld" role="status" data-testid="plan-loading">
        <span className="dp-sr">Loading your plan</span>
        <i className="dpbz-ld-big" />
        <i className="dpbz-ld-l1" />
        <i className="dpbz-ld-l2" />
        <i className="dpbz-ld-pill" />
        <div className="dpbz-ld-two">
          <i />
          <i />
        </div>
      </div>
    </>
  );
}

/** Before the person's businesses have loaded. */
export function BusinessPlanLoading() {
  return (
    <Poster business={null}>
      <LoadingBody />
    </Poster>
  );
}

/** The link names a business this person can't open: never another one's plan in its place. */
export function BusinessPlanMissing() {
  return (
    <Poster business={null}>
      <Heading>{PLAN_MISSING.title}</Heading>
      <p className="dp-say">{PLAN_MISSING.body}</p>
      <div className="dp-acts">
        <Pill tone="white" href="/dashboard/business">
          {PLAN_MISSING.act}
        </Pill>
      </div>
    </Poster>
  );
}

export function BusinessPlanScreen({
  business,
  off,
  onChanged,
}: {
  business: {
    businessId: string;
    name: string;
    role: ManagerRole;
    status: BusinessStatus;
    freeLimits?: BusinessFreeLimits;
  };
  /** Shown instead while Business Pro is switched off: the business home. */
  off: ReactNode;
  /** The plan changed here: the business's detail is read again. */
  onChanged: () => void;
}) {
  const { businessId, name, role, status } = business;
  const model = useBusinessPlan(businessId, role !== 'owner');
  const online = useOnline();
  const [renew, setRenew] = useState(false);
  const { clearProblem } = model;
  const { sheet, openSheet, closeSheet } = useSheetHistory(
    useCallback(() => {
      clearProblem();
      setRenew(false);
    }, [clearProblem]),
  );
  const canvas = useRef<HTMLCanvasElement>(null);
  const [said, say] = useState<string | null>(null);

  // The moment, and the rest of the page's new limits: only once the API says it is on.
  const { thanks } = model;
  const changed = useRef(onChanged);
  useEffect(() => {
    changed.current = onChanged;
  });
  useEffect(() => {
    if (!thanks) return;
    changed.current();
    buzz([14, 40, 22]);
    if (!reducedMotion() && !readDashboardLite(window) && canvas.current)
      burst(canvas.current);
  }, [thanks]);

  const { pro } = model;
  if (model.read === 'off') return <>{off}</>;
  if (!pro)
    return (
      <Poster business={business}>
        {model.read === 'failed' ? (
          <>
            <Heading>We couldn’t load your plan.</Heading>
            <p className="dp-say" role="alert">
              Nothing has changed. <em>Please try again.</em>
            </p>
            <div className="dp-acts">
              <Pill tone="white" onClick={model.retry}>
                Try again
              </Pill>
            </div>
          </>
        ) : (
          <LoadingBody />
        )}
      </Poster>
    );

  const resumeHref = unfinishedCheckout(pro.openPurchase);
  const view = planView({
    name,
    role,
    status,
    pro,
    followed: model.followed,
    online,
    resumeHref,
    free: business.freeLimits,
  });
  const buyAct = view.acts.find((act) => act.kind === 'buy');
  const stopRenewing = async () =>
    say(
      (await model.stopRenewing())
        ? 'Auto-renew is off'
        : 'We couldn’t turn auto-renew off. Please try again.',
    );
  const pill = (act: PlanAct) => {
    if (act.kind === 'staff' || act.kind === 'ask')
      return (
        <Pill
          key={act.kind}
          tone={act.tone}
          href={
            act.kind === 'staff'
              ? `${businessHref(businessId)}#people`
              : ASK_FOR_BUSINESS_PRO
          }
        >
          {act.label}
        </Pill>
      );
    return (
      <Pill
        key={act.kind}
        tone={act.tone}
        onClick={act.kind === 'buy' ? openSheet : () => void stopRenewing()}
        disabled={act.disabled || model.busy}
        reason={act.disabled ? 'You’re offline' : undefined}
      >
        {act.label}
      </Pill>
    );
  };

  return (
    <Poster
      business={business}
      below={
        <>
          {view.slips.map((slip) => (
            <BusinessSlip
              key={slip.id}
              tone={slip.tone}
              title={slip.title}
              testId={`plan-${slip.id}`}
              actions={slip.acts.map(({ kind, label }) =>
                kind === 'continue' && resumeHref
                  ? { label, href: resumeHref }
                  : { label, onClick: model.checkAgain },
              )}
            >
              {slip.body}
            </BusinessSlip>
          ))}
          {view.stamps && (
            <ul
              className="dppro-stamps"
              aria-label="What Business Pro gives you"
            >
              {view.stamps.map((stamp, i) => (
                <li
                  key={stamp.title}
                  className={`dppro-stamp${i % 2 ? ' dppro-stamp-w' : ''}`}
                  style={
                    {
                      '--r': `${[-2.5, 2, -1.5][i % 3]}deg`,
                    } as React.CSSProperties
                  }
                >
                  <span>{stamp.label}</span>
                  <b>{stamp.title}</b>
                  <small>{stamp.line}</small>
                </li>
              ))}
            </ul>
          )}
          <div className="dpbz-use" data-testid="plan-usage">
            {view.usage.map(({ label, used, limit, note }) => (
              <section key={label} className="dp-card" aria-label={label}>
                <h2>{label}</h2>
                <p className="dpbz-use-n dp-num">
                  {used} <small>of {limit}</small>
                </p>
                <div className="dpbz-bar" aria-hidden="true">
                  <i
                    style={{
                      width: `${Math.min(100, Math.round((used / limit) * 100))}%`,
                    }}
                  />
                </div>
                {note && <p className="dpbz-use-note">{note}</p>}
              </section>
            ))}
          </div>
          {pro.price && role === 'owner' && (
            <PlanSheet
              open={sheet}
              onClose={closeSheet}
              title={buyAct?.label ?? 'Get Business Pro'}
              businessName={name}
              amountMinor={pro.price.amountMinor}
              renewOffered={pro.autoRenew.available.card}
              renew={renew}
              onRenew={setRenew}
              busy={model.busy}
              online={online}
              problem={model.problem}
              onPay={() =>
                void model.buy(
                  pro.price!.amountMinor,
                  pro.autoRenew.available.card && renew,
                )
              }
            />
          )}
          <canvas ref={canvas} className="dppro-burst" aria-hidden="true" />
          {(said || thanks) && (
            <PosterToast
              text={said ?? thanksLine(name, pro)}
              onDone={() => {
                say(null);
                model.thanked();
              }}
            />
          )}
        </>
      }
    >
      <Heading>{view.hi}</Heading>
      {view.big.kind === 'price' && (
        <div className="dppro-price" data-testid="plan-price">
          <GiantMoney minor={view.big.amountMinor} />
          <span className="dppro-unit">a month</span>
          {view.big.oldAmountMinor && (
            <s className="dpbz-was">
              <span className="dp-sr">Was </span>
              {naira(view.big.oldAmountMinor)}
            </s>
          )}
        </div>
      )}
      {view.big.kind === 'word' && (
        <p className="dpbz-word" data-testid="plan-word">
          {view.big.text}
        </p>
      )}
      {view.big.kind === 'soon' && (
        <p className="dppro-soon">Price coming soon</p>
      )}
      {view.say.length > 0 && (
        <p className="dp-say" data-testid="plan-sentence">
          {view.say.map((part) =>
            part.em ? <em key={part.text}>{part.text}</em> : part.text,
          )}
        </p>
      )}
      {view.acts.length > 0 && (
        <div className="dp-acts">{view.acts.map(pill)}</div>
      )}
    </Poster>
  );
}
