'use client';
import Link from 'next/link';
import type { FeeForm } from '@/lib/developers/app-fee-words';
import { feeExample, feeSettingOfForm } from '@/lib/developers/app-fee-words';
import { formatNaira } from '@/lib/demo-amount';
import { Choice, Field } from '../parts';

// Board F1: the app's fee, after the webhooks where A2 showed "Coming later". The cap is TipMe's
// and is never drawn as a number: it shows as the "set in Ops" chip; processing on the fee as
// "Ops rate" (who pays it is set by TipMe). Closed (no cap or the switch off): "Not open yet".

const Ops = ({ children = 'set in Ops' }: { children?: string }) => (
  <span className="dpa-ops">{children}</span>
);

const WHO =
  'Only on tips to people who connected your app and saw this fee when they allowed it, and only where TipMe collects tips for them. Any other tip through your app carries no fee. A checkout can send a lower fee with ';

export function AppFeeFields({
  fee,
  open,
  ownerOnCollect = true,
  error,
  onChange,
}: {
  fee: FeeForm;
  open: boolean;
  /**
   * I-3 (owner, 21 Dec 2026, option 1): only an owner on You collect can charge a fee (App earnings
   * move to their receive-only account). Not, the field is off and says how to move.
   */
  ownerOnCollect?: boolean;
  error?: string;
  onChange: (fee: FeeForm) => void;
}) {
  const kind = (next: FeeForm['kind']) => onChange({ ...fee, kind: next });
  const off = !open || !ownerOnCollect;
  const setting = feeSettingOfForm(fee);
  const example = setting ? feeExample(setting) : null;
  return (
    <div className="dpd-field dpa-fee">
      <span className="dpa-lab">App fee</span>
      <fieldset className="dpd-fs">
        <legend>Fee on each tip</legend>
        <Choice
          type="radio"
          name="dpa-fee"
          label="No fee"
          checked={fee.kind === 'none'}
          disabled={off}
          onChange={(on) => on && kind('none')}
        />
        <Choice
          type="radio"
          name="dpa-fee"
          label="A percent of the tip"
          checked={fee.kind === 'percent'}
          disabled={off}
          onChange={(on) => on && kind('percent')}
        />
        <Choice
          type="radio"
          name="dpa-fee"
          label="A fixed amount"
          checked={fee.kind === 'fixed'}
          disabled={off}
          onChange={(on) => on && kind('fixed')}
        />
      </fieldset>
      {open && !ownerOnCollect ? (
        <div className="dpa-soon" data-testid="dpa-fee-move">
          <span>
            Move to You collect to add a fee. Ask us from{' '}
            <Link href="/dashboard/help">Get help</Link> and we’ll move your
            account.
          </span>
        </div>
      ) : !open ? (
        <div className="dpa-soon">
          <span className="dpa-later">Not open yet</span>
          <span>
            App fees open once TipMe sets the cap. Until then no tip through
            your app carries a fee.
          </span>
        </div>
      ) : (
        <>
          {fee.kind === 'percent' && (
            <Field
              id="dpa-fee-pct"
              label="Percent"
              hint={
                <>
                  Up to the cap: <Ops />. Up to two decimals, like 2.5.
                </>
              }
              error={error}
            >
              {(c) => (
                <span className="dpa-unit">
                  <input
                    {...c}
                    inputMode="decimal"
                    value={fee.percent}
                    onChange={(e) =>
                      onChange({ ...fee, percent: e.target.value })
                    }
                  />
                  <b aria-hidden="true">%</b>
                </span>
              )}
            </Field>
          )}
          {fee.kind === 'fixed' && (
            <Field
              id="dpa-fee-fixed"
              label="Amount"
              hint={
                <>
                  Whole naira. On a small tip it is cut to the cap (<Ops />
                  ).
                </>
              }
              error={error}
            >
              {(c) => (
                <span className="dpa-unit pre">
                  <b className="money" aria-hidden="true">
                    ₦
                  </b>
                  <input
                    {...c}
                    inputMode="numeric"
                    value={fee.naira}
                    onChange={(e) =>
                      onChange({ ...fee, naira: e.target.value })
                    }
                  />
                </span>
              )}
            </Field>
          )}
          {example && (
            <div className="dpa-ex" aria-label="On a ₦5,000 tip">
              <span className="dpa-exlab money">On a ₦5,000 tip</span>
              <div className="dpa-exrow">
                <span>Supporter pays</span>
                <b className="money">{formatNaira(example.paysMinor)}</b>
              </div>
              <div className="dpa-exrow">
                <span>Your fee</span>
                <b className="money">{formatNaira(example.feeMinor)}</b>
              </div>
              <div className="dpa-exrow">
                <span>Processing on your fee</span>
                <b>
                  <Ops>Ops rate</Ops>
                </b>
              </div>
              <div className="dpa-exrow">
                <span>The person tipped</span>
                <b>Their tip, less TipMe’s usual fee</b>
              </div>
            </div>
          )}
          <span className="dpd-fhint">
            {WHO}
            <code className="dpd-mono">app_fee</code>, never a higher one.
          </span>
        </>
      )}
    </div>
  );
}
