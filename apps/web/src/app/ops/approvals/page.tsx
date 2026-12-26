'use client';
import { useId, useRef, useState } from 'react';
import type { OpsApproval } from '@tipme/contracts';
import { Badge, Button, Card, EmptyWell, Skeleton, Slip } from '@tipme/ui';
import {
  approveOwn,
  ApproveForm,
  cancelApproval,
  OWN_APPROVAL_NOTE,
  rejectApproval,
  useApprovals,
  type Said,
} from '@/components/ops/approval-actions';
import { useOpsPosterOn } from '@/components/ops/ops-poster-frame';
import { PosterApprovals } from '@/components/ops/poster-approvals';
import { ReasonAction } from '@/components/ops/reason-action';
import { when } from '@/lib/ops-client';
import { APPROVAL_STATUS_WORDS, STALE_WORDS } from '@/lib/ops-answers';
import { decidedByWords } from '@/lib/ops-poster';
import { actionWords } from '@/lib/ops-staff-api';
import { LoadFailed } from '@/components/dashboard/load-failed';

function Waiting({
  row,
  onSaid,
  onDecided,
}: {
  row: OpsApproval;
  onSaid: (said: Said, how?: { keepFocus: boolean }) => void;
  onDecided: () => void;
}) {
  const id = useId();
  const [busy, setBusy] = useState(false);
  const cancel = async () => {
    setBusy(true);
    const refused = await cancelApproval(row.id);
    setBusy(false);
    if (refused) {
      onSaid({
        tone: 'error',
        title: 'Not cancelled',
        text: refused,
      });
      return;
    }
    onSaid({
      tone: 'neutral',
      title: 'Cancelled',
      text: 'Cancelled. Nothing changed.',
    });
    onDecided();
  };
  const own = async () => {
    setBusy(true);
    const said = await approveOwn(row.id);
    setBusy(false);
    onSaid(said);
    onDecided();
  };
  return (
    <article aria-labelledby={id} className="ops-row">
      <h3 id={id}>{actionWords(row.action)}</h3>
      {/* The server's words, fixed when it was asked: masked addresses and written checks included. */}
      <p className="ops-summary">{row.summary}</p>
      <dl className="ops-facts">
        <div>
          <dt>Asked by</dt>
          <dd>{row.mine ? 'You' : (row.requestedByHint ?? 'Staff')}</dd>
        </div>
        <div>
          <dt>Why</dt>
          <dd>{row.reason}</dd>
        </div>
        <div>
          <dt>Asked</dt>
          <dd>{when(row.createdAt)}</dd>
        </div>
        <div>
          <dt>Expires</dt>
          <dd>{when(row.expiresAt)}</dd>
        </div>
      </dl>
      {row.mine && row.nobodyElseQualified && (
        <Slip dense tone="neutral" title="Nobody else can decide this now">
          The other people who could have approved it have gone. Cancel it, then
          do it again: it will run straight away, and the log will say you acted
          alone.
        </Slip>
      )}
      {row.canApproveOwn && <p className="tm-hint">{OWN_APPROVAL_NOTE}</p>}
      {!row.mine && !row.canDecide && (
        <p className="tm-hint">
          You can’t decide this one: it concerns you, or it needs something you
          don’t hold.
        </p>
      )}
      <div className="ops-actions">
        {row.canDecide && (
          <>
            <ApproveForm id={row.id} onSaid={onSaid} onDecided={onDecided} />
            <ReasonAction
              open="Reject…"
              field="Why reject it?"
              submit="Reject request"
              onSubmit={async (reason) => {
                const refused = await rejectApproval(row.id, reason);
                if (refused) return refused;
                onSaid({
                  tone: 'neutral',
                  title: 'Rejected',
                  text: 'Rejected. Nothing changed.',
                });
                onDecided();
                return null;
              }}
            />
          </>
        )}
        {row.canApproveOwn && (
          <Button
            variant="continue"
            disabled={busy}
            aria-busy={busy}
            onClick={() => void own()}
          >
            Approve it myself
          </Button>
        )}
        {row.mine && (
          <Button
            variant="secondary"
            disabled={busy}
            aria-busy={busy}
            onClick={() => void cancel()}
          >
            Cancel my request
          </Button>
        )}
      </div>
    </article>
  );
}

