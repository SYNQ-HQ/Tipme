'use client';
import { useCallback, useEffect, useId, useState, type FormEvent } from 'react';
import type { GivingLimitSettings } from '@tipme/contracts';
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
import { Money } from '@/components/money';
import { waitWords } from '@/lib/giving/settlement-ops';
import { refusalWords } from '@/lib/ops-answers';
import { staffWord, when } from '@/lib/ops-client';
import { opsAct, opsFetch } from '@/lib/ops-staff-api';

const PATH = '/v1/ops/giving/limits';

/** The four limits, in screen order; the bounds are the server's, said in each hint. */
const FIELDS = [
  {
    name: 'dailyLimitMinor',
    label: 'Daily withdrawal limit (₦)',
    hint: '₦10,000 to ₦50,000,000 a day, per organisation.',
    money: true,
  },
  {
    name: 'firstWithdrawalCapMinor',
    label: 'First withdrawal limit (₦)',
    hint: 'From the minimum withdrawal up to the daily limit.',
    money: true,
  },
  {
    name: 'allowanceMinor',
    label: 'Allowance with no wait (₦)',
    hint: 'The first gifts an organisation gets arrive with no wait. 0 turns it off.',
    money: true,
  },
  {
    name: 'delayHours',
    label: 'Release wait (hours)',
    hint: '0 to 168. It halves for each clean day an organisation has.',
  },
] as const;

/** Whole naira typed by staff, as minor units; null when it isn't a whole amount. */
const nairaToMinor = (text: string): string | null => {
  const clean = text.replace(/[₦,\s]/g, '');
  return /^(0|[1-9][0-9]{0,9})$/.test(clean) ? `${clean}00` : null;
};
const minorToNaira = (minor: string) => String(BigInt(minor) / BigInt(100));

/**
 * The limits on an organisation's gifts (Giving slice 3a, Task 4), like You collect's settings:
 * the daily and first-withdrawal limits, the no-wait allowance and the release wait. A change needs
 * a second person (a lone admin saves it alone, with an alert), is audited, and applies to gifts
 * that settle after it.
 */
export default function GivingLimitsPage() {
  const id = useId();
  const [state, setState] = useState<GivingLimitSettings | null>(null);
  const [failed, setFailed] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<ActionOutcomeState | null>(null);
  const load = useCallback(async () => {
    const result = await opsFetch<GivingLimitSettings>(PATH);
    setFailed(!result.ok);
    if (result.ok) setState(result.data);
  }, []);
  useEffect(() => {
    void opsFetch<GivingLimitSettings>(PATH).then((result) => {
      setFailed(!result.ok);
      if (result.ok) setState(result.data);
    });
  }, []);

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
    const body: Record<string, unknown> = {};
    for (const field of FIELDS) {
      const text = String(data.get(field.name) ?? '').trim();
      if ('money' in field) {
        const minor = nairaToMinor(text);
        if (minor === null)
          return setError(`${field.label}: write a whole amount in naira.`);
        body[field.name] = minor;
      } else {
        if (!/^[0-9]{1,3}$/.test(text))
          return setError(`${field.label}: write a whole number.`);
        body[field.name] = Number(text);
      }
    }
    const reason = String(data.get('reason') ?? '').trim();
    if (reason.length < 10)
      return setError('Please write a reason of at least 10 characters.');
    body['reason'] = reason;
    setBusy(true);
    setError('');
    const answer = await opsAct<GivingLimitSettings>(PATH, {
      method: 'POST',
      body,
    });
    setBusy(false);
    if (answer.kind === 'refused')
      return setError(
        answer.code === 'VALIDATION_FAILED' || answer.code === 'INVALID_INPUT'
          ? 'Check the values against their limits, and that they differ from the ones in force.'
          : refusalWords(answer),
      );
    setOutcome(
      outcomeOf(
        answer,
        'The new limits are in force now, for gifts that settle from here on.',
        'The limits in force stay the same until then.',
      ),
    );
    await load();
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
                {row.setBy
                  ? `${staffWord(row.setBy)}${row.approvedBy ? `, approved by ${staffWord(row.approvedBy)}` : ', alone'}`
                  : 'Starting limits'}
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
