'use client';
// Announcements' logic, lifted unchanged out of page.tsx so today's page and the poster
// Announcements (plan 2026-12-14-ops-poster-record) share one path: the read, its live signal and
// 5 s fallback, save, preview, the test, asking a second person to send, and stopping.
import { useCallback, useEffect, type FormEvent, useState } from 'react';
import {
  ANNOUNCEMENT_AUDIENCES,
  ANNOUNCEMENT_AUDIENCE_WORDS,
  ANNOUNCEMENT_LIMITS,
  ANNOUNCEMENT_PICTURES,
  ANNOUNCEMENT_PICTURE_WORDS,
  ANNOUNCEMENT_TEMPLATES,
  ANNOUNCEMENT_TEMPLATE_WORDS,
  announcementMarkProblems,
  announcementTextProblems,
  type AnnouncementAudience,
  type AnnouncementPicture,
  type AnnouncementTemplate,
  type LiveEventType,
  type OpsAnnouncement,
  type OpsAnnouncementDailyLimit,
  type OpsAnnouncementDraft,
  type OpsAnnouncementList,
  type OpsAnnouncementPreview,
  type OpsAnnouncementTestSent,
} from '@tipme/contracts';
import { Button, InputField, Slip, TextareaField } from '@tipme/ui';
import {
  outcomeOf,
  type ActionOutcomeState,
} from '@/components/ops/action-outcome';
import { refusalWords } from '@/lib/ops-answers';
import {
  EMPTY_DRAFT,
  KINDS,
  MARKS,
  STARTERS,
  darkened,
  draftOf,
  markProblemWords,
  peopleCount as count,
  sameDraft,
  withTemplate,
} from '@/lib/ops-announcement-words';
import { when } from '@/lib/ops-client';
import { opsAct, opsFetch } from '@/lib/ops-staff-api';
import type { SessionResult } from '@/lib/session-client';
import { useLiveEvents, useLiveStatus } from '@/components/live/live-provider';
import type { LiveRead } from '@/lib/live-refetch';
import { ownTimerRuns } from '@/lib/own-timer';

const ANNOUNCEMENTS_CHANGED: readonly LiveEventType[] = [
  'ops.announcements.changed',
];

// `live`: the stream started this read (not the person), so it is not staff activity.
const fetchList = (live?: LiveRead) =>
  opsFetch<OpsAnnouncementList>('/v1/ops/announcements', live);

export /**
 * The daily limit (owner, 15 Nov 2026): the email service sends a set number a day, so a send pauses
 * at the limit and carries on by itself. Plain words; the service is never named.
 */
function DailyLimitNotice({
  daily,
  sending,
}: {
  daily: OpsAnnouncementDailyLimit;
  sending: OpsAnnouncement | null;
}) {
  const limit = daily.limit.toLocaleString('en-NG');
  if (sending && daily.remaining === 0) {
    const total = sending.recipientCount ?? 0;
    const left = Math.max(0, total - sending.queuedCount);
    return (
      <Slip dense tone="neutral" title="Paused for the daily limit">
        <span data-testid="announcement-paused">
          Paused: today’s limit of {limit} is used. Sending continues
          automatically.
        </span>{' '}
        {sending.queuedCount.toLocaleString('en-NG')} of{' '}
        {total.toLocaleString('en-NG')} queued, {count(left)} still to go.
        {daily.freesAt && ` Room frees up from ${when(daily.freesAt)}.`}
      </Slip>
    );
  }
  return (
    <p className="tm-hint" data-testid="announcement-daily-limit">
      Announcement emails in the last 24 hours, tests included:{' '}
      {daily.used.toLocaleString('en-NG')} of {limit}. Change the limit in
      Switches.
    </p>
  );
}

export function Preview({ preview }: { preview: OpsAnnouncementPreview }) {
  const shown = [
    { label: 'Light', html: preview.html },
    { label: 'Dark', html: darkened(preview.html) },
    ...(preview.htmlWithoutName
      ? [
          {
            label: 'To someone with no page, so no name',
            html: preview.htmlWithoutName,
          },
        ]
      : []),
  ];
  return (
    <div className="ops-announcement-previews">
      {shown.map(({ label, html }) => (
        <figure key={label}>
          <figcaption>{label}</figcaption>
          {/* sandbox="": no scripts, no same-origin access, links can't navigate this page. */}
          <iframe
            className="ops-email-preview"
            title={`Email preview, ${label.toLowerCase()}: ${preview.subject}`}
            sandbox=""
            srcDoc={html}
          />
        </figure>
      ))}
    </div>
  );
}

