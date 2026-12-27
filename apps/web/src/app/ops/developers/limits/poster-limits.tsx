'use client';
import Link from 'next/link';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import {
  DEVELOPER_LIMIT_LABELS,
  DEVELOPER_LIMIT_ORDER,
  DEVELOPER_PLAN_LABELS,
  DEVELOPER_PLANS,
  TEST_MODE_REQUESTS_PER_MINUTE,
  type DeveloperLimitName,
  type DeveloperPlan,
  type OpsDeveloperLimits,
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
  HoldTip,
  OpsCard,
  PosterHead,
  useSlam,
} from '@/components/ops/ops-poster-parts';
import { ReasonAction } from '@/components/ops/reason-action';
import { can, useOpsAccess, when } from '@/lib/ops-client';
import {
  changeLimit,
  isBigCut,
  loadLimits,
  waitingSay,
} from '@/lib/ops-developers-api';
import { LockedPage } from '../developers-poster-parts';

// Ops → Developers → Limits (public API step 10, board O3, approved 20 Dec 2026): every plan's API
// limits, changed ones with a dot and their default. A change is developer_limits.change: a second
// person with developers.manage approves in Approvals; a lone holder's change runs at once and says
// so. A cut below half asks for a second tick. It reaches new calls within a minute.

const nf = (n: number) => n.toLocaleString('en');
const lower = (text: string) =>
  `${text.charAt(0).toLowerCase()}${text.slice(1)}`;

type Sent =
  | { kind: 'waiting' }
  | {
      kind: 'alone';
      plan: DeveloperPlan;
      name: DeveloperLimitName;
      to: number;
    };

type Waiting = OpsDeveloperLimits['waiting'][number];

