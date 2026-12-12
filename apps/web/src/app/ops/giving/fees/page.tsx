'use client';
import { useCallback, useEffect, useId, useState, type FormEvent } from 'react';
import type { GivingFeeSettings } from '@tipme/contracts';
import {
  Button,
  Card,
  EmptyWell,
  InputField,
  Skeleton,
  Slip,
  TextareaField,
} from '@tipme/ui';
import {
  ActionOutcome,
  outcomeOf,
  type ActionOutcomeState,
} from '@/components/ops/action-outcome';
import { LoadFailed } from '@/components/dashboard/load-failed';
import { percentToBps } from '@/lib/fee-percent';
import { bpsAsPercent } from '@/lib/giving/settlement-ops';
import { refusalWords } from '@/lib/ops-answers';
import { staffWord, when } from '@/lib/ops-client';
import { opsAct, opsFetch } from '@/lib/ops-staff-api';

const PATH = '/v1/ops/giving/fees';

/**
 * TipMe's fee on a Giving gift (Giving slice 3a, Task 4), like the plan fees screen: what TipMe
 * keeps of each new gift on Free and on Pro, payment processing included. A change needs a second
 * person (a lone admin saves it alone, with an alert), is audited, and applies to new gifts only. An
 * organisation's own fee is set on its own page and overrides these.
 */
export default function GivingFeesPage() {
  const id = useId();
  const [state, setState] = useState<GivingFeeSettings | null>(null);
  const [failed, setFailed] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<ActionOutcomeState | null>(null);
  const load = useCallback(async () => {
    const result = await opsFetch<GivingFeeSettings>(PATH);
    setFailed(!result.ok);
    if (result.ok) setState(result.data);
  }, []);
  useEffect(() => {
    void opsFetch<GivingFeeSettings>(PATH).then((result) => {
      setFailed(!result.ok);
      if (result.ok) setState(result.data);
    });
  }, []);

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
  const range = `${bpsAsPercent(limits.minBps)} to ${bpsAsPercent(limits.maxBps)}`;

  const send = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    // Read before any await: React clears currentTarget once the handler yields.
    const form = event.currentTarget;
    const data = new FormData(form);
    const freeBps = percentToBps(String(data.get('free') ?? ''));
    const proBps = percentToBps(String(data.get('pro') ?? ''));
    const reason = String(data.get('reason') ?? '').trim();
    if (freeBps === null || proBps === null)
      return setError(
        `Write each fee as a percentage from ${range}, for example 5 or 4.5.`,
      );
    if (
      [freeBps, proBps].some(
        (bps) => bps < limits.minBps || bps > limits.maxBps,
      )
    )
      return setError(`Each fee must be from ${range}.`);
    if (proBps > freeBps)
      return setError('Pro’s fee can’t be higher than Free’s.');
    if (freeBps === current.freeBps && proBps === current.proBps)
      return setError('Choose fees different from the ones in use now.');
    if (reason.length < 10)
      return setError('Please write a reason of at least 10 characters.');
    setBusy(true);
    setError('');
    const answer = await opsAct<GivingFeeSettings>(PATH, {
      method: 'POST',
      body: { freeBps: String(freeBps), proBps: String(proBps), reason },
    });
    setBusy(false);
    if (answer.kind === 'refused')
      return setError(
        answer.code === 'VALIDATION_FAILED'
          ? `Check the fees: ${range}.`
          : refusalWords(answer),
      );
    form.reset();
    setOutcome(
      outcomeOf(
        answer,
        `TipMe now keeps ${bpsAsPercent(freeBps)} on Free and ${bpsAsPercent(proBps)} on Pro, for new gifts.`,
        'The fees in use stay the same until then.',
      ),
    );
    await load();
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
                · {when(row.effectiveFrom)} ·{' '}
                {row.setBy
                  ? `${staffWord(row.setBy)}${row.approvedBy ? `, approved by ${staffWord(row.approvedBy)}` : ', alone'}`
                  : 'Starting fees'}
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
