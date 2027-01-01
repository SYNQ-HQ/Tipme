'use client';
import { useCallback, useState } from 'react';
import type { BusinessDetail } from '@tipme/contracts';
import { useBusinessPlan } from '@/components/dashboard-poster/business/use-business-plan';
import { useOnline } from '@/components/use-online';
import { ASK_FOR_BUSINESS_PRO } from '@/lib/business/pro-api';
import { planView, thanksLine, type PlanSlip } from '@/lib/business/pro-plan';
import { longDateOf } from '@/lib/lagos-time';
import { unfinishedCheckout } from '@/lib/pro-buy';
import { freeLine } from '@/lib/redesign-business';
import { NavIcon } from '@/components/dashboard-poster/nav-icons';
import { Ask } from './business-parts';
import { Bone, LoadFailedCard } from './parts';
import { Price } from './pro-pay';
import { Main, Problem, SetSheet, Switch, Words } from './settings-parts';

/**
 * Business → Plan's reads and requests (useBusinessPlan(), today's own) with what they say in this
 * design. Held above the parts, so the notice at the top and the Plan part never disagree.
 */
export function usePlan(business: BusinessDetail, refresh: () => void) {
  const model = useBusinessPlan(business.id, business.you.role !== 'owner');
  const online = useOnline();
  const { pro, thanked: seen } = model;
  const resumeHref = pro ? unfinishedCheckout(pro.openPurchase) : null;
  const view = pro
    ? planView({
        name: business.name,
        role: business.you.role,
        status: business.status,
        pro,
        followed: model.followed,
        online,
        resumeHref,
        free: business.freeLimits,
        extras: business.extras === true,
      })
    : null;
  const grace = view?.slips.some((slip) => slip.id === 'grace') ?? false;
  return {
    ...model,
    online,
    view,
    resumeHref,
    state: view?.state ?? null,
    grace,
    /** The last day to pay for the next month, while in those days and nothing is being checked. */
    graceEndsAt:
      grace && !pro?.paymentUnderReview
        ? (pro?.current?.graceEndsAt ?? null)
        : null,
    canBuy: view?.acts.some((act) => act.kind === 'buy') ?? false,
    thanks: model.thanks && pro ? thanksLine(business.name, pro) : null,
    // The new limits show everywhere once the business is read again.
    thanked: useCallback(() => {
      seen();
      refresh();
    }, [seen, refresh]),
  };
}
export type PlanModel = ReturnType<typeof usePlan>;

// Said by the frame, by the card itself, or by the notice above.
const SAID_ELSEWHERE = ['offline', 'grace', 'closed', 'paused', 'unverified'];