/**
 * Today's announcements screen, as state and actions. `onAnswer` hears what an ask or a stop came
 * to (the poster's stamp); today's page passes nothing.
 */
export function useAnnouncements(
  onAnswer?: (action: 'ask' | 'cancel', kind: 'done' | 'waiting') => void,
) {
  const [list, setList] = useState<OpsAnnouncement[] | null>(null);
  const [setUp, setSetUp] = useState(true);
  const [daily, setDaily] = useState<OpsAnnouncementDailyLimit | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState<OpsAnnouncement | null>(null);
  const [draft, setDraft] = useState<OpsAnnouncementDraft>(EMPTY_DRAFT);
  // The heading and picture as they were before Plain, so trying it loses nothing.
  const [design, setDesign] = useState<Pick<
    OpsAnnouncementDraft,
    'heading' | 'picture'
  > | null>(null);
  const [preview, setPreview] = useState<OpsAnnouncementPreview | null>(null);
  const [error, setError] = useState('');
  const [said, setSaid] = useState('');
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<ActionOutcomeState | null>(null);

  const apply = useCallback((result: SessionResult<OpsAnnouncementList>) => {
    if (!result.ok) return setFailed(true);
    setList(result.data.rows);
    setSetUp(result.data.setUp);
    setDaily(result.data.dailyLimit);
    setOpen((current) =>
      current
        ? (result.data.rows.find((row) => row.id === current.id) ?? current)
        : current,
    );
  }, []);
  const load = useCallback(
    (live?: LiveRead) => fetchList(live).then(apply),
    [apply],
  );

  useEffect(() => {
    void fetchList().then(apply);
  }, [apply]);

  // While one sends, its count moves: the worker signals each queued batch and the stream reads
  // the list again. The 5 s timer below runs only when no stream covers the page.
  // The list is newest first; the worker sends the oldest one first.
  const sendingRow =
    list?.filter((row) => row.state === 'sending').at(-1) ?? null;
  const sending = sendingRow !== null;
  const paused = sending && daily?.remaining === 0;
  useLiveEvents(ANNOUNCEMENTS_CHANGED, (live) => load(live));
  const status = useLiveStatus();
  const ownTimer = ownTimerRuns(status);
  useEffect(() => {
    if (!sending || !ownTimer) return;
    const timer = setInterval(() => void load(), 5000);
    return () => clearInterval(timer);
  }, [sending, ownTimer, load]);

  const choose = (a: OpsAnnouncement | null) => {
    setOpen(a);
    setDraft(a ? draftOf(a) : EMPTY_DRAFT);
    setDesign(null);
    setPreview(null);
    setError('');
    setSaid('');
    setOutcome(null);
  };

  const editable = !open || open.state === 'draft';
  const unsaved = !open || !sameDraft(draftOf(open), draft);
  const problems = [
    ...announcementTextProblems(
      [
        draft.subject,
        draft.preheader,
        draft.heading ?? '',
        draft.text,
        draft.buttonLabel ?? '',
      ].join('\n'),
    ),
  ];
  const markProblems = announcementMarkProblems(draft);
  // A starter fills the whole form, so it is offered only over words nobody typed.
  const untouched =
    !open &&
    [EMPTY_DRAFT, ...STARTERS.map((starter) => starter.draft)].some((d) =>
      sameDraft(d, draft),
    );

  const set = <K extends keyof OpsAnnouncementDraft>(
    key: K,
    value: OpsAnnouncementDraft[K],
  ) => {
    setDraft((d) => ({ ...d, [key]: value }));
    setSaid('');
  };
  /** Several fields at once: a starter, or another template. */
  const replace = (next: OpsAnnouncementDraft) => {
    setDraft(next);
    setDesign(null);
    setPreview(null);
    setError('');
    setSaid('');
  };
  const wear = (template: AnnouncementTemplate) => {
    replace(withTemplate(draft, template, design));
    if (template === 'plain')
      setDesign(draft.template === 'plain' ? design : draft);
  };

  const fail = (answer: { status: number; code: string; message?: string }) =>
    setError(
      answer.code === 'VALIDATION_FAILED'
        ? 'Check the words: a subject and some text, a heading for a designed email, a button needs both a label and a link (a TipMe path like /pro, or an https link), and never the payment partner’s name.'
        : refusalWords(answer),
    );

  const save = async (): Promise<OpsAnnouncement | null> => {
    setError('');
    const answer = await opsAct<OpsAnnouncement>(
      open ? `/v1/ops/announcements/${open.id}` : '/v1/ops/announcements',
      {
        method: open ? 'PUT' : 'POST',
        body: open ? { ...draft, revision: open.revision } : draft,
      },
    );
    if (answer.kind !== 'done') {
      if (answer.kind === 'refused') fail(answer);
      return null;
    }
    setOpen(answer.data);
    setDraft(draftOf(answer.data));
    void load();
    return answer.data;
  };

  const onSave = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    const saved = await save();
    setBusy(false);
    if (saved) setSaid('Draft saved.');
  };

  const showPreview = async () => {
    setBusy(true);
    setError('');
    const result = await opsFetch<OpsAnnouncementPreview>(
      '/v1/ops/announcements/preview',
      { method: 'POST', body: draft },
    );
    setBusy(false);
    if (result.ok) setPreview(result.data);
    else fail(result);
  };

  const sendTest = async () => {
    setBusy(true);
    setSaid('');
    const saved = unsaved || !open ? await save() : open;
    if (!saved) return setBusy(false);
    const answer = await opsAct<OpsAnnouncementTestSent>(
      `/v1/ops/announcements/${saved.id}/test`,
      { method: 'POST' },
    );
    setBusy(false);
    if (answer.kind === 'refused')
      return setError(
        answer.code === 'INVALID_INPUT'
          ? 'Your staff account has no email address to send a test to.'
          : answer.code === 'ANNOUNCEMENT_EMAIL_NOT_SET_UP'
            ? 'Announcement email isn’t set up on this server, so no test can be sent.'
            : refusalWords(answer),
      );
    if (answer.kind === 'done')
      setSaid(`Test sent to ${answer.data.toHint}. It can take a minute.`);
  };

  const ask = async (reason: string): Promise<string | null> => {
    if (!open) return 'Save the draft first.';
    if (unsaved) return 'Save your changes first, so the approver sees them.';
    const answer = await opsAct<OpsAnnouncement>(
      `/v1/ops/announcements/${open.id}/send`,
      { method: 'POST', body: { reason, revision: open.revision } },
    );
    if (answer.kind === 'refused')
      return answer.code === 'ANNOUNCEMENT_NO_RECIPIENTS'
        ? 'Nobody in this audience can get announcements right now, so there is nothing to send.'
        : answer.code === 'ANNOUNCEMENT_EMAIL_NOT_SET_UP'
          ? 'Announcement email isn’t set up on this server, so nothing can be sent.'
          : refusalWords(answer);
    setOutcome(
      outcomeOf(
        answer,
        'Sending has started. It goes out at a steady rate.',
        'Nothing is sent until then.',
      ),
    );
    onAnswer?.('ask', answer.kind);
    await load();
    return null;
  };

  const cancel = async (reason: string): Promise<string | null> => {
    if (!open) return null;
    const answer = await opsAct<OpsAnnouncement>(
      `/v1/ops/announcements/${open.id}/cancel`,
      { method: 'POST', body: { reason } },
    );
    if (answer.kind === 'refused') return refusalWords(answer);
    if (answer.kind === 'done') setOpen(answer.data);
    onAnswer?.('cancel', answer.kind);
    await load();
    return null;
  };

  return {
    list,
    setUp,
    daily,
    failed,
    open,
    draft,
    preview,
    error,
    said,
    busy,
    outcome,
    sendingRow,
    paused,
    load,
    choose,
    editable,
    unsaved,
    problems,
    markProblems,
    untouched,
    set,
    replace,
    wear,
    onSave,
    showPreview,
    sendTest,
    ask,
    cancel,
  };
}

