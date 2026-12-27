'use client';
import { useEffect, useRef, useState } from 'react';
import type { OpsApproval } from '@tipme/contracts';
import { PosterSheet } from '@/components/dashboard-poster/poster-sheet';
import { Banner } from '@/components/dashboard-poster';
import {
  approveOwn,
  ApproveForm,
  cancelApproval,
  OWN_APPROVAL_NOTE,
  rejectApproval,
  useApprovals,
  type Said,
} from '@/components/ops/approval-actions';
import {
  GiantCount,
  HoldPill,
  OpsCard,
  OpsTable,
  PosterHead,
  useSlam,
} from '@/components/ops/ops-poster-parts';
import { OpsRope } from '@/components/ops/ops-rope';
import { ReasonAction } from '@/components/ops/reason-action';
import { when } from '@/lib/ops-client';
import { STALE_WORDS } from '@/lib/ops-answers';
import {
  approvalDecision,
  approvalsHead,
  decidedByWords,
  NOBODY_ELSE,
} from '@/lib/ops-poster';
import { actionWords } from '@/lib/ops-staff-api';

// The admin Approvals in the poster style (plan 2026-12-14-ops-poster-now; reference/admin.html
// SCREENS.approvals, OHOLD.approve, odecline). Presentation only: the reads, approvals (each with
// its own code), declines (with a reason) and cancels are today's (approval-actions.tsx).

const asker = (row: OpsApproval) =>
  row.mine ? 'You' : (row.requestedByHint ?? 'Staff');

