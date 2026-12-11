'use client';
import { useState } from 'react';
import {
  DEFAULT_PLAN_FEE_PERCENTS,
  type PlanFeePercents,
} from '@/lib/fee-share';
import { CUR, feePercent, feeSplit, fmtMoney } from '@/lib/landing/money';
import { usePlayCurrency } from './play-state';

/**
 * "If someone tips you": a slider for the tip, a Free / Pro switch, and what you get. Display
 * only. The rates come from the server (the live plan rates). The amount resets to the currency's starting value when the
 * currency changes; non-naira amounts are examples. The tile around it (PlayBento) is outside the
 * rates boundary, so the reveal class the driver adds is never on markup that hydrates later.
 */
export function FeeCalc({
  fees = DEFAULT_PLAN_FEE_PERCENTS,
}: {
  fees?: PlanFeePercents;
}) {
  const { cur } = usePlayCurrency();
  const [pro, setPro] = useState(false);
  const [picked, setPicked] = useState<{ cur: typeof cur; amount: number }>({
    cur,
    amount: CUR[cur].def,
  });
  const C = CUR[cur];
  const amount = picked.cur === cur ? picked.amount : C.def;
  const plan = pro ? 'pro' : 'free';
  const { fee, keep } = feeSplit(amount, plan, fees);

  return (
    <>
      <div className="tilehead">
        <div className="lbl">If someone tips you</div>
        <button
          className="sw"
          type="button"
          role="switch"
          aria-checked={pro}
          id="proSw"
          onClick={() => setPro((p) => !p)}
        >
          <span>Free</span>
          <span className="t" aria-hidden="true"></span>
          <span>Pro</span>
        </button>
      </div>
      <div className="big" id="tipText">
        {fmtMoney(amount, cur)}
      </div>
      <label htmlFor="amt" className="mut sr">
        Tip amount
      </label>
      <input
        className="range"
        id="amt"
        type="range"
        min={C.min}
        max={C.max}
        step={C.step}
        value={amount}
        onChange={(e) => setPicked({ cur, amount: Number(e.target.value) })}
      />
      <div className="tilefoot">
        <div>
          <div className="lbl quiet">You get</div>
          <div className="get" id="getText">
            {fmtMoney(keep, cur)}
          </div>
        </div>
        <div className="mut right" id="keeps">
          TipMe keeps <span>{fmtMoney(fee, cur)}</span> (
          {feePercent(plan, fees)}%).
          <br />
          {cur === 'NGN' ? (
            pro ? (
              'On Pro you set your own minimum.'
            ) : (
              <>
                The smallest tip is <span>₦2,000</span>.
              </>
            )
          ) : (
            'Example amounts.'
          )}
        </div>
      </div>
    </>
  );
}
