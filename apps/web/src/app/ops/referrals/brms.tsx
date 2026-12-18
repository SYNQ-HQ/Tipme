'use client';
import { useEffect, useId, useState, type FormEvent } from 'react';
import type { OpsBrmSummary } from '@tipme/contracts';
import {
  Badge,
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
import { ReasonAction } from '@/components/ops/reason-action';
import { opsAct, opsDownload, opsFetch } from '@/lib/ops-staff-api';
import { plainDay } from '@/lib/referral-dates';
import {
  lastDays,
  rangeQuery,
  referralRefusal,
} from '@/lib/referral-ops-words';
import {
  BASE,
  type Outcome,
  type Referrer,
  act,
  text,
  today,
} from './ops-referrals-helpers';

/**
 * The BRMs and their counts for a range of days (last 30 by default), read again on every `round`.
 * Shared by today's page and the poster (plan 2026-12-14-ops-poster-people).
 */
export function useBrms(round: number) {
  const [range, setRange] = useState(() => lastDays(30));
  const [rows, setRows] = useState<OpsBrmSummary[] | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void opsFetch<OpsBrmSummary[]>(`${BASE}/brms${rangeQuery(range)}`).then(
      (result) => {
        if (!live) return;
        if (result.ok) {
          setFailed(null);
          setRows(result.data);
        } else setFailed(referralRefusal(result, 'range'));
      },
    );
    return () => {
      live = false;
    };
  }, [range, round]);
  const pick = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setRange({ from: text(data, 'from'), to: text(data, 'to') });
  };
  return { range, rows, failed, pick };
}

