'use client';
import { useId } from 'react';
import {
  ANNOUNCEMENT_AUDIENCE_WORDS,
  ANNOUNCEMENT_KIND_WORDS,
} from '@tipme/contracts';
import {
  Button,
  Card,
  EmptyWell,
  Skeleton,
  Slip,
  StandingWarning,
} from '@tipme/ui';
import { ActionOutcome } from '@/components/ops/action-outcome';
import { useOpsPosterOn } from '@/components/ops/ops-poster-frame';
import { ReasonAction } from '@/components/ops/reason-action';
import { when } from '@/lib/ops-client';
import { peopleCount as count, stateWords } from '@/lib/ops-announcement-words';
import { LoadFailed } from '@/components/dashboard/load-failed';
import {
  AnnouncementForm,
  DailyLimitNotice,
  useAnnouncements,
} from './announcement-parts';
import { PosterAnnouncements } from './poster-announcements';

/*
 * Staff announcements by email (owner-approved, 14 Nov 2026). Staff write the words, preview the real
 * email light and dark, send themselves a test, and ask a second person to send it. While it sends,
 * the screen shows "x of N" and can stop it.
 */

export default function AnnouncementsPage() {
  // The dashboard_poster switch on: the poster Announcements (plan 2026-12-14-ops-poster-record),
  // with the same reads, form, test, ask and stop.
  if (useOpsPosterOn()) return <PosterAnnouncements />;
  return <TodaysAnnouncements />;
}

function TodaysAnnouncements() {
  const id = useId();
  const a = useAnnouncements();
  const {
    list,
    setUp,
    daily,
    failed,
    open,
    outcome,
    sendingRow,
    paused,
    load,
    choose,
    ask,
    cancel,
  } = a;

  if (failed)
    return (
      <section className="dashboard-section ops-page-body">
        <h1>Announcements</h1>
        <LoadFailed dense title="Couldn’t load announcements" onRetry={load}>
          Your role may not include them, or the connection failed.
        </LoadFailed>
      </section>
    );
  if (!list)
    return (
      <section className="dashboard-section ops-page-body">
        <h1>Announcements</h1>
        <Skeleton label="Loading announcements" />
      </section>
    );

  return (
    <section className="dashboard-section ops-page-body">
      <h1>Announcements</h1>
      <p className="tm-hint">
        One email to many people, such as a change to fees. Sending needs a
        second person. It reaches only people whose email settings allow news
        and announcements, and each email has the unsubscribe link.
      </p>

      {!setUp && (
        <StandingWarning dense title="Announcement email isn’t set up">
          This server has no announcement email provider, so nothing can be
          tested or sent. You can still write and preview drafts.
        </StandingWarning>
      )}

      {daily && (
        <DailyLimitNotice daily={daily} sending={paused ? sendingRow : null} />
      )}

      <Card className="settings-section">
        <h2 id={`${id}-list`}>Announcements</h2>
        {list.length === 0 ? (
          <EmptyWell title="None yet" headingLevel={3}>
            <p>Announcements appear here once you save one.</p>
          </EmptyWell>
        ) : (
          <ol aria-labelledby={`${id}-list`} className="ops-list">
            {list.map((row) => (
              <li key={row.id}>
                <strong>{row.subject}</strong> ·{' '}
                {ANNOUNCEMENT_KIND_WORDS[row.kind]} ·{' '}
                <span data-testid="announcement-state">
                  {stateWords(row, paused)}
                </span>{' '}
                · {when(row.createdAt)}{' '}
                <Button
                  variant="quiet"
                  onClick={() => choose(row)}
                  aria-label={`Open ${row.subject}`}
                >
                  Open
                </Button>
              </li>
            ))}
          </ol>
        )}
        <Button variant="secondary" onClick={() => choose(null)}>
          New announcement
        </Button>
      </Card>

      <Card className="settings-section">
        <h2 id={`${id}-editor`}>{open ? open.subject : 'New announcement'}</h2>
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

        <AnnouncementForm id={id} a={a} />
      </Card>

      {open && (open.state === 'draft' || open.state === 'waiting') && (
        <Card className="settings-section">
          <h2>Send</h2>
          {outcome && <ActionOutcome outcome={outcome} />}
          <p data-testid="announcement-audience">
            {ANNOUNCEMENT_KIND_WORDS[open.kind]},{' '}
            {open.kind === 'service'
              ? 'everyone with a confirmed email'
              : ANNOUNCEMENT_AUDIENCE_WORDS[open.audience].toLowerCase()}
            : <strong>{count(open.audienceCount ?? 0)}</strong> now. It is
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
            <ReasonAction
              open="Ask to send…"
              field="Why send this now?"
              submit="Ask for approval"
              variant="primary"
              onSubmit={ask}
            />
          ) : null}
        </Card>
      )}

      {open &&
        (open.state === 'sending' ||
          open.state === 'draft' ||
          open.state === 'waiting') && (
          <Card className="settings-section">
            <h2>
              {open.state === 'sending' ? 'Stop sending' : 'Drop this draft'}
            </h2>
            <p className="tm-hint">
              {open.state === 'sending'
                ? 'No more emails are queued after this. Emails already queued still go.'
                : 'It stays in the list as cancelled. A waiting approval can no longer run.'}
            </p>
            <ReasonAction
              open={open.state === 'sending' ? 'Stop sending…' : 'Cancel…'}
              field="Why stop it?"
              submit={open.state === 'sending' ? 'Stop sending' : 'Cancel it'}
              onSubmit={cancel}
            />
          </Card>
        )}
    </section>
  );
}
