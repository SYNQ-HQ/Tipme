'use client';
import { useId, useState, type FormEvent } from 'react';
import type { OpsPlanFees } from '@tipme/contracts';
import {
  Button,
  Card,
  EmptyWell,
  InputField,
  Skeleton,
  Slip,
  TextareaField,
} from '@tipme/ui';
import { ActionOutcome } from '@/components/ops/action-outcome';
import { WhoPays } from '@/components/ops/fee-who-pays';
import { useOpsPosterOn } from '@/components/ops/ops-poster-frame';
import {
  planFeesWho,
  usePlanFeeChange,
  usePlanFees,
} from '@/components/ops/plan-fees-change';
import { LoadFailed } from '@/components/dashboard/load-failed';
import type { CardCostFigures } from '@/lib/card-cost-view';
import { bpsToPercent } from '@/lib/fee-percent';
import { when } from '@/lib/ops-client';
import {
  BELOW_FLOOR,
  planRateBelowFloor,
  rateCardLine,
  typedRateCardLine,
} from '@/lib/rate-floor';
import { CardCosts } from './card-costs';
import { PosterFees } from './poster-fees';

/**
 * TipMe's fee per plan (owner, 18 Nov 2026): what TipMe keeps of each new tip on Free and on Pro,
 * payment processing included. A change is a money change: another qualified person
 * approves it (a lone admin saves it alone, with an alert, as every money switch), it is audited, and
 * it applies to new quotes only. Business tips use the staff member's own plan rate. Below, who pays
 * the tip and withdrawal fees for each kind of account (fee waivers, spec 2026-11-23 §6).
 */
export default function PlanFeesPage() {
  // The dashboard_poster switch on: the poster Fees (plan 2026-12-14-ops-poster-money), with the
  // same reads, checks and requests.
  if (useOpsPosterOn()) return <PosterFees />;
  return <TodaysPlanFees />;
}

function TodaysPlanFees() {
  const { state, failed, load } = usePlanFees();

  if (failed)
    return (
      <section className="dashboard-section ops-page-body">
        <h1>Fees</h1>
        <LoadFailed dense title="Couldn’t load the fees" onRetry={load}>
          Your role may not include them, or the connection failed.
        </LoadFailed>
      </section>
    );
  if (!state)
    return (
      <section className="dashboard-section ops-page-body">
        <h1>Fees</h1>
        <Skeleton label="Loading the fees" />
      </section>
    );
  return <PlanFeesBody state={state} load={load} />;
}