export function PosterLimits() {
  const root = useRef<HTMLDivElement>(null);
  const { fire, stamp } = useSlam(root);
  const id = useId();
  const access = useOpsAccess();
  const allowed =
    can(access, 'developers.view') || can(access, 'developers.manage');
  const manage = can(access, 'developers.manage');
  const [data, setData] = useState<OpsDeveloperLimits | null>(null);
  const [failed, setFailed] = useState(false);
  const [round, setRound] = useState(0);
  const reload = useCallback(() => setRound((n) => n + 1), []);
  useEffect(() => {
    if (!allowed) return;
    let live = true;
    void loadLimits().then((r) => {
      if (!live) return;
      setFailed(!r.ok);
      setData(r.ok ? r.data : null);
    });
    return () => {
      live = false;
    };
  }, [allowed, round]);

  // The change sheet.
  const [open, setOpen] = useState(false);
  const [plan, setPlan] = useState<DeveloperPlan>('free');
  const [name, setName] = useState<DeveloperLimitName>('requests_per_minute');
  const [value, setValue] = useState('');
  const [toDefault, setToDefault] = useState(false);
  const [why, setWhy] = useState('');
  const [confirmBig, setConfirmBig] = useState(false);
  const [marked, setMarked] = useState<{ value?: string; why?: string }>({});
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [sent, setSent] = useState<Sent | null>(null);

  // Fix round 1 (board O3 'waiting' and 'approve'): a waiting change is decided here too, through
  // the same approval endpoints the Approvals page uses (approve with a code, refuse with a reason,
  // the asker cancels), so there is still one flow.
  const [approving, setApproving] = useState<Waiting | null>(null);
  const [refusing, setRefusing] = useState<Waiting | null>(null);
  const [sheetSaid, setSheetSaid] = useState<Said | null>(null);
  const [said, setSaid] = useState<Said | null>(null);
  const [deciding, setDeciding] = useState(false);
  const [cancelling, setCancelling] = useState<string | null>(null);
  const closeDecide = () => {
    setApproving(null);
    setRefusing(null);
    setSheetSaid(null);
  };
  const cancelRequest = async (w: Waiting) => {
    setCancelling(w.requestId);
    const refused = await cancelApproval(w.requestId);
    setCancelling(null);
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

  const row = data?.plans[plan].find((r) => r.name === name) ?? null;
  const from = row?.value ?? 0;
  const typed = Number(value);
  const to = toDefault ? (row?.default ?? 0) : typed;
  const big =
    row !== null && Number.isInteger(to) && to > 0 && isBigCut(from, to);

  const openChange = (
    p: DeveloperPlan,
    n: DeveloperLimitName,
    back = false,
  ) => {
    const current = data?.plans[p].find((r) => r.name === n);
    setPlan(p);
    setName(n);
    setValue(String(back ? (current?.default ?? '') : (current?.value ?? '')));
    setToDefault(back);
    setWhy('');
    setConfirmBig(false);
    setMarked({});
    setProblem('');
    setOpen(true);
  };

  const send = async () => {
    const bounds = data?.bounds ?? { min: 1, max: 1_000_000 };
    const next: typeof marked = {};
    if (
      !toDefault &&
      (!/^\d+$/.test(value.trim()) || typed < bounds.min || typed > bounds.max)
    )
      next.value = `Use a whole number from ${nf(bounds.min)} to ${nf(bounds.max)}.`;
    if (why.trim().length < 10)
      next.why =
        'Say why, in at least 10 characters. The second person and the audit log read it.';
    setMarked(next);
    if (next.value || next.why) return;
    if (big && !confirmBig) {
      setProblem('Tick “Yes, I mean a cut this big” to send it.');
      return;
    }
    setBusy(true);
    setProblem('');
    const answer = await changeLimit({
      plan,
      name,
      value: toDefault ? null : typed,
      reason: why.trim(),
      ...(big && confirmBig ? { confirmLargeChange: true as const } : {}),
    });
    setBusy(false);
    if (answer.kind === 'refused') {
      setProblem(answer.message ?? 'That didn’t go through. Nothing changed.');
      return;
    }
    setOpen(false);
    if (answer.kind === 'waiting') {
      setSent({ kind: 'waiting' });
      fire('SENT');
    } else {
      setSent({ kind: 'alone', plan, name, to });
      fire('CHANGED');
    }
    reload();
  };

  if (!allowed)
    return (
      <LockedPage
        title="Limits"
        chip="Limits"
        sticker={{ kind: 'heart', tilt: -10 }}
      />
    );

  const changed = data
    ? DEVELOPER_PLANS.flatMap((p) =>
        data.plans[p].filter((r) => r.changed).map((r) => ({ plan: p, ...r })),
      )
    : [];
  const first = changed[0];
  const hi = 'Limits changed from the default:';
  // Waiting for this person (someone else asked, and they may decide): the board's 'approve' head.
  const forMe = manage ? (data?.waiting.filter((w) => !w.mine) ?? []) : [];
  const say = !data
    ? null
    : forMe[0]
      ? waitingSay(forMe[0])
      : data.waiting.length > 0
        ? {
            text: `${data.waiting.length === 1 ? 'One change is' : `${data.waiting.length} changes are`} waiting for a second person.`,
            highlight: 'waiting',
          }
        : first
          ? {
              text: `${DEVELOPER_PLAN_LABELS[first.plan]} ${lower(DEVELOPER_LIMIT_LABELS[first.name])} is ${nf(first.value)}.`,
              highlight: nf(first.value),
            }
          : {
              text: 'Every plan uses TipMe’s defaults.',
              highlight: 'defaults',
            };

  return (
    <div ref={root} className="dp ops-now ops-platform-poster ops-dev-poster">
      <PosterHead
        title="Limits"
        chip="Limits"
        hi={forMe.length > 0 ? 'Waiting for you:' : hi}
        big={
          <GiantCount
            value={
              failed || !data
                ? '—'
                : String(forMe.length > 0 ? forMe.length : changed.length)
            }
            label={forMe.length > 0 ? 'Waiting for you:' : hi}
          />
        }
        say={say}
        sticker={{ kind: 'heart', tilt: -10 }}
      />
      {stamp}
      <DevelopersTabs />
      {failed && (
        <p role="alert" className="ops-error">
          <strong>Limits didn’t load.</strong>{' '}
          <button type="button" className="ops-link" onClick={reload}>
            Try again
          </button>
        </p>
      )}
      {!data && !failed && (
        <p className="ops-mute" role="status">
          Loading limits
        </p>
      )}
      {data && !manage && (
        <div className="ops-dps-page ops-today">
          <Slip tone="neutral" title="You can look, not change." dense>
            Changing a limit needs developers.manage.
          </Slip>
        </div>
      )}
      {sent?.kind === 'alone' && (
        <div className="ops-dps-page ops-today">
          <Slip
            tone="neutral"
            title="Changed at once: no one else can approve."
            dense
          >
            You’re the only staff member with developers.manage, so it ran now.
            The audit log says “Acted alone” and the staff owners are told.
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
      {data?.waiting.map((w) => {
        const decide = manage && !w.mine;
        const what = `${DEVELOPER_PLAN_LABELS[w.plan]} · ${DEVELOPER_LIMIT_LABELS[w.name]}`;
        return (
          <div key={w.requestId} className="ops-onote" role="note">
            <b>{decide ? what : 'Waiting for a second person'}</b>
            {decide ? (
              <div
                className="ops-chg"
                aria-label={`${nf(w.from)} to ${nf(w.to)}`}
              >
                <s>{nf(w.from)}</s>
                <span aria-hidden="true">→</span>
                {nf(w.to)}
              </div>
            ) : (
              <span>
                {what}: {nf(w.from)} → {nf(w.to)}
              </span>
            )}
            <span className="ops-onote-sub">
              {decide
                ? `From ${w.requestedBy || 'staff'}, ${when(w.requestedAt)}: “${w.reason}”`
                : `Sent by ${w.mine ? 'you' : w.requestedBy || 'staff'}, ${when(w.requestedAt)}. “${w.reason}”`}
            </span>
            <div className="ops-acts">
              {decide && (
                <>
                  <HoldPill
                    label="Hold to approve"
                    name={`Hold to approve: ${what} to ${nf(w.to)}`}
                    onDone={() => {
                      setSaid(null);
                      setApproving(w);
                    }}
                  />
                  <button
                    type="button"
                    className="dp-pill ops-pill-sm ops-pill-chip"
                    onClick={() => {
                      setSaid(null);
                      setRefusing(w);
                    }}
                  >
                    Refuse…
                  </button>
                </>
              )}
              {w.mine && (
                <button
                  type="button"
                  className="dp-pill ops-pill-sm ops-pill-chip"
                  disabled={cancelling === w.requestId}
                  aria-busy={cancelling === w.requestId}
                  onClick={() => void cancelRequest(w)}
                >
                  Cancel request
                </button>
              )}
              <Link
                className="dp-pill ops-pill-sm ops-pill-chip"
                href="/ops/approvals"
              >
                Open Approvals
              </Link>
            </div>
          </div>
        );
      })}
      <PosterSheet
        open={approving !== null}
        onClose={closeDecide}
        title="Are you sure?"
        testId="limit-approve"
        busy={deciding}
      >
        {approving && (
          <div className="ops-dps-page ops-confirm">
            <p>
              Approve: {DEVELOPER_PLAN_LABELS[approving.plan]}{' '}
              {lower(DEVELOPER_LIMIT_LABELS[approving.name])} from{' '}
              {nf(approving.from)} to {nf(approving.to)}.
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
        testId="limit-refuse"
        busy={deciding}
      >
        {refusing && (
          <div className="ops-dps-page ops-confirm">
            <p>
              {DEVELOPER_PLAN_LABELS[refusing.plan]}{' '}
              {lower(DEVELOPER_LIMIT_LABELS[refusing.name])}:{' '}
              {nf(refusing.from)} → {nf(refusing.to)}. Nothing changes if you
              refuse.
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
      {data && (
        <OpsCard title="By plan">
          <div className="ops-ot">
            <table aria-label="Changed limits have a dot and show their default. A change applies to new calls within a minute.">
              <thead>
                <tr>
                  <th scope="col">Limit</th>
                  {DEVELOPER_PLANS.map((p) => (
                    <th key={p} scope="col" className="ops-num">
                      {DEVELOPER_PLAN_LABELS[p]}
                    </th>
                  ))}
                  {manage && (
                    <th scope="col">
                      <span className="dp-sr">Change</span>
                    </th>
                  )}
                </tr>
              </thead>
              <tbody>
                {DEVELOPER_LIMIT_ORDER.map((n) => (
                  <tr key={n}>
                    <td>
                      <span className="ops-cell">
                        <b>{DEVELOPER_LIMIT_LABELS[n]}</b>
                        <small>
                          <code>{n}</code>
                        </small>
                      </span>
                    </td>
                    {DEVELOPER_PLANS.map((p) => {
                      const r = data.plans[p].find((x) => x.name === n);
                      if (!r) return <td key={p} />;
                      return (
                        <td
                          key={p}
                          data-label={DEVELOPER_PLAN_LABELS[p]}
                          className={`ops-num${r.changed ? ' ops-changed' : ''}`}
                        >
                          {r.changed && <i aria-hidden="true" />}
                          {nf(r.value)}
                          {r.changed && (
                            <small className="ops-def">
                              default {nf(r.default)}
                            </small>
                          )}
                        </td>
                      );
                    })}
                    {manage && (
                      <td className="ops-num">
                        <button
                          type="button"
                          className="dp-pill ops-pill-sm ops-pill-chip"
                          aria-label={`Change ${DEVELOPER_LIMIT_LABELS[n]}`}
                          onClick={() => openChange(plan, n)}
                        >
                          Change
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
                <tr className="ops-ph">
                  <td>
                    <span className="ops-cell">
                      <b>App fee cap</b>
                      <small>On the App fees tab</small>
                    </span>
                  </td>
                  <td className="ops-num" colSpan={3}>
                    <Link className="ops-link" href="/ops/developers/app-fees">
                      Set here
                    </Link>
                  </td>
                  {manage && <td />}
                </tr>
                <tr className="ops-ph">
                  <td>
                    <span className="ops-cell">
                      <b>Test mode calls a minute</b>
                      <small>Same for everyone, in the code</small>
                    </span>
                  </td>
                  {DEVELOPER_PLANS.map((p) => (
                    <td
                      key={p}
                      data-label={DEVELOPER_PLAN_LABELS[p]}
                      className="ops-num"
                    >
                      {TEST_MODE_REQUESTS_PER_MINUTE}
                    </td>
                  ))}
                  {manage && <td />}
                </tr>
              </tbody>
            </table>
          </div>
        </OpsCard>
      )}
      {data && (
        <OpsCard title="Last changes">
          {data.history.length === 0 ? (
            <p className="ops-mute">No changes yet.</p>
          ) : (
            <dl className="ops-kv">
              {data.history.slice(0, 10).map((h) => (
                <div key={`${h.at}-${h.plan}-${h.name}`}>
                  <dt>{when(h.at)}</dt>
                  <dd>
                    {DEVELOPER_PLAN_LABELS[h.plan]} ·{' '}
                    {DEVELOPER_LIMIT_LABELS[h.name]} {nf(h.from)} → {nf(h.to)} ·{' '}
                    {h.changedBy ?? 'Staff'}
                    {h.approvedBy
                      ? `, approved by ${h.approvedBy}`
                      : ', acted alone'}
                  </dd>
                </div>
              ))}
            </dl>
          )}
          <div className="ops-acts">
            <Link className="ops-link" href="/ops/audit">
              Every change in the audit log
            </Link>
          </div>
        </OpsCard>
      )}
      <PosterSheet
        open={open}
        onClose={() => setOpen(false)}
        busy={busy}
        title={toDefault ? 'Back to the default?' : 'Change a limit'}
        testId="ops-limit-change"
      >
        {open && row && (
          <div className="ops-dps-page ops-dev-form">
            {(marked.value || marked.why) && (
              <p role="alert" className="ops-fielderr">
                Check the {marked.value && marked.why ? '2 fields' : 'field'}{' '}
                marked below.
              </p>
            )}
            {!toDefault && (
              <>
                <fieldset>
                  <legend>Plan</legend>
                  <div className="ops-seg" role="group" aria-label="Plan">
                    {DEVELOPER_PLANS.map((p) => (
                      <button
                        key={p}
                        type="button"
                        aria-pressed={plan === p}
                        onClick={() => {
                          setPlan(p);
                          setValue(
                            String(
                              data?.plans[p].find((r) => r.name === name)
                                ?.value ?? '',
                            ),
                          );
                        }}
                      >
                        {DEVELOPER_PLAN_LABELS[p]}
                      </button>
                    ))}
                  </div>
                </fieldset>
                <label htmlFor={`${id}-limit`}>
                  <b>Limit</b>
                </label>
                <select
                  id={`${id}-limit`}
                  className="ops-inp"
                  value={name}
                  onChange={(event) => {
                    const n = event.target.value as DeveloperLimitName;
                    setName(n);
                    setValue(
                      String(
                        data?.plans[plan].find((r) => r.name === n)?.value ??
                          '',
                      ),
                    );
                  }}
                >
                  {DEVELOPER_LIMIT_ORDER.map((n) => (
                    <option key={n} value={n}>
                      {DEVELOPER_LIMIT_LABELS[n]}
                    </option>
                  ))}
                </select>
                <label htmlFor={`${id}-value`}>
                  <b>New value</b>
                </label>
                <input
                  id={`${id}-value`}
                  className="ops-inp dp-num"
                  inputMode="numeric"
                  value={value}
                  aria-invalid={marked.value ? true : undefined}
                  aria-describedby={`${id}-value-help`}
                  onChange={(event) => setValue(event.target.value)}
                />
                <p
                  id={`${id}-value-help`}
                  className={marked.value ? 'ops-fielderr' : 'ops-mute'}
                >
                  {marked.value ??
                    `Whole number, 1 to 1,000,000. Now ${nf(from)}${row.changed ? '' : ' (the default)'}.`}
                </p>
                {row.changed && (
                  <button
                    type="button"
                    className="ops-link"
                    onClick={() => {
                      setToDefault(true);
                      setValue(String(row.default));
                    }}
                  >
                    Back to the default ({nf(row.default)})
                  </button>
                )}
              </>
            )}
            {toDefault && (
              <p>
                <b>
                  {DEVELOPER_PLAN_LABELS[plan]} · {DEVELOPER_LIMIT_LABELS[name]}
                </b>
              </p>
            )}
            {big && (
              <Slip
                tone="error"
                title={`That’s a big cut: ${nf(from)} to ${nf(to)}.`}
                dense
              >
                Accounts on {DEVELOPER_PLAN_LABELS[plan]} over the new limit get
                refused at once. Send it only if that’s what you mean.
              </Slip>
            )}
            {Number.isInteger(to) && to > 0 && (
              <div
                className="ops-chg dp-num"
                aria-label={`${nf(from)} becomes ${nf(to)}`}
              >
                <s>{nf(from)}</s>
                <span>→</span>
                {nf(to)}
              </div>
            )}
            {toDefault && (
              <p>
                {nf(row.default)} is the default in TipMe’s code. The stored
                change is removed, so a later change to the default applies here
                too.
              </p>
            )}
            {big && (
              <label className="ops-tick">
                <input
                  type="checkbox"
                  checked={confirmBig}
                  onChange={(event) => setConfirmBig(event.target.checked)}
                />{' '}
                Yes, I mean a cut this big
              </label>
            )}
            <label htmlFor={`${id}-why`}>
              <b>Why?</b>
            </label>
            <textarea
              id={`${id}-why`}
              className="ops-inp ops-why"
              maxLength={500}
              value={why}
              aria-invalid={marked.why ? true : undefined}
              aria-describedby={`${id}-why-help`}
              onChange={(event) => setWhy(event.target.value)}
            />
            <p
              id={`${id}-why-help`}
              className={marked.why ? 'ops-fielderr' : 'ops-mute'}
            >
              {marked.why ??
                'A second person with developers.manage approves it. If nobody else can, it runs at once and the log says “Acted alone”.'}
            </p>
            {problem && (
              <p role="alert" className="ops-error">
                <strong>Not sent.</strong> {problem}
              </p>
            )}
            <div className="ops-acts">
              <HoldPill
                label="Hold to send for approval"
                name={`Hold to send for approval: ${DEVELOPER_PLAN_LABELS[plan]} ${lower(DEVELOPER_LIMIT_LABELS[name])}`}
                busy={busy}
                onDone={() => void send()}
              />
              <HoldTip />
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