export function PlanPart({
  business,
  model,
  staff,
  onBuy,
  say,
}: {
  business: BusinessDetail;
  model: PlanModel;
  /** People on the team; null until read. */
  staff: number | null;
  onBuy: () => void;
  say: (words: string) => void;
}) {
  const [stopping, setStopping] = useState(false);
  const { pro, view, online } = model;
  if (!pro || !view)
    return model.read === 'loading' ? (
      <div role="status" className="dr-panel dr-bones">
        <span className="sr-only">Loading your plan</span>
        <Bone height={32} width="50%" />
        <Bone height={20} />
        <Bone height={120} />
      </div>
    ) : (
      <LoadFailedCard onRetry={async () => model.retry()} />
    );
  const owner = business.you.role === 'owner';
  const onPro = pro.plan === 'pro';
  const free = business.freeLimits;
  const words = view.say.map((part) => part.text).join('');
  const after = onPro ? freeLine(free, staff) : null;
  const paidUntil = pro.next?.endsAt ?? pro.current?.endsAt ?? null;
  const line = !owner
    ? pro.ownerName
      ? `Only the owner, ${pro.ownerName}, can change this.`
      : 'Only an owner can change this.'
    : model.graceEndsAt
      ? `Pay by ${longDateOf(model.graceEndsAt)} to keep it.${after ? ` ${after}` : ''}`
      : onPro
        ? `${words}${after && !pro.autoRenew.on ? ` ${after}` : ''}`
        : pro.lapsedAt
          ? words
          : 'For one place and a small team.';
  const renews = view.acts.some((act) => act.kind === 'stop-renewing');
  const slips = view.slips.filter((slip) => !SAID_ELSEWHERE.includes(slip.id));
  const waiting =
    slips.some((slip) => ['pending', 'gave-up'].includes(slip.id)) ||
    pro.paymentUnderReview;
  // Free's limits, once they are on, are about who takes tips, not who is on the team.
  const usage =
    free?.applies && free.overLimit
      ? [
          {
            label: 'Staff taking tips',
            used: free.memberIds.length,
            limit: free.staffLimit,
          },
          {
            label: 'Places taking tips',
            used: free.locationId ? 1 : 0,
            limit: free.locationLimit,
          },
        ]
      : [
          { label: 'Staff, with invitations', ...pro.usage.staff },
          { label: 'Places', ...pro.usage.locations },
        ];
  return (
    <div className="dr-setcol">
      {slips.map((slip) => (
        <Slip key={slip.id} slip={slip} model={model} />
      ))}
      <section className="dr-card" aria-label="Your plan now">
        <p className="dr-lead">{onPro ? 'Business Pro' : 'Free'}</p>
        <p className="dr-quiet">
          <Words of={line} />
        </p>
        {owner && onPro && (model.canBuy || renews) && (
          <div className="dr-acts">
            {model.canBuy && (
              <button
                type="button"
                className="dr-btn dr-btn--white dr-btn--small"
                disabled={!online}
                onClick={onBuy}
              >
                {view.acts.find((act) => act.kind === 'buy')!.label}
              </button>
            )}
            {renews && (
              <button
                type="button"
                className="dr-btn dr-btn--small"
                disabled={!online}
                onClick={() => setStopping(true)}
              >
                Stop renewing
              </button>
            )}
          </div>
        )}
        <div className="dr-bizuse" data-testid="plan-usage">
          {usage.map(({ label, used, limit }) => (
            <div key={label}>
              <p>
                <span>{label}</span>
                <b>
                  {used} <small>of {limit}</small>
                </b>
              </p>
              <i aria-hidden="true">
                <i
                  style={{ width: `${Math.min(100, (used / limit) * 100)}%` }}
                />
              </i>
              {used > limit && (
                <small>You can’t add more until you renew.</small>
              )}
            </div>
          ))}
        </div>
      </section>
      {owner && !onPro && !waiting && (
        <section className="dr-panel" aria-label="Business Pro">
          <h2>Business Pro</h2>
          {pro.price && (
            <p className="dr-pro__price">
              <Price minor={pro.price.amountMinor} />
              <small> a month</small>
              {view.big.kind === 'price' && view.big.oldAmountMinor && (
                <del>
                  <span className="sr-only">It was </span>
                  <Price minor={view.big.oldAmountMinor} />
                </del>
              )}
            </p>
          )}
          {free?.applies && free.overLimit && (
            <p className="dr-soft">
              Renew and all your staff can take tips again straight away.
            </p>
          )}
          <ul className="dr-bizperks">
            {view.stamps?.map((stamp) => (
              <li key={stamp.title}>
                <NavIcon name="check" />
                <span>
                  {stamp.title}
                  <small>{stamp.line}</small>
                </span>
              </li>
            ))}
          </ul>
          {model.canBuy ? (
            <button
              type="button"
              className="dr-btn dr-btn--purple"
              disabled={!online}
              onClick={onBuy}
            >
              {pro.lapsedAt ? 'Renew Business Pro' : 'Get Business Pro'}
            </button>
          ) : view.acts.some((act) => act.kind === 'ask') ? (
            <a className="dr-btn dr-btn--purple" href={ASK_FOR_BUSINESS_PRO}>
              Ask for Business Pro
            </a>
          ) : (
            <p className="dr-soft">
              {business.status === 'suspended'
                ? 'You can buy it once the business is back on.'
                : `You can buy it once TipMe verifies ${business.name}.`}
            </p>
          )}
        </section>
      )}
      {stopping && (
        <Ask
          title="Stop renewing?"
          words={`${paidUntil ? `You keep Business Pro until ${longDateOf(paidUntil)}. ` : ''}${after ?? 'After that you go back to Free.'}`}
          yes="Stop renewing"
          no="Keep it on"
          onClose={() => setStopping(false)}
          run={async () => {
            if (!(await model.stopRenewing()))
              return 'That didn’t go through. Please try again.';
            setStopping(false);
            say('It won’t renew by itself');
          }}
        />
      )}
    </div>
  );
}

function Slip({ slip, model }: { slip: PlanSlip; model: PlanModel }) {
  return (
    <section
      className="dr-panel"
      role={slip.tone === 'error' ? 'alert' : 'status'}
      data-testid={`plan-${slip.id}`}
    >
      <h2>{slip.title}</h2>
      {slip.body && (
        <p className="dr-soft">
          <Words of={slip.body} />
        </p>
      )}
      {slip.acts.length > 0 && (
        <div className="dr-acts">
          {slip.acts.map(({ kind, label }) =>
            kind === 'continue' && model.resumeHref ? (
              <a
                key={kind}
                className="dr-btn dr-btn--purple"
                href={model.resumeHref}
              >
                {label}
              </a>
            ) : (
              <button
                key={kind}
                type="button"
                className="dr-btn dr-btn--quiet"
                onClick={model.checkAgain}
              >
                {label}
              </button>
            ),
          )}
        </div>
      )}
    </section>
  );
}

/** One month of Business Pro. The payment itself is on the payment page, as today. */
export function BuySheet({
  business,
  model,
  onClose,
}: {
  business: BusinessDetail;
  model: PlanModel;
  onClose: () => void;
}) {
  const [renew, setRenew] = useState(false);
  const { pro, busy, online } = model;
  const price = pro?.price;
  if (!price) return null;
  return (
    <SetSheet title="Business Pro" busy={busy} onClose={onClose}>
      <p className="dr-soft">One month for {business.name}</p>
      <p className="dr-biz__big dr-biz__big--sheet">
        <Price minor={price.amountMinor} />
      </p>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (busy || !online || !model.canBuy) return;
          void model.buy(
            price.amountMinor,
            renew && pro.autoRenew.available.card,
          );
        }}
      >
        {pro.autoRenew.available.card && (
          <Switch
            title="Renew each month"
            small="If you pay by card, it’s charged a day before your month ends. You can stop any time."
            on={renew}
            disabled={busy}
            onChange={setRenew}
          />
        )}
        <Problem text={model.problem} />
        <Main busy={busy} disabled={!online || !model.canBuy}>
          {!online
            ? 'Pay when you’re back online'
            : busy
              ? 'Taking you to payment…'
              : 'Pay with card or bank transfer'}
        </Main>
      </form>
    </SetSheet>
  );
}
