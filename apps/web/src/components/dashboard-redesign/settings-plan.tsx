'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import type { MyBusinessRoles } from '@tipme/contracts';
import { PRO_GRACE_DAYS } from '@tipme/domain';
import { useOnline } from '@/components/use-online';
import { businessProPrice } from '@/lib/api-client';
import { loadBusinessRoles } from '@/lib/business/roles-api';
import { PRO } from '@/lib/dashboard-nav';
import { formatNaira } from '@/lib/demo-amount';
import { dateOf } from '@/lib/lagos-time';
import { businessCardAction, struckOldPrice } from '@/lib/poster-settings';
import { ASK_FOR_PRO } from '@/lib/pro-buy';
import { chargedOn, keptOf, onProWords, payWords } from '@/lib/redesign-pro';
import { onFreeAgain, sideBySide } from '@/lib/redesign-settings';
import { STANDARD_TIP_AMOUNTS } from '@/lib/tip-amounts';
import { Bone, Pair } from './parts';
import { canPay, inHand, PlanNotices, type Plan } from './pro-notices';
import { PaySheet, Price } from './pro-pay';
import { Main, Quiet, SetRow, SetSheet, Words } from './settings-parts';

// Not ₦5,000: that is what Pro costs, and the page must never look like it holds a typed-in price.
const SAMPLE_TIP_MINOR = 1_000_000;
const amounts = new Intl.ListFormat('en-GB').format(
  STANDARD_TIP_AMOUNTS.presetsMinor.map((minor) => formatNaira(minor)),
);