export function PosterApprovals() {
  const { pending, closed, all, failed, historyFailed, load } = useApprovals();
  const root = useRef<HTMLDivElement>(null);
  const { fire, stamp } = useSlam(root);
  const [said, setSaid] = useState<Said | null>(null);
  const saidAt = useRef<HTMLDivElement>(null);
  // The request being approved or declined in the sheet, and what the sheet says meanwhile.
  const [approving, setApproving] = useState<OpsApproval | null>(null);
  const [declining, setDeclining] = useState<OpsApproval | null>(null);
  const [sheetSaid, setSheetSaid] = useState<Said | null>(null);
  const [cancelling, setCancelling] = useState<string | null>(null);
  // A send in flight keeps its sheet open (PosterSheet busy).
  const [sending, setSending] = useState(false);
  const [opened, setOpened] = useState<OpsApproval | null>(null);
  const waiting = pending ? pending.length : null;
  // The sheet opens after this renders (showModal): then the cursor goes to its first field, the
  // approval's code or the Why box, as the Overview's confirm sheet does.
  const sheetBox = useRef<HTMLDivElement>(null);
  const asking = approving?.id ?? declining?.id ?? null;
  useEffect(() => {
    if (asking)
      sheetBox.current?.querySelector<HTMLElement>('input, textarea')?.focus();
  }, [asking]);

  const say = (next: Said) => {
    setSaid(next);
    // What the person was on may be gone, so focus goes to what happened.
    requestAnimationFrame(() => saidAt.current?.focus());
  };
  const closeSheets = () => {
    setApproving(null);
    setDeclining(null);
    setSheetSaid(null);
  };
  const cancel = async (row: OpsApproval) => {
    setCancelling(row.id);
    const refused = await cancelApproval(row.id);
    setCancelling(null);
    if (refused) {
      say({ tone: 'error', title: 'Not cancelled', text: refused });
      return;
    }
    say({
      tone: 'neutral',
      title: 'Cancelled',
      text: 'Cancelled. Nothing changed.',
    });
    void load();
  };
  const own = async (row: OpsApproval) => {
    setCancelling(row.id);
    const next = await approveOwn(row.id);
    setCancelling(null);
    say(next);
    if (next.tone === 'success') fire('APPROVED');
    void load();
  };

  return (
    <div ref={root} className="dp ops-now">
      <PosterHead
        title="Approvals"
        chip="Approvals"
        hi="Waiting for a second person:"
        big={
          <GiantCount
            value={waiting === null ? '—' : String(waiting)}
            label="Waiting for a second person:"
          />
        }
        say={approvalsHead(waiting)}
        sticker={{ kind: 'bell', tilt: -10 }}
      />
      {stamp}
      <div ref={saidAt} tabIndex={-1} className="ops-banners ops-said">
        {said && (
          <Banner
            icon={said.tone === 'error' ? 'info' : 'shield'}
            title={said.title}
          >
            {said.text}
          </Banner>
        )}
      </div>
      {failed && (
        <div className="ops-banners">
          <Banner
            icon="info"
            title="Couldn’t load what’s waiting"
            action={{ label: 'Try again', onClick: () => void load() }}
          >
            There may be requests waiting. Please reload in a moment.
          </Banner>
        </div>
      )}
      {!pending && !failed && (
        <p className="ops-mute" role="status">
          Loading approvals
        </p>
      )}
      {pending && pending.length > 0 && (
        <OpsRope
          label="Waiting"
          per={2}
          items={pending.map((row) => ({
            key: row.id,
            label: actionWords(row.action),
            content: (
              <WaitingNote
                row={row}
                busy={cancelling === row.id}
                onApprove={() => {
                  setSheetSaid(null);
                  setApproving(row);
                }}
                onDecline={() => setDeclining(row)}
                onCancel={() => void cancel(row)}
                onApproveOwn={() => void own(row)}
              />
            ),
          }))}
        />
      )}

      <h2 className="ops-sech dp-rl">
        Already <em>decided.</em>
      </h2>
      <OpsCard title="History">
        {historyFailed && (
          <p className="ops-mute">
            Couldn’t load the history. Earlier decisions may exist. Please
            reload in a moment.{' '}
            <button
              type="button"
              className="ops-link"
              onClick={() => void load()}
            >
              Try again
            </button>
          </p>
        )}
        {!all && !historyFailed && (
          <p className="ops-mute" role="status">
            Loading the history
          </p>
        )}
        {all && closed.length === 0 && (
          <p className="ops-mute">No decisions yet.</p>
        )}
        {closed.length > 0 && (
          <OpsTable
            label="History"
            head={['Action', 'Decision', 'When']}
            rows={closed.map((row) => ({
              key: row.id,
              cells: [
                actionWords(row.action),
                approvalDecision(row),
                when(row.decidedAt ?? row.createdAt),
              ],
              onOpen: () => setOpened(row),
            }))}
          />
        )}
      </OpsCard>

      <PosterSheet
        open={approving !== null}
        onClose={closeSheets}
        title="Are you sure?"
        testId="approve-confirm"
        busy={sending}
      >
        {approving && (
          <div className="ops-dps-page ops-confirm" ref={sheetBox}>
            <p>
              Approve: {actionWords(approving.action)}. {approving.summary}
            </p>
            {sheetSaid && (
              <Banner icon="info" title={sheetSaid.title}>
                {sheetSaid.text}
              </Banner>
            )}
            <ApproveForm
              id={approving.id}
              startOpen
              onBack={closeSheets}
              onBusy={setSending}
              onSaid={(next, how) => {
                // A wrong or old code: the form stays, with what happened, to try again.
                if (how?.keepFocus) {
                  setSheetSaid(next);
                  return;
                }
                closeSheets();
                say(next);
                if (next.tone === 'success') fire('APPROVED');
              }}
              onDecided={() => void load()}
            />
          </div>
        )}
      </PosterSheet>

      <PosterSheet
        open={declining !== null}
        onClose={closeSheets}
        title="Decline this request?"
        testId="decline-confirm"
        busy={sending}
      >
        {declining && (
          <div className="ops-dps-page ops-confirm" ref={sheetBox}>
            <p>
              {actionWords(declining.action)}. {declining.summary}
            </p>
            <ReasonAction
              startOpen
              open="Decline…"
              field="Why decline it?"
              submit="Decline request"
              onCancel={closeSheets}
              onSubmit={async (reason) => {
                setSending(true);
                const refused = await rejectApproval(
                  declining.id,
                  reason,
                ).finally(() => setSending(false));
                if (refused) return refused;
                closeSheets();
                say({
                  tone: 'neutral',
                  title: 'Declined',
                  text: 'Declined. Nothing changed.',
                });
                void load();
                return null;
              }}
            />
          </div>
        )}
      </PosterSheet>

      <PosterSheet
        open={opened !== null}
        onClose={() => setOpened(null)}
        title={opened ? actionWords(opened.action) : 'Decision'}
        testId="approval-history-sheet"
      >
        {opened && <Decided row={opened} />}
      </PosterSheet>
    </div>
  );
}

