'use client';
import { useId, useRef, useState } from 'react';
import type { OpsPlanFees } from '@tipme/contracts';
import { Banner, Pill } from '@/components/dashboard-poster';
import { Money } from '@/components/money';
import {
  ActionOutcome,
  type ActionOutcomeState,
} from '@/components/ops/action-outcome';
import { WhoPays } from '@/components/ops/fee-who-pays';
import {
  ConfirmSheet,
  GiantFees,
  HoldPill,
  OpsCard,
  OpsTable,
  PosterHead,
  useSlam,
} from '@/components/ops/ops-poster-parts';
import {
  planFeesWho,
  usePlanFeeChange,
  usePlanFees,
} from '@/components/ops/plan-fees-change';
import type { CardCostFigures } from '@/lib/card-cost-view';
import { bpsToPercent } from '@/lib/fee-percent';
import { when } from '@/lib/ops-client';
import { feeExample } from '@/lib/ops-poster';
import type { PlanFeesBody } from '@/lib/plan-fees-check';
import {
  BELOW_FLOOR,
  planRateBelowFloor,
  rateCardLine,
  typedRateCardLine,
} from '@/lib/rate-floor';
import { CardCosts } from './card-costs';

// The admin Fees in the poster style (plan 2026-12-14-ops-poster-money; reference/admin.html
// SCREENS.fees). Presentation only: the read, the checks (limits, Pro no higher than Free, the
// big-move box, a reason), the fresh code and the request are today's (plan-fees-change.ts); card
// costs and who pays are today's sections, on the calm card below.

const HI = 'TipMe keeps';

/** A fee as staff type it: "5", "4.5". */
const typedPercent = (bps: number) => bpsToPercent(bps).replace('%', '');

export function PosterFees() {
  const root = useRef<HTMLDivElement>(null);
  const { fire, stamp } = useSlam(root);
  const { state, failed, load } = usePlanFees();

  return (
    <div ref={root} className="dp ops-now ops-money-poster">
      <PosterHead
        title="Fees"
        chip="Fees · needs a fresh code"
        hi={HI}
        big={
          state && !failed ? (
            <GiantFees
              freeBps={state.current.freeBps}
              proBps={state.current.proBps}
            />
          ) : (
            <div className="ops-big dp-num dp-rl">
              <span aria-hidden="true">—</span>
              <span className="dp-sr">{HI}: not read yet</span>
            </div>
          )
        }
        say={{
          text: 'Payment processing included. A change applies to new tips only.',
          highlight: 'new tips only',
        }}
        sticker={{ kind: 'coin', tilt: -10, symbol: '%' }}
      >
        <div className="ops-lacts dp-rl">
          <Pill tone="outline" href="/ops/plan-fees/waivers">
            Fee waivers
          </Pill>
        </div>
      </PosterHead>
      {stamp}
      {failed && (
        <div className="ops-banners">
          <Banner icon="info" title="Couldn’t load the fees">
            Your role may not include them, or the connection failed.{' '}
            <button
              type="button"
              className="ops-link"
              onClick={() => void load()}
            >
              Try again
            </button>
          </Banner>
        </div>
      )}
      {!state && !failed && (
        <p className="ops-mute" role="status">
          Loading the fees
        </p>
      )}
      {/* After a good read, a failed one shows only the error, as today's page does. */}
      {state && !failed && <FeesBody state={state} load={load} onSlam={fire} />}
    </div>
  );
}

