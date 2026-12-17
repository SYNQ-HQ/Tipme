'use client';
import { useEffect, useId, useRef, useState } from 'react';
import type { OpsAnnouncement } from '@tipme/contracts';
import { Slip, StandingWarning } from '@tipme/ui';
import { PosterSheet } from '@/components/dashboard-poster/poster-sheet';
import { Tape } from '@/components/dashboard-poster';
import { LoadFailed } from '@/components/dashboard/load-failed';
import { ActionOutcome } from '@/components/ops/action-outcome';
import {
  GiantCount,
  HoldPill,
  OpsCard,
  OpsTable,
  PosterHead,
  useSlam,
} from '@/components/ops/ops-poster-parts';
import { ReasonAction } from '@/components/ops/reason-action';
import {
  announcementKind,
  announcementTo,
  peopleCount,
  stateWords,
} from '@/lib/ops-announcement-words';
import { when } from '@/lib/ops-client';
import {
  announcementAskStale,
  announcementRow,
  announcementsBig,
} from '@/lib/ops-poster';
import {
  AnnouncementForm,
  DailyLimitNotice,
  useAnnouncements,
  type Announcements,
} from './announcement-parts';

// The admin Announcements in the poster style (plan 2026-12-14-ops-poster-record; reference/
// admin.html OT.announcements). Presentation only: the read, its live signal, the form, preview,
// test, asking a second person to send (with its Why and fresh code) and stopping are today's
// (announcement-parts.tsx). Holding a pill opens the "Are you sure?" with today's Why.

const HI = 'One email to';

type Ask = { action: 'ask' | 'cancel'; held: OpsAnnouncement };

/** The slammed word for what an ask or a stop came to. */
function stampFor(ask: Ask, kind: 'done' | 'waiting'): string {
  if (kind === 'waiting') return 'SENT FOR APPROVAL';
  if (ask.action === 'ask') return 'SENDING';
  return ask.held.state === 'sending' ? 'STOPPED' : 'CANCELLED';
}

