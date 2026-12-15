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
import { Money } from '@/components/money';
import { useOpsPosterOn } from '@/components/ops/ops-poster-frame';
import {
  GIVING_LIMIT_FIELDS as FIELDS,
  minorToNaira,
  type GivingLimitName,
} from '@/lib/giving/ops-giving-checks';
import { waitWords } from '@/lib/giving/settlement-ops';
import { when } from '@/lib/ops-client';
import { settingWho } from '../giving-who';
import { PosterGivingLimits } from './poster-giving-limits';
import { useGivingLimitChange, useGivingLimits } from './use-giving-limits';

/**
 * The limits on an organisation's gifts (Giving slice 3a, Task 4), like You collect's settings:
 * the daily and first-withdrawal limits, the no-wait allowance and the release wait. A change needs
 * a second person (a lone admin saves it alone, with an alert), is audited, and applies to gifts
 * that settle after it.
 */
export default function GivingLimitsPage() {
  // The dashboard_poster switch on: the poster Giving limits (plan 2026-12-14-ops-poster-giving),
  // with the same read, checks and request.
  if (useOpsPosterOn()) return <PosterGivingLimits />;
  return <TodaysGivingLimits />;
}

function TodaysGivingLimits() {
  const id = useId();
  const { state, failed, load } = useGivingLimits();
  const { error, busy, outcome, send: change } = useGivingLimitChange(load);

  if (failed)
    return (
      <section className="dashboard-section ops-page-body">
        <h1>Giving limits</h1>
        <LoadFailed dense title="Couldn’t load the limits" onRetry={load}>
          Your role may not include them, or the connection failed.
        </LoadFailed>
      </section>
    );
  if (!state)
    return (
      <section className="dashboard-section ops-page-body">
        <h1>Giving limits</h1>
        <Skeleton label="Loading the limits" />
      </section>
    );
  const { current } = state;

  const send = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const values = { reason: String(data.get('reason') ?? '') } as Record<
      GivingLimitName | 'reason',
      string
    >;
    for (const field of FIELDS)
      values[field.name] = String(data.get(field.name) ?? '');
    await change(values);
  };

  return (
    <section className="dashboard-section ops-page-body">
      <h1>Giving limits</h1>
      <Card className="settings-section">
        <h2>In force</h2>
        <p className="tm-hint">
          {current.effectiveFrom
            ? `In force since ${when(current.effectiveFrom)}.`
            : 'TipMe’s starting limits (none set here yet).'}{' '}
          The minimum withdrawal is <Money minor={state.minWithdrawalMinor} />.
        </p>
        <dl className="ops-facts">
          <div>
            <dt>Daily limit</dt>
            <dd>
              <Money minor={current.dailyLimitMinor} />
            </dd>
          </div>
          <div>
            <dt>First withdrawal</dt>
            <dd>
              <Money minor={current.firstWithdrawalCapMinor} />
            </dd>
          </div>
          <div>
            <dt>No-wait allowance</dt>
            <dd>
              <Money minor={current.allowanceMinor} />
            </dd>
          </div>
          <div>
            <dt>Release wait</dt>
            <dd>{waitWords(current.delayHours)}</dd>
          </div>
        </dl>
        {outcome && <ActionOutcome outcome={outcome} />}
        {state.waitingRequestId && !outcome && (
          <Slip dense tone="waiting" title="Waiting for a second person">
            A change is waiting in Approvals. The limits haven’t changed yet.
          </Slip>
        )}
        <form className="ops-reason" onSubmit={(e) => void send(e)} noValidate>
          {FIELDS.map((field) => (
            <InputField
              key={field.name}
              id={`${id}-${field.name}`}
              name={field.name}
              label={field.label}
              hint={field.hint}
              inputMode="numeric"
              defaultValue={
                'money' in field
                  ? minorToNaira(String(current[field.name]))
                  : String(current[field.name])
              }
            />
          ))}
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
                  Daily <Money minor={row.dailyLimitMinor} />, first{' '}
                  <Money minor={row.firstWithdrawalCapMinor} />, allowance{' '}
                  <Money minor={row.allowanceMinor} />,{' '}
                  {waitWords(row.delayHours).toLowerCase()}
                </strong>{' '}
                · {when(row.effectiveFrom)} ·{' '}
                {settingWho(row, 'Starting limits')}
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
