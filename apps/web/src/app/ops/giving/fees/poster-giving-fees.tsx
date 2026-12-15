'use client';
import { useId, useRef, useState } from 'react';
import type { GivingFeeSettings } from '@tipme/contracts';
import { Money } from '@/components/money';
import {
  ActionOutcome,
  type ActionOutcomeState,
} from '@/components/ops/action-outcome';
import {
  ConfirmSheet,
  GiantFees,
  HoldPill,
  OpsCard,
  OpsTable,
  PosterHead,
  useSlam,
} from '@/components/ops/ops-poster-parts';
import { givingFeesCheck } from '@/lib/giving/ops-giving-checks';
import { bpsAsPercent } from '@/lib/giving/settlement-ops';
import { when } from '@/lib/ops-client';
import { feeExample } from '@/lib/ops-poster';
import { GivingLoadFailed, GivingPills } from '../giving-poster-parts';
import { settingWho } from '../giving-who';
import { useGivingFeeChange, useGivingFees } from './use-giving-fees';

// The admin Giving fees in the poster style (plan 2026-12-14-ops-poster-giving). Not drawn in the
// reference: built as Fees is (SCREENS.fees), for gifts. Presentation only: the read, the checks
// (limits, Pro no higher than Free, a change, a reason), the fresh code and the request are today's
// (use-giving-fees.ts, givingFeesCheck).

const HI = 'TipMe keeps';

/** A fee as staff type it: "5", "4.5". */
const typed = (bps: number) => bpsAsPercent(bps).replace('%', '');

export function PosterGivingFees() {
  const root = useRef<HTMLDivElement>(null);
  const { fire, stamp } = useSlam(root);
  const { state, failed, load } = useGivingFees();

  return (
    <div ref={root} className="dp ops-now ops-giving-poster">
      <PosterHead
        title="Giving fees"
        chip="Giving fees"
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
          text: 'Payment processing included. A change applies to new gifts only.',
          highlight: 'new gifts only',
        }}
        sticker={{ kind: 'coin', tilt: -10, symbol: '%' }}
      />
      {stamp}
      <GivingPills />
      {failed && (
        <GivingLoadFailed
          title="Couldn’t load the fees"
          onRetry={() => void load()}
        >
          Your role may not include them, or the connection failed.
        </GivingLoadFailed>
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
  state: GivingFeeSettings;
  load: () => Promise<void>;
  onSlam: (text: string) => void;
}) {
  const id = useId();
  const change = useGivingFeeChange(load);
  const { current, limits } = state;
  const [free, setFree] = useState(typed(current.freeBps));
  const [pro, setPro] = useState(typed(current.proBps));
  const [reason, setReason] = useState('');
  // The fees asked for once today's checks pass: the sheet names them as the request will.
  const [asking, setAsking] = useState<{
    freeBps: string;
    proBps: string;
  } | null>(null);
  const [outcome, setOutcome] = useState<ActionOutcomeState | null>(null);
  const values = { free, pro, reason };
  const plans = [
    ['Free', current.freeBps],
    ['Pro', current.proBps],
  ] as const;

  // The fees read again (a change applied at once): the boxes show the fees now in use.
  const feesKey = `${current.effectiveFrom}|${current.freeBps}|${current.proBps}`;
  const [shownFor, setShownFor] = useState(feesKey);
  if (shownFor !== feesKey) {
    setShownFor(feesKey);
    setFree(typed(current.freeBps));
    setPro(typed(current.proBps));
  }
  const reset = () => {
    setFree(typed(current.freeBps));
    setPro(typed(current.proBps));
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
          <OpsCard title="What a ₦10,000 gift looks like">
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
            <p className="ops-hint">
              {current.effectiveFrom
                ? `In use since ${when(current.effectiveFrom)}`
                : 'TipMe’s starting fees (none set here yet)'}
            </p>
            <p className="ops-hint">
              An organisation’s own fee, set on its page, overrides these on
              Free and Pro alike.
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
                  </div>
                  <input
                    id={`${id}-free`}
                    className="ops-inp ops-pct dp-num"
                    inputMode="decimal"
                    aria-describedby={`${id}-limits`}
                    value={free}
                    onChange={(event) => setFree(event.target.value)}
                  />
                </div>
                <div className="ops-dps-row">
                  <div className="ops-dps-txt">
                    <b>
                      <label htmlFor={`${id}-pro`}>Pro plan</label>
                    </b>
                    <small>No higher than Free’s.</small>
                  </div>
                  <input
                    id={`${id}-pro`}
                    className="ops-inp ops-pct dp-num"
                    inputMode="decimal"
                    aria-describedby={`${id}-limits`}
                    value={pro}
                    onChange={(event) => setPro(event.target.value)}
                  />
                </div>
                <p id={`${id}-limits`} className="ops-hint">
                  Percent of each gift, from {typed(limits.minBps)} to{' '}
                  {typed(limits.maxBps)}, for example 5 or 4.5.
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
                name="Hold to ask for this change: the Giving fees"
                onDone={() => {
                  const checked = givingFeesCheck(values, state);
                  change.setError('error' in checked ? checked.error : '');
                  if ('body' in checked)
                    setAsking({
                      freeBps: checked.body.freeBps,
                      proBps: checked.body.proBps,
                    });
                }}
              />
            </div>
          </OpsCard>
        </div>
      </div>
      <ConfirmSheet
        open={asking !== null}
        testId="giving-fees-confirm"
        what={
          asking &&
          `Ask for TipMe to keep ${bpsAsPercent(asking.freeBps)} on Free and ${bpsAsPercent(asking.proBps)} on Pro, for new gifts. It keeps ${bpsAsPercent(current.freeBps)} and ${bpsAsPercent(current.proBps)} now.`
        }
        yes="Yes, ask for it"
        busy={change.busy}
        error={asking ? change.error : ''}
        onClose={() => {
          setAsking(null);
          change.setError('');
        }}
        onYes={() =>
          void change.send(values, state, reset).then((next) => {
            if (!next) return;
            setAsking(null);
            setOutcome(next);
            if (next.kind === 'waiting') onSlam('SENT FOR APPROVAL');
          })
        }
      />
      <OpsCard title="History">
        {state.history.length === 0 ? (
          <p className="ops-mute">
            No changes yet. Changes appear here once made.
          </p>
        ) : (
          <OpsTable
            label="Giving fee history"
            head={['Free', 'Pro', 'From', 'Who', 'Why']}
            rows={state.history.map((row) => ({
              key: row.id,
              cells: [
                bpsAsPercent(row.freeBps),
                bpsAsPercent(row.proBps),
                when(row.effectiveFrom),
                settingWho(row, 'Starting fees'),
                <span key="r" className="ops-wrap">
                  {row.reason}
                </span>,
              ],
            }))}
          />
        )}
      </OpsCard>
    </>
  );
}
