'use client';
import { useCallback, useEffect, useId, useState } from 'react';
import {
  appFeeWords,
  bpsWords,
  percentToBps,
  type AppFeeSetting,
  type OpsAppRateWaiting,
} from '@tipme/contracts';
import {
  ApproveForm,
  cancelApproval,
  rejectApproval,
  type Said,
} from '@/components/ops/approval-actions';
import { useOpsCalm } from '@/components/ops/ops-calm';
import { HoldPill } from '@/components/ops/ops-poster-parts';
import { ReasonAction } from '@/components/ops/reason-action';
import { rateProblem } from '@/lib/developers/ops-app-fee-words';
import { can, useOpsAccess, when } from '@/lib/ops-client';
import { changeAppRate, loadAppFees } from '@/lib/ops-developers-api';

// Board F9 (public API step 9): an app's custom TipMe rate, inside A8's sheet. By agreement only,
// 2% to 10% (never below the 2% floor), new checkouts only. Changing it is
// developer_app_rate.change: a second person with fees.manage approves.

export interface AppFeesFacts {
  appId: string;
  fee: AppFeeSetting;
  customFeeBps: number | null;
  agreement: string | null;
}

type Mode = 'view' | 'set' | 'back' | 'approve' | 'refuse';

export function AppRate({
  facts,
  onChanged,
}: {
  facts: AppFeesFacts;
  onChanged: () => void;
}) {
  const calm = useOpsCalm();
  const id = useId();
  const access = useOpsAccess();
  const manage = can(access, 'fees.manage');
  const [waiting, setWaiting] = useState<OpsAppRateWaiting | null>(null);
  const [round, setRound] = useState(0);
  const reload = useCallback(() => setRound((n) => n + 1), []);
  useEffect(() => {
    let live = true;
    void loadAppFees().then((r) => {
      if (!live || !r.ok) return;
      setWaiting(r.data.rates.find((w) => w.appId === facts.appId) ?? null);
    });
    return () => {
      live = false;
    };
  }, [facts.appId, round]);

  const [mode, setMode] = useState<Mode>('view');
  const [rate, setRate] = useState('');
  const [agreement, setAgreement] = useState('');
  const [why, setWhy] = useState('');
  const [marked, setMarked] = useState<{
    rate?: string;
    agreement?: string;
    why?: string;
  }>({});
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<Said | null>(null);
  const [problem, setProblem] = useState('');

  const open = (next: Mode) => {
    setMode(next);
    setRate(
      facts.customFeeBps ? bpsWords(facts.customFeeBps).slice(0, -1) : '',
    );
    setAgreement(facts.agreement ?? '');
    setWhy('');
    setMarked({});
    setProblem('');
    setSaid(null);
  };
  const live = rateProblem(rate);
  const floorHit =
    rate.trim() !== '' && live !== null && live.startsWith('Never');

  const send = async () => {
    const next: typeof marked = {};
    if (mode === 'set') {
      if (live) next.rate = live;
      if (!agreement.trim()) next.agreement = 'Name the signed agreement.';
    }
    if (why.trim().length < 10)
      next.why =
        'Say why, in at least 10 characters. The second person and the audit log read it.';
    setMarked(next);
    if (Object.keys(next).length > 0) return;
    setBusy(true);
    setProblem('');
    const answer = await changeAppRate(facts.appId, {
      bps: mode === 'back' ? null : percentToBps(rate.trim()),
      agreement: mode === 'back' ? 'Back to plan rates' : agreement.trim(),
      reason: why.trim(),
    });
    setBusy(false);
    if (answer.kind === 'refused') {
      setProblem(answer.message ?? 'That didn’t go through. Nothing changed.');
      return;
    }
    setMode('view');
    setSaid(
      answer.kind === 'waiting'
        ? {
            tone: 'neutral',
            title: 'Sent for approval',
            text: 'A second person with fees.manage approves it. Nothing changes until then.',
          }
        : {
            tone: 'success',
            title: 'Changed at once: no one else can approve.',
            text: 'You’re the only staff member with fees.manage, so it ran now. The audit log says “Acted alone”.',
          },
    );
    reload();
    onChanged();
  };

  const rateRow =
    facts.customFeeBps === null
      ? 'Each recipient’s plan rate (no custom rate)'
      : `${bpsWords(facts.customFeeBps)} for new checkouts`;

  return (
    <section className="ops-app-rate" aria-label="Custom TipMe rate">
      <dl className="ops-kv">
        <div>
          <dt>TipMe’s rate on this app’s tips</dt>
          <dd>{rateRow}</dd>
        </div>
        <div>
          <dt>App fee</dt>
          <dd>
            {facts.fee.kind === 'none'
              ? 'None'
              : facts.fee.kind === 'percent'
                ? `${appFeeWords(facts.fee)} of the tip`
                : `${appFeeWords(facts.fee)} a tip`}
          </dd>
        </div>
        {facts.agreement && (
          <div>
            <dt>Agreement</dt>
            <dd>{facts.agreement}</dd>
          </div>
        )}
      </dl>
      <h3 className="ops-app-h3">Custom TipMe rate</h3>
      {mode === 'view' && (
        <p>
          {facts.customFeeBps === null
            ? 'By agreement only. It replaces each recipient’s plan rate on tips through this app, never below 2%.'
            : `Tips through this app pay TipMe ${bpsWords(facts.customFeeBps)} instead of the recipient’s plan rate, for new checkouts.`}
        </p>
      )}
      {said && (
        <p className={`ops-note`} role="status">
          <b>{said.title}</b> {said.text}
        </p>
      )}
      {waiting && mode === 'view' && (
        <div className="ops-onote" role="note">
          <b>
            {waiting.mine
              ? 'Waiting for a second person'
              : 'Approve a custom rate'}
          </b>
          <div className="ops-chg dp-num">
            <s>
              {facts.customFeeBps === null
                ? 'plan'
                : bpsWords(facts.customFeeBps)}
            </s>
            <span aria-hidden="true">→</span>
            {waiting.bps === null ? 'plan' : bpsWords(waiting.bps)}
          </div>
          <span className="ops-onote-sub">
            {waiting.mine
              ? `Sent by you, ${when(waiting.requestedAt)}. “${waiting.reason}”`
              : `From ${waiting.requestedBy || 'staff'}: “${waiting.reason}”`}
          </span>
          {manage && (
            <div className="ops-acts">
              {!waiting.mine && (
                <>
                  <HoldPill
                    label="Hold to approve"
                    name="Hold to approve: this app’s custom TipMe rate"
                    onDone={() => setMode('approve')}
                  />
                  <button
                    type="button"
                    className="dp-pill ops-pill-sm ops-pill-chip"
                    onClick={() => setMode('refuse')}
                  >
                    Refuse…
                  </button>
                </>
              )}
              {waiting.mine && (
                <button
                  type="button"
                  className="dp-pill ops-pill-sm ops-pill-chip"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    const refused = await cancelApproval(waiting.requestId);
                    setBusy(false);
                    setSaid(
                      refused
                        ? {
                            tone: 'error',
                            title: 'Not cancelled',
                            text: refused,
                          }
                        : {
                            tone: 'neutral',
                            title: 'Cancelled.',
                            text: 'Nothing changed.',
                          },
                    );
                    reload();
                  }}
                >
                  Cancel request
                </button>
              )}
            </div>
          )}
        </div>
      )}
      {mode === 'approve' && waiting && (
        <ApproveForm
          id={waiting.requestId}
          startOpen
          onBack={() => setMode('view')}
          onBusy={setBusy}
          onSaid={(next, how) => {
            setSaid(next);
            if (!how?.keepFocus) setMode('view');
          }}
          onDecided={() => {
            reload();
            onChanged();
          }}
        />
      )}
      {mode === 'refuse' && waiting && (
        <ReasonAction
          startOpen
          open="Refuse…"
          field="Why refuse it?"
          submit="Refuse change"
          onCancel={() => setMode('view')}
          onSubmit={async (reason) => {
            setBusy(true);
            const refused = await rejectApproval(
              waiting.requestId,
              reason,
            ).finally(() => setBusy(false));
            if (refused) return refused;
            setMode('view');
            setSaid({
              tone: 'neutral',
              title: 'Refused.',
              text: 'Nothing changed.',
            });
            reload();
            return null;
          }}
        />
      )}
      {manage && mode === 'view' && !waiting && (
        <div className="ops-acts">
          {facts.customFeeBps === null ? (
            <button
              type="button"
              className="dp-pill ops-pill-chip"
              onClick={() => open('set')}
            >
              Set a custom rate…
            </button>
          ) : (
            <>
              <button
                type="button"
                className="dp-pill ops-pill-chip"
                onClick={() => open('set')}
              >
                Change…
              </button>
              <button
                type="button"
                className="dp-pill ops-pill-chip"
                onClick={() => open('back')}
              >
                Back to plan rates…
              </button>
            </>
          )}
        </div>
      )}
      {(mode === 'set' || mode === 'back') && (
        <div className="ops-dev-form">
          {mode === 'set' && (
            <>
              <label htmlFor={`${id}-rate`}>
                <b>Custom TipMe rate</b>
              </label>
              <span className="ops-unitfield">
                <input
                  id={`${id}-rate`}
                  className="ops-inp dp-num"
                  inputMode="decimal"
                  value={rate}
                  aria-invalid={marked.rate || floorHit ? true : undefined}
                  aria-describedby={`${id}-rate-help`}
                  onChange={(event) => setRate(event.target.value)}
                />
                <b aria-hidden="true">%</b>
              </span>
              <p
                id={`${id}-rate-help`}
                className={
                  marked.rate || floorHit ? 'ops-fielderr' : 'ops-mute'
                }
              >
                {floorHit
                  ? live
                  : (marked.rate ??
                    'From 2% to 10% (the plan-fee bounds). New checkouts only.')}
              </p>
              <label htmlFor={`${id}-agreement`}>
                <b>Agreement</b>
              </label>
              <input
                id={`${id}-agreement`}
                className="ops-inp"
                maxLength={200}
                value={agreement}
                aria-invalid={marked.agreement ? true : undefined}
                onChange={(event) => setAgreement(event.target.value)}
              />
              {marked.agreement && (
                <p className="ops-fielderr">{marked.agreement}</p>
              )}
            </>
          )}
          {mode === 'back' && (
            <p>
              Tips through this app go back to each recipient’s plan rate, for
              new checkouts.
            </p>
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
            onChange={(event) => setWhy(event.target.value)}
          />
          {marked.why && <p className="ops-fielderr">{marked.why}</p>}
          <p className="ops-mute">
            Serious action developer_app_rate.change: a second person with
            fees.manage approves.
          </p>
          {problem && (
            <p role="alert" className="ops-confirm-error">
              <strong>Not sent.</strong> {problem}
            </p>
          )}
          <div className="ops-acts">
            {floorHit ? (
              <button type="button" className="dp-pill dp-pill-purple" disabled>
                {calm ? 'Send for approval' : 'Hold to send for approval'}
              </button>
            ) : (
              <HoldPill
                label="Hold to send for approval"
                name="Hold to send for approval: this app’s custom TipMe rate"
                busy={busy}
                onDone={() => void send()}
              />
            )}
            <button
              type="button"
              className="dp-pill ops-pill-chip"
              disabled={busy}
              onClick={() => setMode('view')}
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