/** A waiting request on its paper (reference docRope item): who, what, the change, why, and acts. */
function WaitingNote({
  row,
  busy,
  onApprove,
  onDecline,
  onCancel,
  onApproveOwn,
}: {
  row: OpsApproval;
  busy: boolean;
  onApprove: () => void;
  onDecline: () => void;
  onCancel: () => void;
  onApproveOwn: () => void;
}) {
  const what = actionWords(row.action);
  return (
    <>
      <small>
        {asker(row)} · {when(row.createdAt)}
      </small>
      <h3>{what}</h3>
      {/* The server's words, fixed when it was asked: masked addresses and written checks included. */}
      <b>{row.summary}</b>
      <p>Reason: {row.reason}</p>
      <p>Expires {when(row.expiresAt)}</p>
      {row.mine && row.nobodyElseQualified && (
        <p className="ops-note-say">
          <b>{NOBODY_ELSE.title}.</b> {NOBODY_ELSE.body}
        </p>
      )}
      {row.canApproveOwn && <p className="ops-note-say">{OWN_APPROVAL_NOTE}</p>}
      {!row.mine && !row.canDecide && (
        <p className="ops-note-say">
          You can’t decide this one: it concerns you, or it needs something you
          don’t hold.
        </p>
      )}
      {(row.canDecide || row.mine) && (
        <div className="ops-note-acts">
          {row.canDecide && (
            <>
              <HoldPill
                label="Hold to approve"
                name={`Hold to approve: ${what}`}
                onDone={onApprove}
              />
              <button
                type="button"
                className="dp-pill ops-pill-paper"
                onClick={onDecline}
              >
                Decline
              </button>
            </>
          )}
          {row.canApproveOwn && (
            <HoldPill
              label="Hold to approve it myself"
              name={`Hold to approve it myself: ${what}`}
              atOnce={`Approve it yourself: ${what}. ${row.summary}`}
              onDone={onApproveOwn}
            />
          )}
          {row.mine && (
            <button
              type="button"
              className="dp-pill ops-pill-paper"
              disabled={busy}
              aria-busy={busy}
              onClick={onCancel}
            >
              Cancel my request
            </button>
          )}
        </div>
      )}
    </>
  );
}

/** A decided request, opened from History: today's Closed row, in the sheet. */
function Decided({ row }: { row: OpsApproval }) {
  return (
    <div className="ops-dps-page ops-decided">
      <div className="ops-dps-row">
        <div className="ops-dps-txt">
          <b>Decision</b>
          <small>{approvalDecision(row)}</small>
        </div>
      </div>
      <div className="ops-dps-row">
        <div className="ops-dps-txt">
          <b>What it would do</b>
          <small>{row.summary}</small>
        </div>
      </div>
      <div className="ops-dps-row">
        <div className="ops-dps-txt">
          <b>Why asked</b>
          <small>{row.reason}</small>
        </div>
      </div>
      {row.status === 'stale' && row.decidedReason ? (
        <div className="ops-dps-row">
          <div className="ops-dps-txt">
            <b>What happened</b>
            <small>
              {STALE_WORDS[row.decidedReason] ??
                'It did not run: something changed.'}
            </small>
          </div>
        </div>
      ) : (
        row.decidedReason && (
          <div className="ops-dps-row">
            <div className="ops-dps-txt">
              <b>Their words</b>
              <small>{row.decidedReason}</small>
            </div>
          </div>
        )
      )}
      <div className="ops-dps-row">
        <div className="ops-dps-txt">
          <b>Who and when</b>
          <small>
            Asked by {row.mine ? 'you' : (row.requestedByHint ?? 'staff')}
            {decidedByWords(row) && `, decided by ${decidedByWords(row)}`}
            {row.decidedAt && ` · ${when(row.decidedAt)}`}
          </small>
        </div>
      </div>
    </div>
  );
}
