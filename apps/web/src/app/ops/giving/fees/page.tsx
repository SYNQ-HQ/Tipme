'use client';
import { useId, type FormEvent } from 'react';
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
import { LoadFailed } from '@/components/dashboard/load-failed';
import { useOpsPosterOn } from '@/components/ops/ops-poster-frame';
import { bpsAsPercent } from '@/lib/giving/settlement-ops';
import { when } from '@/lib/ops-client';
import { settingWho } from '../giving-who';
import { PosterGivingFees } from './poster-giving-fees';
import { useGivingFeeChange, useGivingFees } from './use-giving-fees';

/**
 * TipMe's fee on a Giving gift (Giving slice 3a, Task 4), like the plan fees screen: what TipMe
 * keeps of each new gift on Free and on Pro, payment processing included. A change needs a second
 * person (a lone admin saves it alone, with an alert), is audited, and applies to new gifts only. An
 * organisation's own fee is set on its own page and overrides these.
 */
export default function GivingFeesPage() {
  // The dashboard_poster switch on: the poster Giving fees (plan 2026-12-14-ops-poster-giving),
  // with the same read, checks and request.
  if (useOpsPosterOn()) return <PosterGivingFees />;
  return <TodaysGivingFees />;
}

function TodaysGivingFees() {
  const id = useId();
  const { state, failed, load } = useGivingFees();
  const { error, busy, outcome, send: change } = useGivingFeeChange(load);

  if (failed)
    return (
      <section className="dashboard-section ops-page-body">
        <h1>Giving fees</h1>
        <LoadFailed dense title="Couldn’t load the fees" onRetry={load}>
          Your role may not include them, or the connection failed.
        </LoadFailed>
      </section>
    );
  if (!state)
    return (
      <section className="dashboard-section ops-page-body">
        <h1>Giving fees</h1>
        <Skeleton label="Loading the fees" />
      </section>
    );
  const { current, limits } = state;

  const send = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    // Read before any await: React clears currentTarget once the handler yields.
    const form = event.currentTarget;
    const data = new FormData(form);
    await change(
      {
        free: String(data.get('free') ?? ''),
        pro: String(data.get('pro') ?? ''),
        reason: String(data.get('reason') ?? ''),
      },
      state,
      () => form.reset(),
    );
  };

  return (
    <section className="dashboard-section ops-page-body">
      <h1>Giving fees</h1>
      <p className="tm-hint">
        What TipMe keeps of each gift, payment processing included. A change
        applies to new gifts only: a gift already started keeps its fee. An
        organisation’s own fee, set on its page, overrides these on Free and Pro
        alike.
      </p>
      <Card className="settings-section">
        <h2>In force</h2>
        <p data-testid="giving-fees-live">
          <strong>
            Free {bpsAsPercent(current.freeBps)} · Pro{' '}
            {bpsAsPercent(current.proBps)}
          </strong>{' '}
          of each gift
        </p>
        <p className="tm-hint">
          {current.effectiveFrom
            ? `In use since ${when(current.effectiveFrom)}`
            : 'TipMe’s starting fees (none set here yet)'}
        </p>
        {outcome && <ActionOutcome outcome={outcome} />}
        {state.waitingRequestId && !outcome && (
          <Slip dense tone="waiting" title="Waiting for a second person">
            A change is waiting in Approvals. The fees haven’t changed yet.
          </Slip>
        )}
        <form className="ops-reason" onSubmit={(e) => void send(e)} noValidate>
          <InputField
            id={`${id}-free`}
            name="free"
            label="Free plan fee (%)"
            hint={`From ${bpsAsPercent(limits.minBps).replace('%', '')} to ${bpsAsPercent(limits.maxBps).replace('%', '')}, for example 5 or 4.5.`}
            defaultValue={bpsAsPercent(current.freeBps).replace('%', '')}
            inputMode="decimal"
          />
          <InputField
            id={`${id}-pro`}
            name="pro"
            label="Pro plan fee (%)"
            hint="No higher than Free’s."
            defaultValue={bpsAsPercent(current.proBps).replace('%', '')}
            inputMode="decimal"
          />
          <TextareaField
            id={`${id}-reason`}
            name="reason"
            label="Reason for this change"
            hint="Recorded in the audit log with your name and the time."
            maxLength={500}
          />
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
      <Card className="settings-section">
        <h2>History</h2>
        {state.history.length === 0 ? (
          <EmptyWell title="No changes yet" headingLevel={3}>
            <p>Changes appear here once made.</p>
          </EmptyWell>
        ) : (
          <ol className="ops-list">
            {state.history.map((row) => (
              <li key={row.id}>
                <strong>
                  Free {bpsAsPercent(row.freeBps)} · Pro{' '}
                  {bpsAsPercent(row.proBps)}
                </strong>{' '}
                · {when(row.effectiveFrom)} · {settingWho(row, 'Starting fees')}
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