/** The plan now, what the other one has, and a business. Every request is useProPlan()'s. */
export function SettingsPlan({ plan }: { plan: Plan }) {
  const [open, setOpen] = useState<'pay' | 'stop' | 'free' | null>(null);
  const online = useOnline();
  const { pro, price } = plan;
  const rates =
    plan.planFeeRead.state === 'read' ? plan.planFeeRead.fees : null;
  const pay = canPay(plan) ? () => setOpen('pay') : undefined;
  const close = () => {
    setOpen(null);
    plan.clearProblem();
  };
  if (!pro)
    return plan.loadFailed ? (
      <div className="dr-panel" role="alert">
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
    ) : (
      <div className="dr-panel dr-bones" role="status">
        <span className="sr-only">Loading your plan</span>
        <Bone height={26} width="50%" />
        <Bone height={48} />
        <Bone height={56} />
      </div>
    );
  const words = onProWords(pro, {
    grace: plan.grace,
    price: price && formatNaira(price.amountMinor),
  });
  const month = pro.current;
  const sides = sideBySide({
    price: price && formatNaira(price.amountMinor),
    rates,
    kept: rates && {
      label: `You keep, on ${formatNaira(SAMPLE_TIP_MINOR)}`,
      free: formatNaira(keptOf(SAMPLE_TIP_MINOR, rates.freePercent)),
      pro: formatNaira(keptOf(SAMPLE_TIP_MINOR, rates.proPercent)),
    },
  });
  const changes = onFreeAgain({ rates, amounts });
  return (
    <>
      <PlanNotices plan={plan} onPay={pay} graceSaid />
      <div className="dr-two">
        <div className="dr-panel">
          {plan.onPro ? (
            <>
              <h2>{words.title}</h2>
              {words.body && <p className="dr-soft">{words.body}</p>}
              {plan.renewOn && (
                <Quiet onClick={() => setOpen('stop')}>
                  Turn off auto-renew
                </Quiet>
              )}
              {pay && (
                <button
                  type="button"
                  className="dr-btn dr-btn--purple dr-btn--full"
                  disabled={!online}
                  onClick={pay}
                >
                  {online
                    ? payWords(true, plan.grace)
                    : 'Pay when you’re back online'}
                </button>
              )}
              {month && pro.source !== 'staff' && (
                <div className="dr-setlist dr-setlist--after">
                  <SetRow
                    title="Go back to Free"
                    now="You keep Pro until the day you’ve paid for"
                    onClick={() => setOpen('free')}
                  />
                </div>
              )}
            </>
          ) : (
            <>
              <h2>You’re on Free</h2>
              <p className="dr-soft">
                {rates && `TipMe keeps ${rates.freePercent}% of each tip. `}
                There’s nothing to pay each month.
              </p>
              {inHand(plan) ? null : plan.canBuy ? (
                <Link className="dr-btn dr-btn--purple dr-btn--full" href={PRO}>
                  See what Pro gives
                </Link>
              ) : (
                <>
                  <p className="dr-soft">
                    Pro isn’t open to buy yet. The TipMe team can turn it on for
                    your page.
                  </p>
                  <a
                    className="dr-btn dr-btn--purple dr-btn--full"
                    href={ASK_FOR_PRO}
                  >
                    Ask for Pro
                  </a>
                </>
              )}
            </>
          )}
        </div>
        <div className="dr-panel">
          <h2>Side by side</h2>
          <table className="dr-sides">
            <thead>
              <tr>
                <td />
                <th scope="col">Free</th>
                <th scope="col">Pro</th>
              </tr>
            </thead>
            <tbody>
              {sides.map((row) => (
                <tr key={row.what}>
                  <th scope="row">
                    <Words of={row.what} />
                  </th>
                  <td>
                    <Words of={row.free} />
                  </td>
                  <td>
                    <Words of={row.pro} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <Link className="dr-btn dr-btn--quiet dr-btn--full" href={PRO}>
            Everything in Pro
          </Link>
        </div>
      </div>
      <Business />
      {open === 'pay' && (
        <PaySheet plan={plan} online={online} onClose={close} />
      )}
      {open === 'stop' && month && (
        <SetSheet title="Turn off auto-renew?" busy={plan.busy} onClose={close}>
          <p className="dr-soft">
            Your card won’t be charged on {chargedOn(month.endsAt)}. You keep
            Pro until {dateOf(month.endsAt)}, and we’ll remind you before then.
          </p>
          <Main
            type="button"
            busy={plan.busy}
            onClick={async () => {
              if (plan.busy) return;
              await plan.stopRenewing();
              // The notice above the plan says whether it worked.
              close();
            }}
          >
            Turn it off
          </Main>
          <Quiet disabled={plan.busy} onClick={close}>
            Keep it on
          </Quiet>
        </SetSheet>
      )}
      {open === 'free' && month && (
        <SetSheet title="Going back to Free" onClose={close}>
          <p className="dr-lead">
            {plan.renewOn
              ? 'Turn off auto-renew, and that’s it.'
              : plan.inStore?.renews
                ? 'Cancel it in your phone’s app store, and that’s it.'
                : 'There’s nothing to do.'}
          </p>
          <p className="dr-soft">
            {plan.inStore
              ? `You keep all of Pro until ${dateOf(plan.inStore.paidUntil)}, the day you’ve paid for. Then your page moves to Free by itself.`
              : plan.grace
                ? `Your month ended on ${dateOf(month.endsAt)}. If you don’t pay by ${dateOf(month.graceEndsAt)}, your page moves to Free by itself.`
                : `You’ve paid until ${dateOf((pro.next ?? month).endsAt)}. You keep all of Pro until then. After that you have ${PRO_GRACE_DAYS} more days to pay before your page moves to Free by itself. It can’t end sooner, so you never lose days you paid for.`}
          </p>
          <h3 className="dr-seth">What changes on that day</h3>
          <dl className="dr-pairs">
            {changes.map((row) => (
              <Pair key={row.what} label={row.what}>
                <Words of={row.then} />
              </Pair>
            ))}
          </dl>
          <p className="dr-soft">
            Nothing is deleted. It all comes back if you return to Pro.
          </p>
          {plan.renewOn ? (
            <Main type="button" onClick={() => setOpen('stop')}>
              Turn off auto-renew
            </Main>
          ) : (
            <Main type="button" onClick={close}>
              OK
            </Main>
          )}
        </SetSheet>
      )}
    </>
  );
}

/** A business: only while TipMe for businesses is on, at the server's price. */
function Business() {
  const [roles, setRoles] = useState<MyBusinessRoles | null>(null);
  const [price, setPrice] = useState<{
    now: string;
    was: string | null;
  } | null>(null);
  useEffect(() => {
    let current = true;
    void loadBusinessRoles().then((read) => {
      if (current) setRoles(read);
    });
    void businessProPrice().then((result) => {
      if (!current || !result.ok) return;
      const { amountMinor, oldAmountMinor } = result.data;
      setPrice({
        now: amountMinor,
        was: struckOldPrice(amountMinor, oldAmountMinor),
      });
    });
    return () => {
      current = false;
    };
  }, []);
  const action = businessCardAction(roles);
  if (!action) return null;
  return (
    <div className="dr-panel dr-setbelow">
      <h2>Business</h2>
      <p className="dr-soft">
        One QR code for each place, and tips reach your staff. Free to create.
        {price && (
          <>
            {' '}
            Business Pro is <Price minor={price.now} />{' '}
            {price.was && (
              <del>
                <span className="sr-only">It was </span>
                <Price minor={price.was} />{' '}
              </del>
            )}
            a month.
          </>
        )}
      </p>
      <Link
        className="dr-btn dr-btn--quiet dr-btn--small"
        href={
          action === 'apply'
            ? '/dashboard/business/apply'
            : '/dashboard/business'
        }
      >
        {action === 'apply' ? 'Add my business' : 'Open my business'}
      </Link>
    </div>
  );
}
