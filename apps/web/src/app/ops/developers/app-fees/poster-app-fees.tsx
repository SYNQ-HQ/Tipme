'use client';
import Link from 'next/link';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import {
  APP_FEE_PROCESSING_PAYERS,
  APP_FEE_SANDBOX_NOTE_MAX,
  appFeeWords,
  bpsWords,
  koboWords,
  percentToBps,
  type AppFeeProcessingPayer,
  type OpsAppFees,
  type OpsAppFeeWaiting,
} from '@tipme/contracts';
import { Slip } from '@tipme/ui';
import { Banner } from '@/components/dashboard-poster';
import { PosterSheet } from '@/components/dashboard-poster/poster-sheet';
import {
  ApproveForm,
  cancelApproval,
  rejectApproval,
  type Said,
} from '@/components/ops/approval-actions';
import { DevelopersTabs } from '@/components/ops/developers-tabs';
import {
  GiantCount,
  HoldPill,
  OpsCard,
  PosterHead,
  useSlam,
} from '@/components/ops/ops-poster-parts';
import { ReasonAction } from '@/components/ops/reason-action';
import {
  capFormProblems,
  capWord,
  payerWords,
  type CapForm,
} from '@/lib/developers/ops-app-fee-words';
import { can, useOpsAccess, when } from '@/lib/ops-client';
import {
  changeAppFeeCap,
  loadAppFees,
  recordAppFeeSandbox,
} from '@/lib/ops-developers-api';
import { LockedPage } from '../developers-poster-parts';

// Ops → Developers → App fees (public API step 9, board F8): the most an app may add to a tip and
// who pays processing on it, set together as app_fee_cap.change (a second person with fees.manage
// approves; a lone holder's change runs at once and says so). There is no default: the page reads
// "Not set." and shows no number until staff store one from the margin check.

const STICKER = { kind: 'heart', tilt: -10 } as const;
const PAYER_HINT: Record<AppFeeProcessingPayer, string> = {
  app: 'The app sees its net per tip.',
  tipme: 'TipMe’s margin carries it.',
};

function CapRows({ data }: { data: OpsAppFees }) {
  const cap = data.current;
  return (
    <dl className="ops-kv">
      <div>
        <dt>App fee cap</dt>
        <dd>
          {cap ? (
            <>
              <span className="dp-num">{bpsWords(cap.capBps)}</span> of the tip
            </>
          ) : (
            <>
              <b>Not set</b> · waits for the margin check
            </>
          )}
        </dd>
      </div>
      <div>
        <dt>Processing on the app fee</dt>
        <dd>
          {cap ? (
            payerWords(cap.processingPayer)
          ) : (
            <>
              <b>Not decided</b> · waits for the margin check
            </>
          )}
        </dd>
      </div>
      <div>
        <dt>Processing rate used</dt>
        <dd>From Card costs (Plan fees screen), as recorded there</dd>
      </div>
      <div>
        <dt>
          Switch <code>developer_app_fees</code>
        </dt>
        <dd>
          {data.switchOn
            ? 'On'
            : !cap
              ? 'Off · can’t be turned on until both above are set'
              : !data.sandbox
                ? 'Off · in production, can’t be turned on until the sandbox test is recorded'
                : 'Off · can be turned on (money switch, two people)'}
        </dd>
      </div>
    </dl>
  );
}

