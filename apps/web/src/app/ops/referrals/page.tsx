'use client';
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import type {
  OpsBrmSummary,
  OpsReferralRow,
  ReferralSettings,
} from '@tipme/contracts';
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
import { LoadFailed } from '@/components/dashboard/load-failed';
import { Money } from '@/components/money';
import {
  ActionOutcome,
  outcomeOf,
  type ActionOutcomeState,
} from '@/components/ops/action-outcome';
import { ReasonAction } from '@/components/ops/reason-action';
import { can, useOpsAccess, when } from '@/lib/ops-client';
import { opsAct, opsDownload, opsFetch } from '@/lib/ops-staff-api';
import {
  BASIS_WORDS,
  FLAG_WORDS,
  lastDays,
  nairaInput,
  rangeQuery,
  referralRefusal,
  type ReferralAsk,
} from '@/lib/referral-ops-words';

const BASE = '/v1/ops/referrals';
type Outcome = (state: ActionOutcomeState) => void;
type Referrer = { id: string; label: string };

/** 1 Dec 2026, a calendar day as staff read it. */
const day = (date: string) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
/** The Lagos date of a stage, or "Not yet". */
const stageDay = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleDateString('en-GB', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        timeZone: 'Africa/Lagos',
      })
    : 'Not yet';
const today = () => lastDays(1).to;
const personName = (row: OpsReferralRow) =>
  row.name === null
    ? 'No page yet'
    : row.kind === 'person'
      ? `@${row.name}`
      : row.name;
const text = (data: FormData, name: string) =>
  String(data.get(name) ?? '').trim();

/** Sends one change and says what it came to: done, done alone, or waiting for a second person. */
async function act(
  path: string,
  body: object,
  ask: ReferralAsk,
  done: string,
  onOutcome: Outcome,
): Promise<string | null> {
  const answer = await opsAct(path, { method: 'POST', body });
  if (answer.kind === 'refused') return referralRefusal(answer, ask);
  onOutcome(outcomeOf(answer, done));
  return null;
}

/**
 * Ops → Referrals (spec 2026-12-08-referral-links-design §8). Everyone here holds `referrals.view`:
 * BRMs and their counts by date range, any referrer's referrals with basis, stages and flags, the
 * flag queue, the qualifying rule and a BRM's CSV for HR. Changes need `referrals.manage`; without
 * it their controls are not drawn (the server checks every call anyway). Excluding a referral and
 * changing its referrer wait for a second person. No rewards are worked out anywhere here.
 */
export default function ReferralsOpsPage() {
  const access = useOpsAccess();
  const manage = can(access, 'referrals.manage');
  const [referrer, setReferrer] = useState<Referrer | null>(null);
  // Any change: the BRM counts, the open referrer and the flag queue read again.
  const [round, setRound] = useState(0);
  const changed = useCallback(() => setRound((n) => n + 1), []);
  const referrerCard = useRef<HTMLHeadingElement>(null);
  const open = (next: Referrer) => {
    setReferrer(next);
    requestAnimationFrame(() => referrerCard.current?.focus());
  };
  return (
    <section className="dashboard-section ops-page-body ops-referrals">
      <h1>Referrals</h1>
      <p>
        Brand relationship managers (BRMs) and their counts, anyone’s referrals,
        the flags to look at and when a referral qualifies. Nothing here works
        out a reward.
      </p>
      <Brms manage={manage} round={round} onOpen={open} onChanged={changed} />
      <ReferrerCard
        manage={manage}
        referrer={referrer}
        round={round}
        onPick={open}
        onChanged={changed}
        heading={referrerCard}
      />
      <Flags manage={manage} round={round} onOpen={open} onChanged={changed} />
      <Rule manage={manage} />
    </section>
  );
}

/* BRMs */