function FeesBody({
  state,
  load,
  onSlam,
}: {
  state: OpsPlanFees;
  load: () => Promise<void>;
  onSlam: (text: string) => void;
}) {
  const id = useId();
  const change = usePlanFeeChange({ state, load });
  const { current, limits } = state;
  // The card cost in force (the Card costs section loads it), so each fee says where card starts.
  const [cardCost, setCardCost] = useState<CardCostFigures | null>(null);
  const [free, setFree] = useState(typedPercent(current.freeBps));
  const [pro, setPro] = useState(typedPercent(current.proBps));
  // What was typed, as today's page: the card-start line under a box shows once it is typed in.
  const [typed, setTyped] = useState({ free: false, pro: false });
  const [confirmBig, setConfirmBig] = useState(false);
  const [reason, setReason] = useState('');
  // The fees asked for once the checks pass: the sheet names them as the request will.
  const [asking, setAsking] = useState<PlanFeesBody | null>(null);
  const [outcome, setOutcome] = useState<ActionOutcomeState | null>(null);
  const values = { free, pro, reason, confirmBig };
  const plans = [
    ['Free', current.freeBps],
    ['Pro', current.proBps],
  ] as const;

  // The fees read again (a change applied at once): the boxes show the fees now in use, never the
  // ones from before the change.
  const feesKey = `${current.effectiveFrom}|${current.freeBps}|${current.proBps}`;
  const [shownFor, setShownFor] = useState(feesKey);
  if (shownFor !== feesKey) {
    setShownFor(feesKey);
    setFree(typedPercent(current.freeBps));
    setPro(typedPercent(current.proBps));
    setTyped({ free: false, pro: false });
  }

  const reset = () => {
    setFree(typedPercent(current.freeBps));
    setPro(typedPercent(current.proBps));
    setTyped({ free: false, pro: false });
    setConfirmBig(false);
    setReason('');
  };

  return (
    <>
      {outcome && (
        <div className="ops-dps-page ops-outcome">
          <ActionOutcome outcome={outcome} />
        </div>
      )}
      <div className="ops-grid">
        <div className="ops-c6">
          <OpsCard title="What a ₦10,000 tip looks like">
            {plans.map(([plan, bps]) => {
              const example = feeExample(bps);
              return (
                <div key={plan} className="ops-dps-row">
                  <div className="ops-dps-txt">
                    <b>{plan}</b>
                    <small>
                      TipMe keeps <Money minor={example.keepsMinor} />
                    </small>
                  </div>
                  <b>
                    <Money minor={example.getsMinor} />
                  </b>
                </div>
              );
            })}
            {plans.map(([plan, bps]) => (
              <p
                key={plan}
                className="ops-hint"
                data-testid={`plan-fees-card-${plan.toLowerCase()}`}
              >
                {plan} at {bpsToPercent(bps)}: {rateCardLine(bps, cardCost)}
              </p>
            ))}
            {plans
              .filter(([, bps]) => planRateBelowFloor(bps))
              .map(([plan, bps]) => (
                <p key={plan} className="ops-note">
                  <span className="ops-tag ops-warn">
                    {plan}: {BELOW_FLOOR}
                  </span>{' '}
                  {plan} is {bpsToPercent(bps)}, set before the floor. It stays
                  until it is changed here; a new fee must be{' '}
                  {bpsToPercent(limits.minBps)} or more.
                </p>
              ))}
            <p className="ops-hint">
              {current.effectiveFrom
                ? `In use since ${when(current.effectiveFrom)}`
                : 'TipMe’s starting fees (none set here yet)'}
            </p>
          </OpsCard>
        </div>
        <div className="ops-c6">
          <OpsCard title="Change a fee">
            <div className="ops-fields">
              <div>
                <div className="ops-dps-row">
                  <div className="ops-dps-txt">
                    <b>
                      <label htmlFor={`${id}-free`}>Free plan</label>
                    </b>
                    {typed.free && typedRateCardLine(free, cardCost) && (
                      <small data-testid="plan-fees-typed-free">
                        {typedRateCardLine(free, cardCost)}
                      </small>
                    )}
                  </div>
                  <input
                    id={`${id}-free`}
                    className="ops-inp ops-pct dp-num"
                    inputMode="decimal"
                    aria-describedby={`${id}-limits`}
                    value={free}
                    onChange={(event) => {
                      setFree(event.target.value);
                      setTyped((was) => ({ ...was, free: true }));
                    }}
                  />
                </div>
                <div className="ops-dps-row">
                  <div className="ops-dps-txt">
                    <b>
                      <label htmlFor={`${id}-pro`}>Pro plan</label>
                    </b>
                    <small>No higher than Free’s.</small>
                    {typed.pro && typedRateCardLine(pro, cardCost) && (
                      <small data-testid="plan-fees-typed-pro">
                        {typedRateCardLine(pro, cardCost)}
                      </small>
                    )}
                  </div>
                  <input
                    id={`${id}-pro`}
                    className="ops-inp ops-pct dp-num"
                    inputMode="decimal"
                    aria-describedby={`${id}-limits`}
                    value={pro}
                    onChange={(event) => {
                      setPro(event.target.value);
                      setTyped((was) => ({ ...was, pro: true }));
                    }}
                  />
                </div>
                <p id={`${id}-limits`} className="ops-hint">
                  Percent of each tip, from {typedPercent(limits.minBps)} to{' '}
                  {typedPercent(limits.maxBps)}, for example 5 or 4.5.
                </p>
              </div>
              <div className="ops-field">
                <label htmlFor={`${id}-why`}>
                  Why? This goes in the audit log.
                </label>
                <textarea
                  id={`${id}-why`}
                  className="ops-inp ops-why"
                  maxLength={500}
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                />
              </div>
              {change.bigMove && (
                <label className="ops-tick">
                  <input
                    type="checkbox"
                    checked={confirmBig}
                    onChange={(event) => setConfirmBig(event.target.checked)}
                  />{' '}
                  I confirm this big change (more than 2 percentage points on a
                  plan)
                </label>
              )}
              {state.waitingRequestId && !change.outcome && (
                <p className="ops-note">
                  <span className="ops-tag ops-warn">Waiting</span> A change is
                  waiting in Approvals. The fees haven’t changed yet.
                </p>
              )}
              {change.error && !asking && (
                <p role="alert" className="ops-error">
                  <strong>Not done.</strong> {change.error}
                </p>
              )}
              <HoldPill
                label="Hold to ask for this change"
                name="Hold to ask for this change: the plan fees"
                onDone={() => {
                  change.setError('');
                  setAsking(change.validate(values));
                }}
              />
            </div>
          </OpsCard>
        </div>
      </div>
      <ConfirmSheet
        open={asking !== null}
        testId="plan-fees-confirm"
        what={
          asking &&
          `Ask for TipMe to keep ${bpsToPercent(Number(asking.freeBps))} on Free and ${bpsToPercent(Number(asking.proBps))} on Pro, for new tips. It keeps ${bpsToPercent(current.freeBps)} and ${bpsToPercent(current.proBps)} now.`
        }
        yes="Yes, ask for it"
        busy={change.busy}
        error={asking ? change.error : ''}
        onClose={() => {
          setAsking(null);
          change.setError('');
        }}
        onYes={() =>
          void change.send(values, reset).then((next) => {
            if (!next) return;
            setAsking(null);
            setOutcome(next);
            if (next.kind === 'waiting') onSlam('SENT FOR APPROVAL');
          })
        }
      />
      <OpsCard title="Plan fee history">
        {state.history.length === 0 ? (
          <p className="ops-mute">No changes yet. Fees appear here once set.</p>
        ) : (
          <OpsTable
            label="Plan fee history"
            head={['Free', 'Pro', 'From', 'Who', 'Why']}
            rows={state.history.map((row) => ({
              key: row.id,
              cells: [
                bpsToPercent(row.freeBps),
                bpsToPercent(row.proBps),
                when(row.effectiveFrom),
                planFeesWho(row),
                <span key="r" className="ops-wrap">
                  {row.reason}
                </span>,
              ],
            }))}
          />
        )}
      </OpsCard>
      <div className="ops-dps-page ops-today">
        <section aria-label="Business fees" className="settings-section">
          <h2>Business: tips / Business Pro</h2>
          <p>
            A tip at a business uses the staff member’s own plan fee above (Free
            or Pro). Business and Business Pro have no separate tip fee.
          </p>
        </section>
        {/* Owner, 26 Nov 2026: card is offered only where the plan rate above covers the card cost. */}
        <CardCosts
          rates={{ freeBps: current.freeBps, proBps: current.proBps }}
          onLoaded={setCardCost}
        />
        <WhoPays />
      </div>
    </>
  );
}