// Approved default 9: developer_app_fees stays off until a person records that the sandbox test
// passed (app_fee_sandbox.confirm, two people). Builders never set it; the owner runs the test.
function SandboxCard({
  data,
  manage,
  onDone,
}: {
  data: OpsAppFees;
  manage: boolean;
  onDone: (said: Said) => void;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');
  const [why, setWhy] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const record = data.sandbox ?? null;
  const waiting = data.sandboxWaiting ?? null;
  const send = async () => {
    if (!note.trim() || !why.trim()) {
      setProblem('Write what you checked and why.');
      return;
    }
    setBusy(true);
    setProblem('');
    const answer = await recordAppFeeSandbox({
      note: note.trim(),
      reason: why.trim(),
    });
    setBusy(false);
    if (answer.kind === 'refused') {
      setProblem(answer.message ?? 'That didn’t go through. Nothing changed.');
      return;
    }
    setOpen(false);
    onDone(
      answer.kind === 'waiting'
        ? {
            tone: 'neutral',
            title: 'Sent',
            text: 'A second person with fees.manage approves it in Approvals.',
          }
        : {
            tone: 'success',
            title: 'Recorded',
            text: 'The sandbox test is recorded as passed.',
          },
    );
  };
  return (
    <OpsCard title="Sandbox test">
      <dl className="ops-kv">
        <div>
          <dt>Status</dt>
          <dd>
            {record ? (
              <>
                <b>Passed</b> · recorded by {record.confirmedBy}
                {record.approvedBy
                  ? `, approved by ${record.approvedBy}`
                  : ''}, {when(record.confirmedAt)}
              </>
            ) : waiting ? (
              <>
                <b>Waiting for a second person</b> · sent by{' '}
                {waiting.mine ? 'you' : waiting.requestedBy || 'staff'},{' '}
                {when(waiting.requestedAt)}
              </>
            ) : (
              <>
                <b>Not recorded</b> · needed to turn app fees on in production
              </>
            )}
          </dd>
        </div>
        {(record || waiting) && (
          <div>
            <dt>Note</dt>
            <dd>“{record ? record.note : waiting!.note}”</dd>
          </div>
        )}
      </dl>
      {manage && !waiting && (
        <div className="ops-acts">
          <button
            type="button"
            className="dp-pill ops-pill-chip"
            onClick={() => {
              setNote('');
              setWhy('');
              setProblem('');
              setOpen(true);
            }}
          >
            {record ? 'Record a new test…' : 'Record the test as passed…'}
          </button>
        </div>
      )}
      <PosterSheet
        open={open}
        onClose={() => setOpen(false)}
        busy={busy}
        title="Record the sandbox test"
        testId="ops-app-fee-sandbox"
      >
        {open && (
          <div className="ops-dps-page ops-dev-form">
            <label htmlFor={`${id}-note`}>
              <b>What did the test check?</b>
            </label>
            <textarea
              id={`${id}-note`}
              className="ops-inp ops-why"
              maxLength={APP_FEE_SANDBOX_NOTE_MAX}
              rows={3}
              value={note}
              onChange={(event) => setNote(event.target.value)}
            />
            <label htmlFor={`${id}-why`}>
              <b>Why?</b>
            </label>
            <textarea
              id={`${id}-why`}
              className="ops-inp ops-why"
              maxLength={500}
              rows={2}
              value={why}
              onChange={(event) => setWhy(event.target.value)}
            />
            <p className="ops-mute">
              Serious action app_fee_sandbox.confirm: a second person with
              fees.manage approves. In production the switch can’t go on until
              then; staging doesn’t need it.
            </p>
            {problem && (
              <p role="alert" className="ops-error">
                <strong>Not sent.</strong> {problem}
              </p>
            )}
            <div className="ops-acts">
              <HoldPill
                label="Hold to send for approval"
                name="Hold to send for approval: the sandbox test passed"
                onDone={() => void send()}
              />
              <button
                type="button"
                className="dp-pill ops-pill-chip"
                disabled={busy}
                onClick={() => setOpen(false)}
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </PosterSheet>
    </OpsCard>
  );
}

export function PosterAppFees() {
  const root = useRef<HTMLDivElement>(null);
  const { fire, stamp } = useSlam(root);
  const id = useId();
  const access = useOpsAccess();
  const allowed =
    can(access, 'developers.view') || can(access, 'developers.manage');
  const manage = can(access, 'fees.manage');
  const [data, setData] = useState<OpsAppFees | null>(null);
  const [failed, setFailed] = useState(false);
  const [round, setRound] = useState(0);
  const reload = useCallback(() => setRound((n) => n + 1), []);
  useEffect(() => {
    if (!allowed) return;
    let live = true;
    void loadAppFees().then((r) => {
      if (!live) return;
      setFailed(!r.ok);
      setData(r.ok ? r.data : null);
    });
    return () => {
      live = false;
    };
  }, [allowed, round]);

  // The cap sheet.
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<CapForm>({ cap: '', payer: null, why: '' });
  const [marked, setMarked] = useState<Partial<Record<keyof CapForm, string>>>(
    {},
  );
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [alone, setAlone] = useState(false);

  // A waiting request is decided here too, through the Approvals endpoints (one flow).
  const [approving, setApproving] = useState<OpsAppFeeWaiting | null>(null);
  const [refusing, setRefusing] = useState<OpsAppFeeWaiting | null>(null);
  const [sheetSaid, setSheetSaid] = useState<Said | null>(null);
  const [said, setSaid] = useState<Said | null>(null);
  const [deciding, setDeciding] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const closeDecide = () => {
    setApproving(null);
    setRefusing(null);
    setSheetSaid(null);
  };

  const openForm = () => {
    setForm({ cap: '', payer: null, why: '' });
    setMarked({});
    setProblem('');
    setSaid(null);
    setOpen(true);
  };

  const send = async () => {
    const next = capFormProblems(form);
    setMarked(next);
    const bps = percentToBps(form.cap.trim());
    if (Object.keys(next).length > 0 || bps === null || !form.payer) return;
    setBusy(true);
    setProblem('');
    const answer = await changeAppFeeCap({
      capBps: bps,
      processingPayer: form.payer,
      reason: form.why.trim(),
    });
    setBusy(false);
    if (answer.kind === 'refused') {
      setProblem(answer.message ?? 'That didn’t go through. Nothing changed.');
      return;
    }
    setOpen(false);
    if (answer.kind === 'waiting') {
      setAlone(false);
      fire('SENT');
    } else {
      setAlone(answer.actedAlone);
      fire(answer.actedAlone ? 'CHANGED' : 'APPROVED');
    }
    reload();
  };

  const cancelRequest = async (w: OpsAppFeeWaiting) => {
    setCancelling(true);
    const refused = await cancelApproval(w.requestId);
    setCancelling(false);
    setSaid(
      refused
        ? { tone: 'error', title: 'Not cancelled', text: refused }
        : {
            tone: 'neutral',
            title: 'Cancelled',
            text: 'Cancelled. Nothing changed.',
          },
    );
    reload();
  };

  if (!allowed)
    return <LockedPage title="App fees" chip="App fees" sticker={STICKER} />;

  const waiting = data?.waiting ?? null;
  const forMe = waiting && manage && !waiting.mine ? waiting : null;
  const word = data ? capWord(data.current) : '—';
  const over = data?.current
    ? data.apps.filter(
        (a) => a.fee.kind === 'percent' && a.fee.bps > data.current!.capBps,
      )
    : [];
  const say = !data
    ? null
    : forMe
      ? {
          text: `${forMe.requestedBy || 'Staff'} wants to set the app fee cap.`,
          highlight: 'set the app fee cap',
        }
      : waiting
        ? {
            text: 'A cap is waiting for a second person.',
            highlight: 'waiting',
          }
        : data.current
          ? {
              text: 'Apps can charge up to the cap on new checkouts. Turning app fees on is the switch, in Switches.',
              highlight: 'new checkouts',
            }
          : {
              text: 'App fees stay off until a cap and who pays processing are set from the margin check.',
              highlight: 'from the margin check',
            };
  const proposed = (w: OpsAppFeeWaiting) =>
    `${data?.current ? bpsWords(data.current.capBps) : 'not set'} → ${bpsWords(w.capBps)}`;

  return (
    <div ref={root} className="dp ops-now ops-platform-poster ops-dev-poster">
      <PosterHead
        title="App fees"
        chip="App fees"
        hi={forMe ? 'Waiting for you:' : 'App fee cap:'}
        big={
          forMe ? (
            <GiantCount value="1" label="Waiting for you:" />
          ) : (
            <div className="ops-word dp-rl" aria-label={`App fee cap: ${word}`}>
              {word}
            </div>
          )
        }
        say={say}
        sticker={STICKER}
      >
        {data && manage && !waiting && !data.current && (
          <div className="ops-acts dp-rl">
            <button
              type="button"
              className="dp-pill dp-pill-black"
              onClick={openForm}
            >
              Set the cap…
            </button>
          </div>
        )}
        {data && manage && !waiting && data.current && (
          <div className="ops-acts dp-rl">
            <button
              type="button"
              className="dp-pill ops-pill-chip"
              onClick={openForm}
            >
              Change the cap…
            </button>
          </div>
        )}
      </PosterHead>
      {stamp}
      <DevelopersTabs />
      {failed && (
        <p role="alert" className="ops-error">
          <strong>App fees didn’t load.</strong>{' '}
          <button type="button" className="ops-link" onClick={reload}>
            Try again
          </button>
        </p>
      )}
      {!data && !failed && (
        <p className="ops-mute" role="status">
          Loading app fees
        </p>
      )}
      {data && !manage && (
        <div className="ops-dps-page ops-today">
          <Slip tone="neutral" title="You can look, not change." dense>
            Changing the cap needs fees.manage.
          </Slip>
        </div>
      )}
      {alone && (
        <div className="ops-dps-page ops-today">
          <Slip
            tone="neutral"
            title="Changed at once: no one else can approve."
            dense
          >
            You’re the only staff member with fees.manage, so it ran now. The
            audit log says “Acted alone” and the staff owners are told.
          </Slip>
        </div>
      )}
      {said && (
        <div className="ops-dps-page ops-today" role="status">
          <Slip
            tone={said.tone === 'error' ? 'error' : 'neutral'}
            title={said.title}
            dense
          >
            {said.text}
          </Slip>
        </div>
      )}
      {waiting && (
        <div className="ops-onote" role="note">
          <b>
            {forMe
              ? 'App fee cap and processing'
              : 'Waiting for a second person'}
          </b>
          {forMe ? (
            <>
              <span>Cap: {proposed(waiting)}</span>
              <span>
                Processing on the app fee: {payerWords(waiting.processingPayer)}
              </span>
            </>
          ) : (
            <span>
              App fee cap: {proposed(waiting)} · processing:{' '}
              {payerWords(waiting.processingPayer)}
            </span>
          )}
          <span className="ops-onote-sub">
            {forMe
              ? `From ${waiting.requestedBy || 'staff'}, ${when(waiting.requestedAt)}: “${waiting.reason}”`
              : `Sent by ${waiting.mine ? 'you' : waiting.requestedBy || 'staff'}, ${when(waiting.requestedAt)}. “${waiting.reason}”`}
          </span>
          <div className="ops-acts">
            {forMe && (
              <>
                <HoldPill
                  label="Hold to approve"
                  name={`Hold to approve: app fee cap ${bpsWords(waiting.capBps)}`}
                  onDone={() => {
                    setSaid(null);
                    setApproving(waiting);
                  }}
                />
                <button
                  type="button"
                  className="dp-pill ops-pill-sm ops-pill-chip"
                  onClick={() => {
                    setSaid(null);
                    setRefusing(waiting);
                  }}
                >
                  Refuse…
                </button>
              </>
            )}
            {waiting.mine && (
              <button
                type="button"
                className="dp-pill ops-pill-sm ops-pill-chip"
                disabled={cancelling}
                aria-busy={cancelling}
                onClick={() => void cancelRequest(waiting)}
              >
                Cancel request
              </button>
            )}
          </div>
        </div>
      )}
      {data && (
        <OpsCard title="Now">
          <CapRows data={data} />
        </OpsCard>
      )}
      {data && (
        <SandboxCard
          data={data}
          manage={manage}
          onDone={(next) => {
            setSaid(next);
            if (next.tone === 'success') fire('RECORDED');
            reload();
          }}
        />
      )}
      {data && !data.current && !waiting && (
        <OpsCard title="Why it’s empty">
          <p>
            The spec leaves both numbers to the owner’s margin check against the
            payment partner’s current rates. Until it’s done there is no
            default: Claude’s 10% idea is not used.
          </p>
        </OpsCard>
      )}
      {data?.current && (
        <OpsCard title="Apps above the cap">
          {over.length === 0 ? (
            <p>
              None. An app whose fee is above a new cap is cut to the cap on new
              checkouts.
            </p>
          ) : (
            <ul className="ops-list">
              {over.map((a) => (
                <li key={a.appId}>
                  {a.name}: {appFeeWords(a.fee)}, cut to{' '}
                  {bpsWords(data.current!.capBps)} on new checkouts
                </li>
              ))}
            </ul>
          )}
        </OpsCard>
      )}
      {data && data.apps.length > 0 && (
        <OpsCard title="Apps with fees">
          <dl className="ops-kv">
            {data.apps.map((a) => (
              <div key={a.appId}>
                <dt>
                  <Link
                    className="ops-link"
                    href={`/ops/developers/app-fees/${a.appId}`}
                  >
                    {a.name}
                  </Link>
                </dt>
                <dd>
                  {a.ownerHandle ? `@${a.ownerHandle} · ` : ''}
                  {appFeeWords(a.fee)} ·{' '}
                  <span className={`money${a.belowZero ? ' ops-neg' : ''}`}>
                    {a.belowZero
                      ? `−${koboWords(a.balanceMinor.slice(1))}`
                      : koboWords(a.balanceMinor)}
                  </span>
                </dd>
              </div>
            ))}
          </dl>
        </OpsCard>
      )}
      <PosterSheet
        open={approving !== null}
        onClose={closeDecide}
        title="Are you sure?"
        testId="app-fee-cap-approve"
        busy={deciding}
      >
        {approving && (
          <div className="ops-dps-page ops-confirm">
            <p>
              Approve: app fee cap {proposed(approving)}, processing on the app
              fee: {payerWords(approving.processingPayer)}.
            </p>
            {sheetSaid && (
              <Banner icon="info" title={sheetSaid.title}>
                {sheetSaid.text}
              </Banner>
            )}
            <ApproveForm
              id={approving.requestId}
              startOpen
              onBack={closeDecide}
              onBusy={setDeciding}
              onSaid={(next, how) => {
                if (how?.keepFocus) {
                  setSheetSaid(next);
                  return;
                }
                closeDecide();
                setSaid(next);
                if (next.tone === 'success') fire('APPROVED');
              }}
              onDecided={reload}
            />
          </div>
        )}
      </PosterSheet>
      <PosterSheet
        open={refusing !== null}
        onClose={closeDecide}
        title="Refuse this change?"
        testId="app-fee-cap-refuse"
        busy={deciding}
      >
        {refusing && (
          <div className="ops-dps-page ops-confirm">
            <p>
              App fee cap: {proposed(refusing)}. Nothing changes if you refuse.
            </p>
            <ReasonAction
              startOpen
              open="Refuse…"
              field="Why refuse it?"
              submit="Refuse change"
              onCancel={closeDecide}
              onSubmit={async (reason) => {
                setDeciding(true);
                const refused = await rejectApproval(
                  refusing.requestId,
                  reason,
                ).finally(() => setDeciding(false));
                if (refused) return refused;
                closeDecide();
                setSaid({
                  tone: 'neutral',
                  title: 'Refused',
                  text: 'Refused. Nothing changed.',
                });
                reload();
                return null;
              }}
            />
          </div>
        )}
      </PosterSheet>
      <PosterSheet
        open={open}
        onClose={() => setOpen(false)}
        busy={busy}
        title="Set the app fee cap"
        testId="ops-app-fee-cap"
      >
        {open && (
          <div className="ops-dps-page ops-dev-form">
            {Object.keys(marked).length > 0 && (
              <p role="alert" className="ops-fielderr">
                Check the{' '}
                {Object.keys(marked).length === 1
                  ? 'thing'
                  : `${Object.keys(marked).length} things`}{' '}
                marked below.
              </p>
            )}
            <label htmlFor={`${id}-cap`}>
              <b>Cap, as a percent of the tip</b>
            </label>
            <span className="ops-unitfield">
              <input
                id={`${id}-cap`}
                className="ops-inp dp-num"
                inputMode="decimal"
                placeholder="From the margin check"
                value={form.cap}
                aria-invalid={marked.cap ? true : undefined}
                aria-describedby={`${id}-cap-help`}
                onChange={(event) =>
                  setForm({ ...form, cap: event.target.value })
                }
              />
              <b aria-hidden="true">%</b>
            </span>
            <p
              id={`${id}-cap-help`}
              className={marked.cap ? 'ops-fielderr' : 'ops-mute'}
            >
              {marked.cap ??
                'Applies to new checkouts only. Apps above it are cut to it; staff see which.'}
            </p>
            <fieldset
              className="ops-field ops-routes"
              aria-invalid={marked.payer ? true : undefined}
              aria-describedby={marked.payer ? `${id}-payer-help` : undefined}
            >
              <legend className="ops-lab">
                Who pays processing on the app fee
              </legend>
              {APP_FEE_PROCESSING_PAYERS.map((payer) => (
                <label key={payer} className="ops-dps-row ops-route">
                  <input
                    type="radio"
                    name={`${id}-payer`}
                    value={payer}
                    checked={form.payer === payer}
                    onChange={() => setForm({ ...form, payer })}
                  />
                  <span className="ops-dps-txt">
                    <b>{payerWords(payer)}</b>
                    <small>{PAYER_HINT[payer]}</small>
                  </span>
                </label>
              ))}
            </fieldset>
            {marked.payer && (
              <p id={`${id}-payer-help`} role="alert" className="ops-fielderr">
                {marked.payer}
              </p>
            )}
            <label htmlFor={`${id}-why`}>
              <b>Why?</b>
            </label>
            <textarea
              id={`${id}-why`}
              className="ops-inp ops-why"
              maxLength={500}
              rows={3}
              value={form.why}
              aria-invalid={marked.why ? true : undefined}
              aria-describedby={`${id}-why-help`}
              onChange={(event) =>
                setForm({ ...form, why: event.target.value })
              }
            />
            <p
              id={`${id}-why-help`}
              className={marked.why ? 'ops-fielderr' : 'ops-mute'}
            >
              {marked.why ??
                'Name the margin check you used. The second person and the audit log read it.'}
            </p>
            <p className="ops-mute">
              Serious action app_fee_cap.change: a second person with
              fees.manage approves. Nothing changes until then.
            </p>
            {problem && (
              <p role="alert" className="ops-error">
                <strong>Not sent.</strong> {problem}
              </p>
            )}
            <div className="ops-acts">
              <HoldPill
                label="Hold to send for approval"
                name="Hold to send for approval: the app fee cap and who pays processing"
                onDone={() => void send()}
              />
              <span className="ops-holdtip">
                Hold for a second, or press Enter
              </span>
              <button
                type="button"
                className="dp-pill ops-pill-chip"
                disabled={busy}
                onClick={() => setOpen(false)}
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </PosterSheet>
    </div>
  );
}
