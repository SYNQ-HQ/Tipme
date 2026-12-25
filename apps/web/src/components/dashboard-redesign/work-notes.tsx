'use client';
import { useState } from 'react';
import {
  BUSINESS_NOTE_TAGS,
  type NoteReport,
  type WorkNoteView,
} from '@tipme/contracts';
import { reportMyNote } from '@/lib/business/notes-api';
import { stageDay } from '@/lib/referral-dates';
import { Bone } from './parts';
import { Main, Problem, SetSheet } from './settings-parts';

const TAG_LABEL = Object.fromEntries(
  BUSINESS_NOTE_TAGS.map((tag) => [tag.id, tag.label]),
) as Record<string, string>;
const REASONS: { value: NoteReport['reason']; label: string }[] = [
  { value: 'abusive', label: 'Abusive or threatening' },
  { value: 'spam', label: 'Spam or advertising' },
  { value: 'other', label: 'Something else' },
];

/** What customers wrote about this person at this place, newest first. */
export function WorkNotes({
  notes,
  onRetry,
  onReported,
}: {
  /** Undefined while they load; null when they didn't. */
  notes: readonly WorkNoteView[] | null | undefined;
  onRetry: () => void;
  onReported: () => void;
}) {
  const [reporting, setReporting] = useState<WorkNoteView | null>(null);
  return (
    <section className="dr-card" aria-label="Notes about you">
      <div className="dr-card__top">
        <h2>Notes about you</h2>
      </div>
      {notes === undefined ? (
        <div role="status" className="dr-bones">
          <span className="sr-only">Loading your notes</span>
          <Bone height={44} />
          <Bone height={44} />
        </div>
      ) : notes === null ? (
        <div role="alert">
          <p className="dr-quiet">Your notes didn’t load.</p>
          <div className="dr-acts">
            <button
              type="button"
              className="dr-btn dr-btn--white dr-btn--small"
              onClick={onRetry}
            >
              Try again
            </button>
          </div>
        </div>
      ) : notes.length === 0 ? (
        <p className="dr-quiet">
          None yet. They show here after someone tips you at this place.
        </p>
      ) : (
        <ul className="dr-worknotes">
          {notes.map((note) => (
            <li key={note.tipId}>
              <small>{stageDay(`${note.date}T12:00:00Z`)}</small>
              {note.removed ? (
                <p className="dr-quiet">TipMe removed this note.</p>
              ) : (
                <>
                  {note.body && <blockquote>{note.body}</blockquote>}
                  {note.tags.length > 0 && (
                    <ul className="dr-tags" aria-label="What stood out">
                      {note.tags.map((tag) => (
                        <li key={tag} className="dr-tag dr-tag--plain">
                          {TAG_LABEL[tag] ?? tag}
                        </li>
                      ))}
                    </ul>
                  )}
                </>
              )}
              {note.reported && !note.removed && (
                <small>
                  You reported this. {note.business} can’t see it while TipMe
                  looks.
                </small>
              )}
              {note.canReport && (
                <button
                  type="button"
                  className="dr-btn dr-btn--small"
                  onClick={() => setReporting(note)}
                >
                  Report
                  <span className="sr-only">
                    {' '}
                    the note from {stageDay(`${note.date}T12:00:00Z`)}
                  </span>
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {reporting && (
        <ReportNote
          reader={reporting.business}
          send={(reason) => reportMyNote(reporting.tipId, reason)}
          onClose={() => setReporting(null)}
          onReported={() => {
            setReporting(null);
            onReported();
          }}
        />
      )}
    </section>
  );
}

/** Why a note should be looked at. `reader`: the business that stops seeing it. */
export function ReportNote({
  reader,
  send,
  onClose,
  onReported,
}: {
  reader: string;
  send: (reason: NoteReport['reason']) => Promise<{ ok: boolean }>;
  onClose: () => void;
  onReported: () => void;
}) {
  const [reason, setReason] = useState<NoteReport['reason']>('abusive');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  return (
    <SetSheet title="What’s wrong with it?" busy={busy} onClose={onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (busy) return;
          setBusy(true);
          setFailed(false);
          void send(reason).then((result) => {
            setBusy(false);
            if (result.ok) onReported();
            else setFailed(true);
          });
        }}
      >
        <fieldset className="dr-choices">
          <legend className="sr-only">Reason</legend>
          {REASONS.map((option) => (
            <label key={option.value}>
              <input
                type="radio"
                name="reason"
                checked={reason === option.value}
                onChange={() => setReason(option.value)}
              />
              {option.label}
            </label>
          ))}
        </fieldset>
        <p className="dr-soft">
          {reader} stops seeing it at once, and TipMe looks at it privately.
        </p>
        <Problem
          text={failed ? 'That didn’t go through. Please try again.' : ''}
        />
        <Main busy={busy}>Send report</Main>
      </form>
    </SetSheet>
  );
}