export function PosterAnnouncements() {
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const { fire, stamp } = useSlam(root);
  const asked = useRef<Ask | null>(null);
  const a = useAnnouncements((action, kind) => {
    const held = asked.current;
    if (held && held.action === action) fire(stampFor(held, kind));
  });
  const { list, setUp, daily, failed, open, paused, sendingRow } = a;
  const [editing, setEditing] = useState(false);
  const [asking, setAsking] = useState<Ask | null>(null);
  const [sending, setSending] = useState(false);
  // A read that changed the held announcement (or failed) closes the "Are you sure?" rather than
  // ask about a stale one.
  if (asking && !sending && announcementAskStale(asking.held, failed, open))
    setAsking(null);
  const confirmBox = useRef<HTMLDivElement>(null);
  // The confirm shows after this renders: put the cursor in the Why box once it is shown.
  useEffect(() => {
    if (asking) confirmBox.current?.querySelector('textarea')?.focus();
  }, [asking]);

  if (failed)
    return (
      <div className="dp ops-now ops-platform-poster ops-record-poster">
        <PosterHead
          title="Announcements"
          chip="Announcements"
          hi={HI}
          big={<GiantCount value="—" label={HI} />}
          say={null}
          sticker={{ kind: 'bell', tilt: 12 }}
        />
        {/* A failed read shows only today's words, never rows read before it. */}
        <div className="ops-dps-page ops-today">
          <LoadFailed
            dense
            title="Couldn’t load announcements"
            onRetry={a.load}
          >
            Your role may not include them, or the connection failed.
          </LoadFailed>
        </div>
      </div>
    );

  const edit = (row: OpsAnnouncement | null) => {
    a.choose(row);
    setEditing(true);
  };

  return (
    <div
      ref={root}
      className="dp ops-now ops-platform-poster ops-record-poster"
    >
      <PosterHead
        title="Announcements"
        chip="Announcements"
        hi={HI}
        big={<GiantCount value={announcementsBig(list)} label={HI} />}
        say={{
          text: 'Such as a change to fees. Sending needs a second person.',
          highlight: 'Sending needs a second person.',
        }}
        sticker={{ kind: 'bell', tilt: 12 }}
      />
      {stamp}
      <Tape
        items={(list ?? []).map((row) => ({
          id: row.id,
          content: row.subject,
        }))}
        tone="black"
        angle={-2.2}
      />
      {list && (
        <div className="ops-dps-page ops-today">
          <p>
            It reaches only people whose email settings allow news and
            announcements, and each email has the unsubscribe link.
          </p>
          {!setUp && (
            <StandingWarning dense title="Announcement email isn’t set up">
              This server has no announcement email provider, so nothing can be
              tested or sent. You can still write and preview drafts.
            </StandingWarning>
          )}
          {daily && (
            <DailyLimitNotice
              daily={daily}
              sending={paused ? sendingRow : null}
            />
          )}
        </div>
      )}
      {list && (
        <div className="ops-fil dp-rv">
          <button
            type="button"
            className="dp-pill ops-pill-chip ops-pill-sm"
            aria-haspopup="dialog"
            onClick={() => edit(null)}
          >
            Add…<span className="dp-sr"> a new announcement</span>
          </button>
        </div>
      )}
      {!list && (
        <p className="ops-mute" role="status">
          Loading announcements
        </p>
      )}
      {list && (
        <OpsCard title="Every announcement">
          {list.length === 0 ? (
            <p className="ops-mute">
              None yet. Announcements appear here once you save one.
            </p>
          ) : (
            <OpsTable
              label="Announcements"
              head={['Subject', 'To', 'State', 'When']}
              rows={list.map((row) => {
                const cells = announcementRow(row, paused);
                return {
                  key: row.id,
                  cells: [
                    <span key="s" className="ops-wrap">
                      {cells.subject}
                      <small className="ops-subline">{cells.kind}</small>
                    </span>,
                    cells.to,
                    <span
                      key="t"
                      className={`ops-tag ops-${cells.tone}`}
                      data-testid="announcement-state"
                    >
                      {cells.state}
                    </span>,
                    cells.when,
                  ],
                  onOpen: () => edit(row),
                  openLabel: `Open ${row.subject}`,
                };
              })}
            />
          )}
        </OpsCard>
      )}
      <PosterSheet
        open={editing && asking === null}
        onClose={() => {
          // Closed while an Are you sure? is asking: the sheet only stepped aside for it.
          if (asking === null) setEditing(false);
        }}
        title={open ? open.subject : 'New announcement'}
        testId="announcement-sheet"
      >
        {editing && asking === null && (
          <Editor
            id={id}
            a={a}
            onAsk={(next) => {
              asked.current = next;
              setAsking(next);
            }}
          />
        )}
      </PosterSheet>
      <PosterSheet
        open={asking !== null}
        onClose={() => setAsking(null)}
        title="Are you sure?"
        testId="announcement-confirm"
        busy={sending}
      >
        {asking && (
          <div className="ops-dps-page ops-confirm" ref={confirmBox}>
            <p>
              {asking.action === 'ask'
                ? `Ask a second person to send “${asking.held.subject}”. Nothing is sent until they approve.`
                : asking.held.state === 'sending'
                  ? `Stop sending “${asking.held.subject}”. No more emails are queued after this. Emails already queued still go.`
                  : `Cancel “${asking.held.subject}”. It stays in the list as cancelled. A waiting approval can no longer run.`}
            </p>
            <ReasonAction
              startOpen
              variant={asking.action === 'ask' ? 'primary' : 'secondary'}
              open={
                asking.action === 'ask'
                  ? 'Ask to send…'
                  : asking.held.state === 'sending'
                    ? 'Stop sending…'
                    : 'Cancel…'
              }
              field={
                asking.action === 'ask' ? 'Why send this now?' : 'Why stop it?'
              }
              submit={
                asking.action === 'ask'
                  ? 'Ask for approval'
                  : asking.held.state === 'sending'
                    ? 'Stop sending'
                    : 'Cancel it'
              }
              onCancel={() => setAsking(null)}
              onSubmit={async (reason) => {
                // Only ever the announcement that was held: never another one opened meanwhile.
                if (announcementAskStale(asking.held, failed, a.open)) {
                  setAsking(null);
                  return null;
                }
                setSending(true);
                const act = asking.action === 'ask' ? a.ask : a.cancel;
                const problem = await act(reason).finally(() =>
                  setSending(false),
                );
                if (!problem) setAsking(null);
                return problem;
              }}
            />
          </div>
        )}
      </PosterSheet>
    </div>
  );
}