export function Brms({
  manage,
  round,
  onOpen,
  onChanged,
}: {
  manage: boolean;
  round: number;
  onOpen: (referrer: Referrer) => void;
  onChanged: () => void;
}) {
  const id = useId();
  const { range, rows, failed, pick } = useBrms(round);
  const [outcome, setOutcome] = useState<ActionOutcomeState | null>(null);
  const [making, setMaking] = useState<{
    displayName: string;
    accountId?: string;
  } | null>(null);
  return (
    <Card className="settings-section">
      <h2>BRMs</h2>
      <p className="tm-hint">
        Counts are the stages reached between the two days, both included.
        Excluded referrals never count.
      </p>
      <form className="ops-filters" onSubmit={pick} aria-label="BRM dates">
        <InputField
          id={`${id}-from`}
          name="from"
          type="date"
          label="From"
          defaultValue={range.from}
          required
        />
        <InputField
          id={`${id}-to`}
          name="to"
          type="date"
          label="To"
          defaultValue={range.to}
          required
        />
        <Button type="submit" variant="secondary">
          Show
        </Button>
      </form>
      {manage &&
        (making ? (
          <MakeBrm
            key={making.accountId ?? making.displayName}
            displayName={making.displayName}
            accountId={making.accountId}
            onCancel={() => setMaking(null)}
            onOutcome={(state) => {
              setOutcome(state);
              setMaking(null);
              onChanged();
            }}
          />
        ) : (
          <div className="ops-actions">
            <Button
              variant="continue"
              onClick={() => setMaking({ displayName: '' })}
            >
              Make someone a BRM…
            </Button>
          </div>
        ))}
      {outcome && <ActionOutcome outcome={outcome} />}
      {failed && (
        <Slip dense tone="error" title="Couldn’t load the BRMs">
          {failed}
        </Slip>
      )}
      {!rows && !failed && <Skeleton label="Loading the BRMs" />}
      {rows?.length === 0 && (
        <EmptyWell title="No BRMs in these days" headingLevel={3}>
          <p>A BRM shows here for any day their period covers.</p>
        </EmptyWell>
      )}
      {rows && rows.length > 0 && (
        <div className="ops-table-wrap">
          <table className="ops-table ops-table--stack" aria-label="BRMs">
            <thead>
              <tr>
                <th scope="col">BRM</th>
                <th scope="col">Period</th>
                <th scope="col">Signed up</th>
                <th scope="col">Page live</th>
                <th scope="col">First tip</th>
                <th scope="col">Qualified</th>
                <th scope="col">Actions</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <BrmRow
                  key={row.accountId}
                  row={row}
                  manage={manage}
                  onOpen={onOpen}
                  onAgain={() =>
                    setMaking({
                      displayName: row.displayName,
                      accountId: row.accountId,
                    })
                  }
                  onOutcome={(state) => {
                    setOutcome(state);
                    onChanged();
                  }}
                />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

export function MakeBrm({
  displayName,
  accountId,
  onCancel,
  onOutcome,
}: {
  displayName: string;
  /** Set for "Make again": the past BRM's account, so there is no email to type. */
  accountId?: string;
  onCancel: () => void;
  onOutcome: Outcome;
}) {
  const id = useId();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const send = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const name = text(data, 'displayName');
    const startsOn = text(data, 'startsOn');
    setBusy(true);
    setError('');
    const answer = await opsAct<{ userId: string; code: string | null }>(
      `${BASE}/brms`,
      {
        method: 'POST',
        body: accountId
          ? { accountId, displayName: name, startsOn }
          : { email: text(data, 'email'), displayName: name, startsOn },
      },
    );
    setBusy(false);
    if (answer.kind === 'refused')
      return setError(referralRefusal(answer, 'make'));
    const code = answer.kind === 'done' ? answer.data.code : null;
    onOutcome(
      outcomeOf(
        answer,
        `${name} is a BRM from ${plainDay(startsOn)}.${code ? ` Their code is ${code}.` : ''}`,
      ),
    );
  };
  return (
    <form
      className="ops-reason"
      aria-label="Make someone a BRM"
      onSubmit={(event) => void send(event)}
    >
      {accountId ? (
        <p>Making {displayName} a BRM again. They get a new period.</p>
      ) : (
        <InputField
          id={`${id}-email`}
          name="email"
          type="email"
          label="Their email address"
          hint="The account’s confirmed email."
          autoComplete="off"
          required
          autoFocus
        />
      )}
      <InputField
        id={`${id}-name`}
        name="displayName"
        label="Name staff see"
        hint="Shown to staff and in the CSV for HR. 1 to 80 characters."
        defaultValue={displayName}
        maxLength={80}
        required
        autoFocus={Boolean(accountId)}
      />
      <InputField
        id={`${id}-starts`}
        name="startsOn"
        type="date"
        label="Starts on"
        defaultValue={today()}
        required
      />
      {error && (
        <Slip dense tone="error" title="Not done">
          {error}
        </Slip>
      )}
      <div className="ops-actions">
        <Button
          type="submit"
          variant="continue"
          disabled={busy}
          aria-busy={busy}
        >
          Make BRM
        </Button>
        <Button variant="quiet" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

function BrmRow({
  row,
  manage,
  onOpen,
  onAgain,
  onOutcome,
}: {
  row: OpsBrmSummary;
  manage: boolean;
  onOpen: (referrer: Referrer) => void;
  onAgain: () => void;
  onOutcome: Outcome;
}) {
  return (
    <tr>
      <td data-label="BRM">
        <strong>{row.displayName}</strong>
        <br />
        <span className="ops-mono">{row.code || 'No code yet'}</span>{' '}
        {row.code && !row.codeActive && <Badge>Code off</Badge>}
      </td>
      <td data-label="Period">
        {plainDay(row.startsOn)} to {row.endsOn ? plainDay(row.endsOn) : 'now'}
      </td>
      <td data-label="Signed up">{row.counts.signedUp}</td>
      <td data-label="Page live">{row.counts.pageLive}</td>
      <td data-label="First tip">{row.counts.firstTip}</td>
      <td data-label="Qualified">{row.counts.qualified}</td>
      <td data-label="Actions" className="ops-table__action">
        <BrmActions
          row={row}
          manage={manage}
          onOpen={onOpen}
          onAgain={onAgain}
          onOutcome={onOutcome}
        />
      </td>
    </tr>
  );
}

/** One BRM's actions: their referrals, the CSV for HR, End or Make again, a custom code, code off. */
export function BrmActions({
  row,
  manage,
  onOpen,
  onAgain,
  onOutcome,
}: {
  row: OpsBrmSummary;
  manage: boolean;
  onOpen: (referrer: Referrer) => void;
  onAgain: () => void;
  onOutcome: Outcome;
}) {
  const id = useId();
  const [form, setForm] = useState<'end' | 'code' | null>(null);
  const [error, setError] = useState('');
  const [csv, setCsv] = useState('');
  const download = async () => {
    setCsv('');
    const result = await opsDownload(
      `${BASE}/brms/${row.accountId}/export.csv`,
      'tipme-brm-referrals.csv',
    );
    if (!result.ok)
      setCsv(
        referralRefusal(
          { status: result.status ?? 0, code: result.code ?? 'NETWORK' },
          'referrer',
        ),
      );
  };
  const send = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setError('');
    const problem =
      form === 'end'
        ? text(data, 'reason').length < 10
          ? 'Please write a reason of at least 10 characters.'
          : await act(
              `${BASE}/brms/${row.accountId}/end`,
              { endsOn: text(data, 'endsOn'), reason: text(data, 'reason') },
              'end',
              `${row.displayName}’s BRM period ends ${plainDay(text(data, 'endsOn'))}. Their link keeps working.`,
              onOutcome,
            )
        : await act(
            `${BASE}/brms/${row.accountId}/code`,
            { code: text(data, 'code') },
            'code',
            `${row.displayName}’s code is now ${text(data, 'code').toUpperCase()}. The old one no longer records anything.`,
            onOutcome,
          );
    if (problem) setError(problem);
    else setForm(null);
  };
  return (
    <>
      <div className="ops-actions">
        <Button
          variant="secondary"
          onClick={() => onOpen({ id: row.accountId, label: row.displayName })}
        >
          View referrals
        </Button>
        <Button variant="secondary" onClick={() => void download()}>
          Download CSV
        </Button>
        {manage && !form && (
          <>
            {row.endsOn ? (
              <Button variant="quiet" onClick={onAgain}>
                Make again…
              </Button>
            ) : (
              <Button variant="quiet" onClick={() => setForm('end')}>
                End…
              </Button>
            )}
            <Button variant="quiet" onClick={() => setForm('code')}>
              Custom code…
            </Button>
          </>
        )}
        {/* In the row's actions: opened, its form takes the full width under the buttons. */}
        {manage && !form && row.codeActive && row.codeId && (
          <SwitchCodeOff
            codeId={row.codeId}
            code={row.code}
            onOutcome={onOutcome}
          />
        )}
      </div>
      {csv && (
        <Slip dense tone="error" title="Not downloaded">
          {csv}
        </Slip>
      )}
      {manage && form && (
        <form
          className="ops-reason"
          aria-label={form === 'end' ? 'End BRM period' : 'Custom code'}
          onSubmit={(event) => void send(event)}
        >
          {form === 'end' ? (
            <>
              <InputField
                id={`${id}-ends`}
                name="endsOn"
                type="date"
                label="Last day"
                defaultValue={today()}
                required
              />
              <TextareaField
                id={`${id}-reason`}
                name="reason"
                label="Why end it now?"
                hint="Recorded in the audit log with your name and the time."
                minLength={10}
                maxLength={500}
                required
              />
            </>
          ) : (
            <InputField
              id={`${id}-code`}
              name="code"
              label="New code"
              hint="4 to 20 letters, digits or hyphens. The old code stops recording; a code never repeats."
              minLength={4}
              maxLength={20}
              autoComplete="off"
              required
              autoFocus
            />
          )}
          {error && (
            <Slip dense tone="error" title="Not done">
              {error}
            </Slip>
          )}
          <div className="ops-actions">
            <Button type="submit" variant="continue">
              {form === 'end' ? 'End BRM period' : 'Set code'}
            </Button>
            <Button
              variant="quiet"
              onClick={() => {
                setForm(null);
                setError('');
              }}
            >
              Cancel
            </Button>
          </div>
        </form>
      )}
    </>
  );
}

/** Stops a code recording new referrals (any referrer's, not only a BRM's); one person's call. */
export function SwitchCodeOff({
  codeId,
  code,
  onOutcome,
}: {
  codeId: string;
  code: string;
  onOutcome: Outcome;
}) {
  return (
    <ReasonAction
      open="Switch code off…"
      field="Why switch this code off?"
      submit="Switch off"
      variant="quiet"
      onSubmit={(reason) =>
        act(
          `${BASE}/codes/${codeId}/off`,
          { reason },
          'off',
          `${code} is off. Opening it records nothing; referrals already made still count.`,
          onOutcome,
        )
      }
    />
  );
}