function Closed({ row }: { row: OpsApproval }) {
  return (
    <li className="ops-row">
      <span className="ops-row__head">
        <strong>{actionWords(row.action)}</strong>
        <Badge>{APPROVAL_STATUS_WORDS[row.status] ?? row.status}</Badge>
      </span>
      <span>{row.summary}</span>
      <span>Why asked: {row.reason}</span>
      {row.status === 'stale' && row.decidedReason ? (
        <span>
          {STALE_WORDS[row.decidedReason] ??
            'It did not run: something changed.'}
        </span>
      ) : (
        row.decidedReason && <span>Their words: {row.decidedReason}</span>
      )}
      <span className="tm-hint">
        Asked by {row.mine ? 'you' : (row.requestedByHint ?? 'staff')}
        {decidedByWords(row) && `, decided by ${decidedByWords(row)}`}
        {row.decidedAt && ` · ${when(row.decidedAt)}`}
      </span>
    </li>
  );
}

/** Serious actions waiting for a second person, and what became of earlier ones. */
export default function ApprovalsPage() {
  // The dashboard_poster switch on: the poster Approvals (plan 2026-12-14-ops-poster-now), with
  // the same reads and actions.
  if (useOpsPosterOn()) return <PosterApprovals />;
  return <TodaysApprovals />;
}

function TodaysApprovals() {
  const { pending, all, closed, failed, historyFailed, load } = useApprovals();
  const [said, setSaid] = useState<Said | null>(null);
  const saidAt = useRef<HTMLDivElement>(null);

  const say = (next: Said, how?: { keepFocus: boolean }) => {
    setSaid(next);
    if (how?.keepFocus) return;
    // What the person was on may be gone, so focus goes to what happened.
    requestAnimationFrame(() => saidAt.current?.focus());
  };

  return (
    <div className="ops-dashboard ops-page-body">
      <h1>Approvals</h1>
      <p className="tm-hint">
        Serious actions wait here until a second person who holds the same
        permission decides. When nobody else can, they run at once and the log
        says so, so nothing here ever needs someone who doesn’t exist.
      </p>
      <div ref={saidAt} tabIndex={-1}>
        {said && (
          <Slip
            dense
            tone={said.tone === 'success' ? 'done' : said.tone}
            title={said.title}
          >
            {said.text}
          </Slip>
        )}
      </div>
      <section
        aria-labelledby="approvals-pending"
        className="dashboard-section"
      >
        <h2 id="approvals-pending">Waiting</h2>
        {failed && (
          <LoadFailed dense title="Couldn’t load what’s waiting" onRetry={load}>
            There may be requests waiting. Please reload in a moment.
          </LoadFailed>
        )}
        {!pending && !failed && <Skeleton label="Loading approvals" />}
        {pending?.length === 0 && (
          <EmptyWell title="Nothing is waiting" headingLevel={3}>
            <p>No request needs a second person right now.</p>
          </EmptyWell>
        )}
        {pending && pending.length > 0 && (
          <div className="ops-list">
            {pending.map((row) => (
              <Waiting
                key={row.id}
                row={row}
                onSaid={say}
                onDecided={() => void load()}
              />
            ))}
          </div>
        )}
      </section>
      <section
        aria-labelledby="approvals-history"
        className="dashboard-section"
      >
        <h2 id="approvals-history">History</h2>
        {historyFailed && (
          <LoadFailed dense title="Couldn’t load the history" onRetry={load}>
            Earlier decisions may exist. Please reload in a moment.
          </LoadFailed>
        )}
        {!all && !historyFailed && <Skeleton label="Loading the history" />}
        {all && closed.length === 0 && (
          <p className="tm-hint">No decisions yet.</p>
        )}
        {closed.length > 0 && (
          <Card className="settings-section">
            <ul className="ops-list">
              {closed.map((row) => (
                <Closed key={row.id} row={row} />
              ))}
            </ul>
          </Card>
        )}
      </section>
    </div>
  );
}