function PlanFeesBody({
  state,
  load,
}: {
  state: OpsPlanFees;
  load: () => Promise<void>;
}) {
  const id = useId();
  const {
    error,
    busy,
    bigMove,
    outcome,
    send: sendChange,
  } = usePlanFeeChange({ state, load });
  // The card cost in force (the Card costs section loads it) and what is typed in the two fee boxes,
  // so the screen can say, before asking, from what tip amount card is offered at that rate.
  const [cardCost, setCardCost] = useState<CardCostFigures | null>(null);
  const [typed, setTyped] = useState<{
    free: string | null;
    pro: string | null;
  }>({ free: null, pro: null });

  const { current } = state;
  const send = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    await sendChange(
      {
        free: String(data.get('free') ?? ''),
        pro: String(data.get('pro') ?? ''),
        reason: String(data.get('reason') ?? ''),
        confirmBig: data.get('confirm-big') === 'on',
      },
      () => {
        form.reset();
        setTyped({ free: null, pro: null });
      },
    );
  };

  return (
    <section className="dashboard-section ops-page-body">
      <h1>Fees</h1>
      <p className="tm-hint">
        What TipMe keeps of each tip, payment processing included. A change
        applies to new tips only: a price already shown to a supporter, and
        every tip already paid, keep their fee.
      </p>

      <div className="ops-prices">
        <section aria-label="Personal fees">
          <Card className="settings-section">
            <h2>Personal: Free / Pro</h2>
            <p data-testid="plan-fees-live">
              <strong>
                Free {bpsToPercent(current.freeBps)} · Pro{' '}
                {bpsToPercent(current.proBps)}
              </strong>{' '}
              of each tip
            </p>
            <p className="tm-hint">
              {current.effectiveFrom
                ? `In use since ${when(current.effectiveFrom)}`
                : 'TipMe’s starting fees (none set here yet)'}
            </p>
            {(
              [
                ['Free', current.freeBps],
                ['Pro', current.proBps],
              ] as const
            ).map(([plan, bps]) => (
              <p
                key={plan}
                data-testid={`plan-fees-card-${plan.toLowerCase()}`}
              >
                {plan} at {bpsToPercent(bps)}: {rateCardLine(bps, cardCost)}
              </p>
            ))}
            {(
              [
                ['Free', current.freeBps],
                ['Pro', current.proBps],
              ] as const
            )
              .filter(([, bps]) => planRateBelowFloor(bps))
              .map(([plan, bps]) => (
                <Slip
                  key={plan}
                  dense
                  tone="waiting"
                  title={`${plan}: ${BELOW_FLOOR}`}
                >
                  {plan} is {bpsToPercent(bps)}, set before the floor. It stays
                  until it is changed here; a new fee must be{' '}
                  {bpsToPercent(state.limits.minBps)} or more.
                </Slip>
              ))}
            {outcome && <ActionOutcome outcome={outcome} />}
            {state.waitingRequestId && !outcome && (
              <Slip dense tone="waiting" title="Waiting for a second person">
                A change is waiting in Approvals. The fees haven’t changed yet.
              </Slip>
            )}
            <form
              className="ops-reason"
              onSubmit={(e) => void send(e)}
              noValidate
            >
              <InputField
                id={`${id}-free`}
                name="free"
                label="Free plan fee (%)"
                hint={`From ${bpsToPercent(state.limits.minBps).replace('%', '')} to ${bpsToPercent(state.limits.maxBps).replace('%', '')}, for example 5 or 4.5.`}
                defaultValue={bpsToPercent(current.freeBps).replace('%', '')}
                inputMode="decimal"
                onChange={(e) => {
                  const value = e.currentTarget.value;
                  setTyped((was) => ({ ...was, free: value }));
                }}
              />
              {typed.free !== null &&
                typedRateCardLine(typed.free, cardCost) && (
                  <p className="tm-hint" data-testid="plan-fees-typed-free">
                    {typedRateCardLine(typed.free, cardCost)}
                  </p>
                )}
              <InputField
                id={`${id}-pro`}
                name="pro"
                label="Pro plan fee (%)"
                hint="No higher than Free’s."
                defaultValue={bpsToPercent(current.proBps).replace('%', '')}
                inputMode="decimal"
                onChange={(e) => {
                  const value = e.currentTarget.value;
                  setTyped((was) => ({ ...was, pro: value }));
                }}
              />
              {typed.pro !== null && typedRateCardLine(typed.pro, cardCost) && (
                <p className="tm-hint" data-testid="plan-fees-typed-pro">
                  {typedRateCardLine(typed.pro, cardCost)}
                </p>
              )}
              <TextareaField
                id={`${id}-reason`}
                name="reason"
                label="Reason for this change"
                hint="Recorded in the audit log with your name and the time."
                maxLength={500}
              />
              {bigMove && (
                <label className="ops-recovery__confirm">
                  <input type="checkbox" name="confirm-big" /> I confirm this
                  big change (more than 2 percentage points on a plan)
                </label>
              )}
              {error && (
                <Slip dense tone="error" title="Not done">
                  {error}
                </Slip>
              )}
              <Button
                variant="continue"
                type="submit"
                disabled={busy}
                aria-busy={busy}
              >
                Ask for approval
              </Button>
            </form>
          </Card>
        </section>

        <section aria-label="Business fees">
          <Card className="settings-section">
            <h2>Business: tips / Business Pro</h2>
            <p>
              A tip at a business uses the staff member’s own plan fee above
              (Free or Pro). Business and Business Pro have no separate tip fee.
            </p>
          </Card>
        </section>
      </div>

      {/* Owner, 26 Nov 2026: card is offered only where the plan rate above covers the card cost. */}
      <CardCosts
        rates={{ freeBps: current.freeBps, proBps: current.proBps }}
        onLoaded={setCardCost}
      />

      <WhoPays />

      <Card className="settings-section">
        <h2 id={`${id}-history`}>Plan fee history</h2>
        {state.history.length === 0 ? (
          <EmptyWell title="No changes yet" headingLevel={3}>
            <p>Fees appear here once set.</p>
          </EmptyWell>
        ) : (
          <ol aria-labelledby={`${id}-history`} className="ops-list">
            {state.history.map((row) => (
              <li key={row.id}>
                <strong>
                  Free {bpsToPercent(row.freeBps)} · Pro{' '}
                  {bpsToPercent(row.proBps)}
                </strong>{' '}
                · {when(row.effectiveFrom)} · {planFeesWho(row)}
                <br />
                <span className="tm-hint">{row.reason}</span>
              </li>
            ))}
          </ol>
        )}
      </Card>
    </section>
  );
}