/**
 * One announcement in its sheet: where it stands, today's form, then who it goes to and the held
 * pills (ask to send; stop or cancel), each opening the "Are you sure?".
 */
function Editor({
  id,
  a,
  onAsk,
}: {
  id: string;
  a: Announcements;
  onAsk: (ask: Ask) => void;
}) {
  const { open, paused, outcome, setUp } = a;
  return (
    <div className="ops-dps-page">
      {open && (
        <p data-testid="announcement-progress">
          <strong>{stateWords(open, paused)}</strong>
          {open.sendStartedAt && ` · started ${when(open.sendStartedAt)}`}
        </p>
      )}
      {open && open.state === 'sending' && open.recipientCount ? (
        <progress
          className="ops-announcement-progress"
          max={open.recipientCount}
          value={open.queuedCount}
          aria-label="Emails queued so far"
        />
      ) : null}
      {open && <p className="ops-hint">Written {when(open.createdAt)}.</p>}
      <AnnouncementForm id={id} a={a} />
      {open && (open.state === 'draft' || open.state === 'waiting') && (
        <section className="ops-ann-part" aria-labelledby={`${id}-send`}>
          <h3 id={`${id}-send`}>Send</h3>
          {outcome && <ActionOutcome outcome={outcome} />}
          <p data-testid="announcement-audience">
            {announcementKind(open.kind)},{' '}
            {open.kind === 'service'
              ? 'everyone with a confirmed email'
              : announcementTo(open).toLowerCase()}
            : <strong>{peopleCount(open.audienceCount ?? 0)}</strong> now. It is
            counted again when sending starts.
          </p>
          {open.audienceCount === 0 && open.kind === 'news' && (
            <Slip dense tone="neutral" title="Nobody to send to yet">
              Nobody in this audience has turned on news and announcements in
              their email settings.
            </Slip>
          )}
          {open.state === 'waiting' && !outcome ? (
            <Slip dense tone="waiting" title="Waiting for a second person">
              Sending is waiting in Approvals. Nothing has been sent.
            </Slip>
          ) : open.state === 'draft' && !outcome && setUp ? (
            <div className="ops-acts">
              <HoldPill
                label="Hold to ask to send"
                name={`Hold to ask to send: ${open.subject}`}
                onDone={() => onAsk({ action: 'ask', held: open })}
              />
            </div>
          ) : null}
        </section>
      )}
      {open &&
        (open.state === 'sending' ||
          open.state === 'draft' ||
          open.state === 'waiting') && (
          <section className="ops-ann-part" aria-labelledby={`${id}-stop`}>
            <h3 id={`${id}-stop`}>
              {open.state === 'sending' ? 'Stop sending' : 'Drop this draft'}
            </h3>
            <p className="ops-hint">
              {open.state === 'sending'
                ? 'No more emails are queued after this. Emails already queued still go.'
                : 'It stays in the list as cancelled. A waiting approval can no longer run.'}
            </p>
            <div className="ops-acts">
              <HoldPill
                tone="bad"
                label={
                  open.state === 'sending'
                    ? 'Hold to stop sending'
                    : 'Hold to cancel'
                }
                name={`${open.state === 'sending' ? 'Hold to stop sending' : 'Hold to cancel'}: ${open.subject}`}
                onDone={() => onAsk({ action: 'cancel', held: open })}
              />
            </div>
          </section>
        )}
    </div>
  );
}