function Brms({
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
  const [range, setRange] = useState(() => lastDays(30));
  const [rows, setRows] = useState<OpsBrmSummary[] | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<ActionOutcomeState | null>(null);
  const [making, setMaking] = useState<{
    displayName: string;
    accountId?: string;
  } | null>(null);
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

function MakeBrm({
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
        `${name} is a BRM from ${day(startsOn)}.${code ? ` Their code is ${code}.` : ''}`,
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
        <p>
          Making {displayName} a BRM again. They get a new period and keep their
          code.
        </p>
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
              `${row.displayName}’s BRM period ends ${day(text(data, 'endsOn'))}. Their link keeps working.`,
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
    <tr>
      <td data-label="BRM">
        <strong>{row.displayName}</strong>
        <br />
        <span className="ops-mono">{row.code || 'No code yet'}</span>{' '}
        {row.code && !row.codeActive && <Badge>Code off</Badge>}
      </td>
      <td data-label="Period">
        {day(row.startsOn)} to {row.endsOn ? day(row.endsOn) : 'now'}
      </td>
      <td data-label="Signed up">{row.counts.signedUp}</td>
      <td data-label="Page live">{row.counts.pageLive}</td>
      <td data-label="Qualified">{row.counts.qualified}</td>
      <td data-label="Actions" className="ops-table__action">
        <div className="ops-actions">
          <Button
            variant="secondary"
            onClick={() =>
              onOpen({ id: row.accountId, label: row.displayName })
            }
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
      </td>
    </tr>
  );
}

/* One referrer's referrals */

/** Stops a code recording new referrals (any referrer's, not only a BRM's); one person's call. */
function SwitchCodeOff({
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

function ReferrerCard({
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
      {referrer && shown?.rows && shown.rows.length > 0 && (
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
                <th scope="col">Qualified</th>
                <th scope="col">Flags</th>
                <th scope="col">Actions</th>
              </tr>
            </thead>
            <tbody>
              {shown.rows.map((row) => (
                <tr key={row.id}>
                  <td data-label="Person">
                    <strong>{personName(row)}</strong>{' '}
                    {row.kind === 'business' && <Badge>Business</Badge>}{' '}
                    {row.excluded && <Badge>Excluded</Badge>}
                  </td>
                  <td data-label="How">{BASIS_WORDS[row.basis]}</td>
                  <td data-label="Signed up">{stageDay(row.signedUpAt)}</td>
                  <td data-label="Page live">{stageDay(row.pageLiveAt)}</td>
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

function FlagList({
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

function Exclude({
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

/* The flag queue */

function Flags({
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
  const [rows, setRows] = useState<OpsReferralRow[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [outcome, setOutcome] = useState<ActionOutcomeState | null>(null);
  const show = useCallback(
    (result: Awaited<ReturnType<typeof opsFetch<OpsReferralRow[]>>>) => {
      setFailed(!result.ok);
      if (result.ok) setRows(result.data);
    },
    [],
  );
  const load = useCallback(
    async () => show(await opsFetch<OpsReferralRow[]>(`${BASE}/flags`)),
    [show],
  );
  useEffect(() => {
    void opsFetch<OpsReferralRow[]>(`${BASE}/flags`).then(show);
  }, [show, round]);
  const done: Outcome = (state) => {
    setOutcome(state);
    onChanged();
  };
  return (
    <Card className="settings-section">
      <h2>Flags to look at</h2>
      <p className="tm-hint">
        A flag never blocks anyone, and the referrer is never told. Clear it
        once you’ve looked, or exclude the referral.
      </p>
      {outcome && <ActionOutcome outcome={outcome} />}
      {failed && (
        <LoadFailed dense title="Couldn’t load the flags" onRetry={load}>
          Your role may not include them, or the connection failed.
        </LoadFailed>
      )}
      {!rows && !failed && <Skeleton label="Loading the flags" />}
      {rows?.length === 0 && (
        <EmptyWell title="No flags to look at" headingLevel={3}>
          <p>New flags appear here as referrals come in.</p>
        </EmptyWell>
      )}
      {rows && rows.length > 0 && (
        <div className="ops-table-wrap">
          <table
            className="ops-table ops-table--stack"
            aria-label="Flags to look at"
          >
            <thead>
              <tr>
                <th scope="col">Person</th>
                <th scope="col">Referrer</th>
                <th scope="col">Flags</th>
                <th scope="col">Raised</th>
                <th scope="col">Actions</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const open = row.flags.filter((flag) => !flag.clearedAt);
                return (
                  <tr key={row.id}>
                    <td data-label="Person">
                      <strong>{personName(row)}</strong>
                      <br />
                      <span className="tm-hint">{BASIS_WORDS[row.basis]}</span>
                    </td>
                    <td data-label="Referrer">
                      <span className="ops-mono">{row.referrerCode}</span>
                      <br />
                      <Button
                        variant="quiet"
                        onClick={() =>
                          onOpen({
                            id: row.referrerId,
                            label: `code ${row.referrerCode}`,
                          })
                        }
                      >
                        View referrer
                      </Button>
                    </td>
                    <td data-label="Flags">
                      <FlagList row={row} open />
                    </td>
                    <td data-label="Raised">
                      {open[0] ? when(open[0].raisedAt) : '—'}
                    </td>
                    <td data-label="Actions" className="ops-table__action">
                      {manage ? (
                        <div className="ops-actions">
                          {open.map((flag) => (
                            <ReasonAction
                              key={flag.id}
                              open={`Clear the ${FLAG_WORDS[flag.kind] ?? flag.kind} flag…`}
                              field="Why clear this flag?"
                              submit="Clear flag"
                              onSubmit={(reason) =>
                                act(
                                  `${BASE}/flags/${flag.id}/clear`,
                                  { reason },
                                  'clear',
                                  `Cleared the ${FLAG_WORDS[flag.kind] ?? flag.kind} flag on ${personName(row)}.`,
                                  done,
                                )
                              }
                            />
                          ))}
                          <Exclude row={row} onOutcome={done} />
                          {row.referrerCodeActive && (
                            <SwitchCodeOff
                              codeId={row.referrerCodeId}
                              code={row.referrerCode}
                              onOutcome={done}
                            />
                          )}
                        </div>
                      ) : (
                        '—'
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

/* The qualifying rule */

function Rule({ manage }: { manage: boolean }) {
  const id = useId();
  const [rule, setRule] = useState<ReferralSettings | null>(null);
  const [failed, setFailed] = useState(false);
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<ActionOutcomeState | null>(null);
  const show = useCallback(
    (result: Awaited<ReturnType<typeof opsFetch<ReferralSettings>>>) => {
      setFailed(!result.ok);
      if (result.ok) setRule(result.data);
    },
    [],
  );
  const load = useCallback(
    async () => show(await opsFetch<ReferralSettings>(`${BASE}/settings`)),
    [show],
  );
  useEffect(() => {
    void opsFetch<ReferralSettings>(`${BASE}/settings`).then(show);
  }, [show]);
  const send = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const minTips = Number(text(data, 'minTips'));
    const windowDays = Number(text(data, 'windowDays'));
    const minTotalMinor = nairaInput(text(data, 'total'));
    const reason = text(data, 'reason');
    if (
      !Number.isInteger(minTips) ||
      !Number.isInteger(windowDays) ||
      minTotalMinor === null ||
      reason.length < 10
    )
      return setError(
        referralRefusal({ status: 400, code: 'VALIDATION_FAILED' }, 'settings'),
      );
    setBusy(true);
    setError('');
    const answer = await opsAct<ReferralSettings>(`${BASE}/settings`, {
      method: 'POST',
      body: { minTips, minTotalMinor, windowDays, reason },
    });
    setBusy(false);
    if (answer.kind === 'refused')
      return setError(referralRefusal(answer, 'settings'));
    setOutcome(
      outcomeOf(
        answer,
        'The new rule applies to referrals that haven’t qualified yet.',
      ),
    );
    setEditing(false);
    await load();
  };
  return (
    <Card className="settings-section">
      <h2>When a referral qualifies</h2>
      {failed && (
        <LoadFailed dense title="Couldn’t load the rule" onRetry={load}>
          Your role may not include it, or the connection failed.
        </LoadFailed>
      )}
      {!rule && !failed && <Skeleton label="Loading the rule" />}
      {rule && (
        <p>
          At least {rule.minTips} {rule.minTips === 1 ? 'tip' : 'tips'}{' '}
          totalling at least <Money minor={rule.minTotalMinor} /> within{' '}
          {rule.windowDays} days of sign-up, none of them refunded or disputed.
        </p>
      )}
      {outcome && <ActionOutcome outcome={outcome} />}
      {manage && rule && !editing && (
        <div className="ops-actions">
          <Button variant="secondary" onClick={() => setEditing(true)}>
            Change the rule…
          </Button>
        </div>
      )}
      {manage && rule && editing && (
        <form
          className="ops-reason"
          aria-label="Change the rule"
          onSubmit={(event) => void send(event)}
          noValidate
        >
          <InputField
            id={`${id}-tips`}
            name="minTips"
            label="Tips needed"
            hint="1 to 50."
            inputMode="numeric"
            defaultValue={String(rule.minTips)}
          />
          <InputField
            id={`${id}-total`}
            name="total"
            label="Their total, in naira"
            hint="Whole naira, up to ₦1,000,000."
            inputMode="numeric"
            defaultValue={String(rule.minTotalMinor / 100)}
          />
          <InputField
            id={`${id}-days`}
            name="windowDays"
            label="Days after sign-up"
            hint="1 to 365."
            inputMode="numeric"
            defaultValue={String(rule.windowDays)}
          />
          <TextareaField
            id={`${id}-reason`}
            name="reason"
            label="Why change it?"
            hint="Recorded in the audit log with your name and the time."
            maxLength={500}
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
              Save the rule
            </Button>
            <Button
              variant="quiet"
              onClick={() => {
                setEditing(false);
                setError('');
              }}
            >
              Cancel
            </Button>
          </div>
        </form>
      )}
    </Card>
  );
}