export type Announcements = ReturnType<typeof useAnnouncements>;

/** Today's editor: the kind, words, button and audience, then Save draft, Preview and the test. */
export function AnnouncementForm({ id, a }: { id: string; a: Announcements }) {
  const {
    draft,
    editable,
    open,
    set,
    replace,
    wear,
    untouched,
    problems,
    markProblems,
    error,
    said,
    busy,
    unsaved,
    setUp,
    onSave,
    showPreview,
    sendTest,
    preview,
  } = a;
  const designed = draft.template !== 'plain';
  // The email puts it there (packages/mail, announcement.ts); a choice from the menu comes first.
  const textPictureOnTop =
    draft.picture === 'none' && /^\s*\[picture\]/i.test(draft.text);
  const textHint = `Plain paragraphs, with a blank line between them. **Two stars** around words make them bold; a line starting “- ” is a bullet. Up to ${ANNOUNCEMENT_LIMITS.text.toLocaleString('en-NG')} characters.`;

  return (
    <>
      <form className="ops-reason" onSubmit={(e) => void onSave(e)} noValidate>
        <fieldset disabled={!editable} className="ops-announcement-fields">
          {!open && (
            <div
              role="group"
              aria-labelledby={`${id}-start`}
              className="ops-announcement-start"
            >
              <p id={`${id}-start`}>Start from</p>
              <div className="ops-actions">
                {STARTERS.map((starter) => (
                  <Button
                    key={starter.id}
                    variant="secondary"
                    disabled={!untouched}
                    onClick={() => replace(starter.draft)}
                  >
                    {starter.label}
                  </Button>
                ))}
              </div>
              <p className="tm-hint">
                {untouched
                  ? 'Fills in an email you can change, or write your own below.'
                  : 'You’ve started writing. To start from one of these, open a new announcement.'}
              </p>
            </div>
          )}
          <fieldset className="ops-announcement-kinds">
            <legend>What kind of announcement?</legend>
            {KINDS.map((kind) => (
              <label key={kind.value} className="ops-radio">
                <input
                  type="radio"
                  name={`${id}-kind`}
                  value={kind.value}
                  checked={draft.kind === kind.value}
                  onChange={() => {
                    set('kind', kind.value);
                    if (kind.value === 'service') set('audience', 'everyone');
                  }}
                />
                <span>
                  <strong>{kind.label}</strong>
                  <span className="tm-hint">{kind.hint}</span>
                </span>
              </label>
            ))}
          </fieldset>
          {draft.kind === 'service' && (
            <Slip dense tone="neutral" title="Is this a service notice?">
              <ul className="ops-announcement-checklist">
                <li>
                  Only for changes to fees, terms or how TipMe works for the
                  person reading it.
                </li>
                <li>
                  Anything promotional (a new feature to try, an offer, a story)
                  is News.
                </li>
                <li>
                  Plain facts and dates; say “tips” for money, and “our payment
                  partner”, never its name.
                </li>
              </ul>
            </Slip>
          )}
          <InputField
            id={`${id}-subject`}
            label="Subject"
            value={draft.subject}
            maxLength={ANNOUNCEMENT_LIMITS.subject}
            onChange={(e) => set('subject', e.target.value)}
          />
          <InputField
            id={`${id}-preheader`}
            label="Preview line"
            hint="Shown after the subject in most inboxes. No one’s private details."
            value={draft.preheader}
            maxLength={ANNOUNCEMENT_LIMITS.preheader}
            onChange={(e) => set('preheader', e.target.value)}
          />
          <div className="tm-field">
            <label htmlFor={`${id}-template`}>Template</label>
            <select
              id={`${id}-template`}
              className="tm-input"
              value={draft.template}
              onChange={(e) => wear(e.target.value as AnnouncementTemplate)}
            >
              {ANNOUNCEMENT_TEMPLATES.map((template) => (
                <option key={template} value={template}>
                  {ANNOUNCEMENT_TEMPLATE_WORDS[template]}
                </option>
              ))}
            </select>
          </div>
          {designed && (
            <>
              <TextareaField
                id={`${id}-heading`}
                label="Heading"
                hint="The large words at the top. {name} is the name on their page; without one, it’s left out."
                rows={2}
                value={draft.heading ?? ''}
                maxLength={ANNOUNCEMENT_LIMITS.heading}
                onChange={(e) => set('heading', e.target.value)}
              />
              <div className="tm-field">
                <label htmlFor={`${id}-picture`}>Picture at the top</label>
                <select
                  id={`${id}-picture`}
                  className="tm-input"
                  value={draft.picture}
                  aria-describedby={
                    textPictureOnTop ? `${id}-picture-hint` : undefined
                  }
                  onChange={(e) =>
                    set('picture', e.target.value as AnnouncementPicture)
                  }
                >
                  {ANNOUNCEMENT_PICTURES.map((picture) => (
                    <option key={picture} value={picture}>
                      {ANNOUNCEMENT_PICTURE_WORDS[picture]}
                    </option>
                  ))}
                </select>
                {textPictureOnTop && (
                  <p id={`${id}-picture-hint`} className="tm-hint">
                    The text starts with a picture, so that one goes at the top.
                  </p>
                )}
              </div>
            </>
          )}
          <TextareaField
            id={`${id}-text`}
            label="Text"
            hint={textHint}
            rows={12}
            value={draft.text}
            maxLength={ANNOUNCEMENT_LIMITS.text}
            onChange={(e) => set('text', e.target.value)}
          />
          {designed && (
            <details className="ops-announcement-marks">
              <summary>What you can type in the text</summary>
              <dl>
                {MARKS.map(({ example, means }) => (
                  <div key={example}>
                    <dt>
                      <code>{example}</code>
                    </dt>
                    <dd>{means}</dd>
                  </div>
                ))}
              </dl>
            </details>
          )}
          <InputField
            id={`${id}-button-label`}
            label="Button label (optional)"
            value={draft.buttonLabel ?? ''}
            maxLength={ANNOUNCEMENT_LIMITS.buttonLabel}
            onChange={(e) => set('buttonLabel', e.target.value || null)}
          />
          <InputField
            id={`${id}-button-url`}
            label="Button link (optional)"
            hint="A TipMe path such as /pro, or an https link."
            value={draft.buttonUrl ?? ''}
            maxLength={ANNOUNCEMENT_LIMITS.buttonUrl}
            onChange={(e) => set('buttonUrl', e.target.value || null)}
          />
          <div className="tm-field">
            <label htmlFor={`${id}-audience`}>Who gets it</label>
            <select
              id={`${id}-audience`}
              className="tm-input"
              disabled={draft.kind === 'service'}
              aria-describedby={`${id}-audience-hint`}
              value={draft.audience}
              onChange={(e) =>
                set('audience', e.target.value as AnnouncementAudience)
              }
            >
              {ANNOUNCEMENT_AUDIENCES.map((audience) => (
                <option key={audience} value={audience}>
                  {ANNOUNCEMENT_AUDIENCE_WORDS[audience]}
                </option>
              ))}
            </select>
            <p id={`${id}-audience-hint`} className="tm-hint">
              {draft.kind === 'service'
                ? 'A service notice goes to everyone.'
                : draft.kind === 'update'
                  ? 'Within it, everyone who hasn’t turned these emails off.'
                  : 'Within it, only people who turned on news and announcements.'}
            </p>
          </div>
        </fieldset>
        {problems.length > 0 && (
          <Slip dense tone="error" title="This can’t go to users as it is">
            {problems.includes('provider_name') &&
              'Say “our payment partner”, never its name. '}
            {problems.includes('regulatory_claim') &&
              'Don’t say or imply that a regulator approved TipMe.'}
          </Slip>
        )}
        {markProblems.length > 0 && (
          <Slip dense tone="error" title="Something would show wrong">
            {markProblems.map((problem) => markProblemWords[problem]).join(' ')}
          </Slip>
        )}
        {error && (
          <Slip dense tone="error" title="Not done">
            {error}
          </Slip>
        )}
        {said && (
          <Slip dense tone="done" title="Done">
            {said}
          </Slip>
        )}
        <div className="ops-actions">
          {editable && (
            <Button
              variant="continue"
              type="submit"
              disabled={busy || !unsaved}
              aria-busy={busy}
            >
              Save draft
            </Button>
          )}
          <Button
            variant="secondary"
            disabled={busy}
            onClick={() => void showPreview()}
          >
            Preview
          </Button>
          {setUp && (
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() => void sendTest()}
            >
              Send a test to me
            </Button>
          )}
        </div>
      </form>
      {preview && <Preview preview={preview} />}
    </>
  );
}
