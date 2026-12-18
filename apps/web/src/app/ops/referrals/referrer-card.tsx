'use client';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import type { OpsReferralRow } from '@tipme/contracts';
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
  type ActionOutcomeState,
} from '@/components/ops/action-outcome';
import { ReasonAction } from '@/components/ops/reason-action';
import { opsFetch } from '@/lib/ops-staff-api';
import { stageDay } from '@/lib/referral-dates';
import {
  STAGE_PICKS,
  opsStageSay,
  stageCounts,
  withStage,
  type StagePick,
} from '@/lib/referral-stages';
import {
  BASIS_WORDS,
  FLAG_WORDS,
  referralRefusal,
} from '@/lib/referral-ops-words';
import {
  BASE,
  type Outcome,
  type Referrer,
  act,
  personName,
  text,
} from './ops-referrals-helpers';
import { SwitchCodeOff } from './brms';

export function ReferrerCard({
  manage,
  referrer,
  round,
  onPick,
  onChanged,
  heading,
}: {
  manage: boolean;
  referrer: Referrer | null;
  round: number;
  onPick: (referrer: Referrer) => void;
  onChanged: () => void;
  heading: React.RefObject<HTMLHeadingElement | null>;
}) {
  const id = useId();
  const [read, setRead] = useState<{
    id: string;
    rows: OpsReferralRow[] | null;
    error: string | null;
  } | null>(null);
  const [outcome, setOutcome] = useState<ActionOutcomeState | null>(null);
  // The stage filter (owner approved 18 Dec 2026, board F2), kept with the referrer it was picked
  // for: another referrer starts on All. A reload after an action keeps it.
  const [stagePick, setStagePick] = useState<{
    id: string;
    pick: StagePick;
  } | null>(null);
  const stageSelect = useRef<HTMLSelectElement>(null);
  useEffect(() => {
    if (!referrer) return;
    let live = true;
    void opsFetch<OpsReferralRow[]>(`${BASE}/referrers/${referrer.id}`).then(
      (result) => {
        if (!live) return;
        setRead({
          id: referrer.id,
          rows: result.ok ? result.data : null,
          error: result.ok ? null : referralRefusal(result, 'referrer'),
        });
      },
    );
    return () => {
      live = false;
    };
  }, [referrer, round]);
  const look = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const account = text(new FormData(event.currentTarget), 'account');
    if (account)
      onPick({ id: account, label: `account …${account.slice(-6)}` });
  };
  const shown = referrer && read?.id === referrer.id ? read : null;
  const pick: StagePick =
    referrer && stagePick?.id === referrer.id ? stagePick.pick : 'all';
  const pickStage = (value: StagePick) =>
    referrer && setStagePick({ id: referrer.id, pick: value });
  // Every referral comes in one answer (no paging), so the counts and the list are worked out here.
  const allRows = shown?.rows ?? [];
  const counts = stageCounts(allRows);
  const listed = withStage(allRows, pick);
  // The live codes their referrals came through, once each: staff can switch any of them off.
  const liveCodes = [
    ...new Map(
      (shown?.rows ?? [])
        .filter((row) => row.referrerCodeActive)
        .map((row) => [row.referrerCodeId, row.referrerCode] as const),
    ),
  ];
  const done: Outcome = (state) => {
    setOutcome(state);
    onChanged();
  };
  return (
    <Card className="settings-section">
      <h2 ref={heading} tabIndex={-1}>
        A referrer’s referrals
      </h2>
      <form
        className="ops-filters"
        onSubmit={look}
        aria-label="Find a referrer"
      >
        <InputField
          id={`${id}-account`}
          name="account"
          label="Account id"
          hint="Copy it from People, or open a BRM or a flag."
          autoComplete="off"
        />
        {referrer && allRows.length > 0 && (
          // Each referral once, under the furthest stage it reached; an excluded one stays under its
          // stage with its badge. Changes the list at once; Show referrals still loads a referrer.
          <div className="tm-field">
            <label htmlFor={`${id}-stage`}>Stage</label>
            <p id={`${id}-stage-hint`} className="tm-hint">
              By the furthest stage reached. Changes the list at once.
            </p>
            <select
              ref={stageSelect}
              id={`${id}-stage`}
              className="tm-input"
              aria-describedby={`${id}-stage-hint`}
              value={pick}
              onChange={(event) => pickStage(event.target.value as StagePick)}
            >
              {STAGE_PICKS.map((stage) => (
                <option key={stage.value} value={stage.value}>
                  {`${stage.full} · ${counts[stage.value]}`}
                </option>
              ))}
            </select>
          </div>
        )}
        <Button type="submit" variant="secondary">
          Show referrals
        </Button>
      </form>
      {outcome && <ActionOutcome outcome={outcome} />}
      {referrer && !shown && <Skeleton label="Loading the referrals" />}
      {shown?.error && (
        <Slip dense tone="error" title="Couldn’t load the referrals">
          {shown.error}
        </Slip>
      )}
      {manage &&
        liveCodes.map(([codeId, code]) => (
          <div
            key={codeId}
            role="group"
            aria-label={`Code ${code}`}
            className="ops-actions"
          >
            <span>
              Code <span className="ops-mono">{code}</span>
            </span>
            <SwitchCodeOff codeId={codeId} code={code} onOutcome={done} />
          </div>
        ))}
      {referrer && shown?.rows?.length === 0 && (
        <EmptyWell title={`No referrals by ${referrer.label}`} headingLevel={3}>
          <p>Everyone who signs up through their link appears here.</p>
        </EmptyWell>
      )}
      {referrer && allRows.length > 0 && (
        <p role="status" className="tm-hint ops-referrals-say">
          {opsStageSay(pick, listed.length, counts.all)}
        </p>
      )}
      {referrer && allRows.length > 0 && listed.length === 0 && (
        <div className="ops-referrals-none">
          <h3>No referrals at this stage</h3>
          <p className="tm-hint">Pick another stage, or All.</p>
          <Button
            variant="secondary"
            onClick={() => {
              pickStage('all');
              stageSelect.current?.focus();
            }}
          >
            Show all
          </Button>
        </div>
      )}
      {referrer && listed.length > 0 && (
        <div className="ops-table-wrap">
          <table
            className="ops-table ops-table--stack"
            aria-label={`Referrals by ${referrer.label}`}
          >
            <thead>
              <tr>
                <th scope="col">Person</th>
                <th scope="col">How</th>
                <th scope="col">Signed up</th>
                <th scope="col">Page live</th>
                <th scope="col">First tip</th>
                <th scope="col">Qualified</th>
                <th scope="col">Flags</th>
                <th scope="col">Actions</th>
              </tr>
            </thead>
            <tbody>
              {listed.map((row) => (
                <tr key={row.id}>
                  <td data-label="Person">
                    <strong>{personName(row)}</strong>{' '}
                    {row.kind === 'business' && <Badge>Business</Badge>}{' '}
                    {row.excluded && <Badge>Excluded</Badge>}
                  </td>
                  <td data-label="How">{BASIS_WORDS[row.basis]}</td>
                  <td data-label="Signed up">{stageDay(row.signedUpAt)}</td>
                  <td data-label="Page live">{stageDay(row.pageLiveAt)}</td>
                  <td data-label="First tip">{stageDay(row.firstTipAt)}</td>
                  <td data-label="Qualified">{stageDay(row.qualifiedAt)}</td>
                  <td data-label="Flags">
                    <FlagList row={row} />
                  </td>
                  <td data-label="Actions" className="ops-table__action">
                    {manage && !row.excluded ? (
                      <div className="ops-actions">
                        <Exclude row={row} onOutcome={done} />
                        <Reassign row={row} onOutcome={done} />
                      </div>
                    ) : (
                      '—'
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

export function FlagList({
  row,
  open = false,
}: {
  row: OpsReferralRow;
  open?: boolean;
}) {
  const flags = open ? row.flags.filter((f) => !f.clearedAt) : row.flags;
  if (flags.length === 0) return <>None</>;
  return (
    <ul className="ops-referral-flags">
      {flags.map((flag) => (
        <li key={flag.id}>
          {FLAG_WORDS[flag.kind] ?? flag.kind}
          {flag.clearedAt && <span className="tm-hint"> (looked at)</span>}
        </li>
      ))}
    </ul>
  );
}

export function Exclude({
  row,
  onOutcome,
}: {
  row: OpsReferralRow;
  onOutcome: Outcome;
}) {
  return (
    <ReasonAction
      open="Exclude…"
      field="Why exclude this referral?"
      submit="Ask to exclude"
      hint="A second person approves this. Recorded in the audit log with your name and the time."
      onSubmit={(reason) =>
        act(
          `${BASE}/attributions/${row.id}/exclude`,
          { reason },
          'exclude',
          `${personName(row)} is excluded: it no longer counts anywhere.`,
          onOutcome,
        )
      }
    />
  );
}

function Reassign({
  row,
  onOutcome,
}: {
  row: OpsReferralRow;
  onOutcome: Outcome;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  if (!open)
    return (
      <Button variant="quiet" onClick={() => setOpen(true)}>
        Change referrer…
      </Button>
    );
  const send = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const reason = text(data, 'reason');
    if (reason.length < 10)
      return setError('Please write a reason of at least 10 characters.');
    setBusy(true);
    setError('');
    // The HTTP body says `toCode`; the API keeps it as `toCodeText` in the approval request.
    const problem = await act(
      `${BASE}/attributions/${row.id}/reassign`,
      { toCode: text(data, 'toCode'), reason },
      'reassign',
      `${personName(row)} is now credited to ${text(data, 'toCode').toUpperCase()}.`,
      onOutcome,
    );
    setBusy(false);
    if (problem) setError(problem);
    else setOpen(false);
  };
  return (
    <form
      className="ops-reason"
      aria-label="Change referrer"
      onSubmit={(event) => void send(event)}
    >
      <InputField
        id={`${id}-code`}
        name="toCode"
        label="Their new referrer’s code"
        hint="A live code. How the referral was made stays as it was."
        minLength={4}
        maxLength={20}
        autoComplete="off"
        required
        autoFocus
      />
      <TextareaField
        id={`${id}-reason`}
        name="reason"
        label="Why change the referrer?"
        hint="A second person approves this. Recorded in the audit log with your name and the time."
        minLength={10}
        maxLength={500}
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
          Ask to change
        </Button>
        <Button
          variant="quiet"
          onClick={() => {
            setOpen(false);
            setError('');
          }}
        >
          Cancel
        </Button>
      </div>
    </form>
  );
}
