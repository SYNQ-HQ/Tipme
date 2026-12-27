'use client';
import Link from 'next/link';
import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react';
import {
  GIVING_DOCUMENT_TYPES,
  type GivingDocumentKind,
  type GivingDocumentType,
  type GivingVerificationView,
} from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import type { SectionProps } from '@/app/dashboard/giving/giving-shell';
import {
  useOwnerVerification,
  useSentDocuments,
} from '@/app/dashboard/giving/sections/use-verification';
import { useVerificationForm } from '@/app/dashboard/giving/sections/use-verification-form';
import { NavIcon } from '@/components/dashboard-poster/nav-icons';
import { useLiveEvents } from '@/components/live/live-provider';
import { useOnline } from '@/components/use-online';
import { latestDocument, type VerificationDraft } from '@/lib/giving/get-ready';
import {
  dayAndMonth,
  paperLine,
  PAPERS,
  whatIsMissing,
  whyNot,
} from '@/lib/redesign-giving-start';
import { useObjectUrl } from '@/lib/use-object-url';
import { LinesField } from './dev-parts';
import { Bone, LoadFailedCard, Pair } from './parts';
import { Field, Problem } from './settings-parts';

type Say = (words: string) => void;
/** TipMe's answer comes with a notice. */
const NOTIFICATIONS_CHANGED = ['notifications.changed'] as const;

/**
 * Sending your details to TipMe, inside Details (batch 10, approved 27 Dec 2026). Every read, check of
 * a file, save and send is today's (use-verification.ts, use-verification-form.ts). Only the owner
 * may read them or send them. Never "approved", "licensed" or "regulated".
 */
export function GivingCheck({
  shown,
  say,
  refresh,
  ...props
}: SectionProps & {
  /** On screen: it stays in the page behind the others. */
  shown: boolean;
  say: Say;
  /** Reads the organisation again, behind what is shown. */
  refresh: () => Promise<void>;
}) {
  const { name, status, role, verification } = props.organisation;
  if (status === 'suspended')
    return (
      <Told title="Paused by TipMe">
        Your page doesn’t take gifts for now.{' '}
        <Link className="dr-biz__link" href="/dashboard/help">
          Contact TipMe
        </Link>
      </Told>
    );
  if (status === 'verified') return <Verified name={name} />;
  if (role !== 'owner')
    return verification === 'submitted' ? (
      <Told title="TipMe is checking">
        We’ll email the owner when we’re done.
      </Told>
    ) : (
      <Told title="The owner sends this">
        Only the owner can send {name}’s details to TipMe.
      </Told>
    );
  return <Owners {...props} shown={shown} say={say} refresh={refresh} />;
}

const Told = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="dr-card">
    <p className="dr-lead">{title}</p>
    <p className="dr-quiet">{children}</p>
  </section>
);
const Verified = ({ name }: { name: string }) => (
  <Told title={`TipMe has verified ${name}`}>
    Your page shows the Verified badge.
  </Told>
);

function Owners({
  organisation,
  onChange,
  shown,
  say,
  refresh,
}: SectionProps & {
  shown: boolean;
  say: Say;
  refresh: () => Promise<void>;
}) {
  const { view, setView, retry, sentLine, onSent } = useOwnerVerification(
    organisation,
    onChange,
  );
  const state = view?.state;
  // While TipMe is checking, its answer can come at any time: read again when a notice arrives, on
  // the way back from another part, and on the way back to the tab.
  const again = async () => {
    if (state === 'submitted') await retry();
  };
  useLiveEvents(NOTIFICATIONS_CHANGED, again, { resync: false });
  const latest = useRef(again);
  useEffect(() => {
    latest.current = again;
  });
  useEffect(() => {
    if (!shown) return;
    const look = () => void latest.current();
    look();
    window.addEventListener('focus', look);
    return () => window.removeEventListener('focus', look);
  }, [shown]);
  // Answered: the rest of the page has to know too.
  const { verification } = organisation;
  const answered =
    state === 'approved' ||
    (state === 'more_needed' && verification === 'submitted');
  useEffect(() => {
    if (answered) void refresh();
  }, [answered, refresh]);

  if (view === undefined)
    return (
      <div role="status" className="dr-panel dr-bones">
        <span className="sr-only">Loading your details</span>
        <Bone height={28} width="50%" />
        <Bone height={54} />
        <Bone height={54} />
      </div>
    );
  if (view === null) return <LoadFailedCard onRetry={retry} />;
  if (view.state === 'approved') return <Verified name={organisation.name} />;
  if (view.state === 'submitted')
    return (
      <>
        <section className="dr-panel">
          <h2 ref={sentLine} tabIndex={-1}>
            We’re checking your details
          </h2>
          <p className="dr-soft">
            {view.submittedAt &&
              `You sent them on ${dayAndMonth(view.submittedAt)}. `}
            We’ll tell you here and by email. You can keep setting up.
          </p>
        </section>
        <Sent organisationId={organisation.id} view={view} />
      </>
    );
  return (
    <>
      {view.state === 'more_needed' && (
        <section className="dr-panel">
          <h2>TipMe needs one more thing</h2>
          <p className="dr-slip dr-give__note">
            {view.staffNote ?? 'Look over your details, then send them again.'}
          </p>
        </section>
      )}
      <Form
        organisation={organisation}
        view={view}
        onView={setView}
        onSent={onSent}
        say={say}
      />
    </>
  );
}

function Sent({
  organisationId,
  view,
}: {
  organisationId: string;
  view: GivingVerificationView;
}) {
  const { blobs, sent } = useSentDocuments(
    organisationId,
    view.documents,
    view.requiredDocuments,
  );
  const told: [string, string | null][] = [
    ['Registered name', view.registeredName],
    ['Registration number', view.registrationNumber],
    ['Who to contact', view.contactPerson],
    ['How they act for you', view.authorityNote],
  ];
  return (
    <section className="dr-panel">
      <h2>What you sent</h2>
      <dl className="dr-pairs">
        {told.map(
          ([label, value]) =>
            value && (
              <Pair key={label} label={label}>
                {value}
              </Pair>
            ),
        )}
      </dl>
      <div className="dr-files">
        {sent.map(({ kind, document: { id, ...paper } }) => (
          <Paper
            key={id}
            title={PAPERS[kind]}
            line={paperLine({
              name: blobs.nameOf(id),
              size: paper.sizeBytes,
              uploadedAt: paper.uploadedAt,
            })}
            type={paper.contentType}
            blob={blobs.blobOf(id)}
            onRetry={
              blobs.stateOf(id) === 'failed' ? () => blobs.retry(id) : undefined
            }
          />
        ))}
      </div>
    </section>
  );
}

/** One paper: its picture, its name, and the way to open it in full once it has loaded. */
function Paper({
  title,
  line,
  type,
  blob,
  problem,
  onRetry,
  children,
}: {
  title: string;
  line?: string;
  type?: GivingDocumentType;
  blob?: Blob | null;
  problem?: ReactNode;
  /** It is saved, but couldn't be loaded to look at. */
  onRetry?: () => void;
  /** What can be done with it. */
  children?: ReactNode;
}) {
  const url = useObjectUrl(blob ?? null);
  const root = useRef<HTMLDivElement>(null);
  const inside = (
    <>
      {url && type !== 'application/pdf' ? (
        // eslint-disable-next-line @next/next/no-img-element -- a private, in-memory picture
        <img className="dr-file__face" src={url} alt="" />
      ) : (
        <i className="dr-file__face" data-empty={!type} aria-hidden="true">
          <NavIcon name="doc" />
        </i>
      )}
      <span className="dr-file__words">
        <b>{title}</b>
        {line && <small>{line}</small>}
        {url && <span className="sr-only"> (opens in a new tab)</span>}
      </span>
    </>
  );
  return (
    <div className="dr-file" ref={root} tabIndex={-1}>
      {url ? (
        <a className="dr-file__open" href={url} target="_blank" rel="noopener">
          {inside}
          {!children && <NavIcon name="chev" />}
        </a>
      ) : (
        <div className="dr-file__open">{inside}</div>
      )}
      {children}
      {onRetry && (
        <p className="dr-file__problem" role="alert">
          We have it, but it didn’t load here.{' '}
          <button
            type="button"
            className="dr-panel__link"
            onClick={() => {
              // The button goes as it loads: the paper keeps the place.
              root.current?.focus();
              onRetry();
            }}
          >
            Load it again
          </button>
        </p>
      )}
      {problem}
    </div>
  );
}

const ACCEPT = GIVING_DOCUMENT_TYPES.join(',');
const { tooBig: TOO_BIG, sending: SENDING } = GIVING_COPY.setup.verification;

function Form({
  organisation,
  view,
  onView,
  onSent,
  say,
}: Parameters<typeof useVerificationForm>[0] & { say: Say }) {
  const form = useVerificationForm({ organisation, view, onView, onSent });
  const { draft, busy, line } = form;
  const online = useOnline();
  // Marked once they press Send; each mark goes when its own thing is put right.
  const [asked, setAsked] = useState(false);
  const missing = asked ? whatIsMissing(view, draft) : {};
  /** What was last tried, so that a failure says which. Null: nothing left this page. */
  const [tried, setTried] = useState<
    'send' | 'save' | GivingDocumentKind | null
  >(null);
  const [added, setAdded] = useState<GivingDocumentKind | null>(null);
  const adding = view.requiredDocuments.find((kind) => form.pending[kind]);
  const failed = line.tone === 'error' ? whyNot(line.text) : '';
  const whole = tried === 'send' || tried === 'save';

  const root = useRef<HTMLFormElement>(null);
  const said = useRef<HTMLDivElement>(null);
  const [refused, setRefused] = useState(0);
  useEffect(() => {
    if (!refused) return;
    const top = said.current?.hasChildNodes() ? said.current : null;
    const first = root.current?.querySelector<HTMLElement>(
      '[aria-invalid="true"], [data-missing]',
    );
    (top ?? first)?.focus();
  }, [refused]);

  const send = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setAsked(true);
    setTried(form.sendable ? 'send' : null);
    if (!form.sendable) return setRefused((n) => n + 1);
    await form.send();
    setRefused((n) => n + 1);
  };
  const save = async () => {
    if (busy) return;
    setTried('save');
    if (await form.onSave()) say('Saved');
    else setRefused((n) => n + 1);
  };

  const field = (key: keyof VerificationDraft) => ({
    value: draft[key],
    readOnly: busy,
    error:
      (key === 'registeredName' || key === 'contactPerson'
        ? missing[key]
        : undefined) ??
      (form.errors[key] ? 'We couldn’t read this. Check it.' : undefined),
    onChange: (event: { target: { value: string } }) =>
      form.setDraft((d) => ({ ...d, [key]: event.target.value })),
  });
  return (
    <form
      ref={root}
      className="dr-panel dr-sendform dr-give__form"
      noValidate
      onSubmit={(event) => void send(event)}
    >
      <div role="alert" ref={said} tabIndex={-1} className="dr-give__said">
        {failed && whole && (
          <p className="dr-slip">
            <b>We couldn’t {tried} it.</b>
            {failed} Everything you typed is still here.
          </p>
        )}
      </div>
      <p role="status" className="sr-only">
        {adding
          ? `Adding ${PAPERS[adding]}`
          : added
            ? `${PAPERS[added]} added`
            : ''}
      </p>
      <Field
        label="Registered name"
        maxLength={120}
        required
        autoComplete="off"
        hint="As on your certificate. Your bank account must be in this name too."
        {...field('registeredName')}
      />
      <Field
        label="Registration number (CAC), if you have one"
        maxLength={40}
        autoComplete="off"
        {...field('registrationNumber')}
      />
      <Field
        label="Who should we contact?"
        maxLength={80}
        required
        autoComplete="name"
        {...field('contactPerson')}
      />
      <LinesField
        label="Not named on the certificate? Say how they act for you"
        rows={2}
        maxLength={500}
        autoCapitalize="sentences"
        spellCheck
        hint="You can leave this empty."
        {...field('authorityNote')}
      />
      <h3>Papers</h3>
      <p className="dr-soft">
        PDF, PNG or JPEG, up to 5 MB each. A clear photo is fine.
      </p>
      <div className="dr-files">
        {view.requiredDocuments.map((kind) => {
          const saved = latestDocument(view, kind);
          const picked = form.pending[kind];
          const title = PAPERS[kind];
          const id = `${form.id}-${kind}`;
          const problem = form.fileErrors[kind]
            ? form.fileErrors[kind] === TOO_BIG
              ? 'That file is over 5 MB. Choose a smaller one.'
              : form.fileErrors[kind]
            : tried === kind && failed
              ? `We couldn’t add that file. ${failed}`
              : missing[kind];
          return (
            <Paper
              key={kind}
              title={title}
              line={
                picked
                  ? 'Adding…'
                  : saved
                    ? paperLine({
                        name: form.blobs.nameOf(saved.id),
                        size: saved.sizeBytes,
                        uploadedAt: saved.uploadedAt,
                      })
                    : undefined
              }
              type={
                picked
                  ? (picked.blob.type as GivingDocumentType)
                  : saved?.contentType
              }
              blob={
                picked
                  ? picked.blob
                  : saved
                    ? form.blobs.blobOf(saved.id)
                    : null
              }
              onRetry={
                saved && !picked && form.blobs.stateOf(saved.id) === 'failed'
                  ? () => form.blobs.retry(saved.id)
                  : undefined
              }
              problem={<Problem id={`${id}-problem`} text={problem} />}
            >
              <button
                type="button"
                className="dr-btn dr-btn--quiet dr-btn--small"
                aria-label={`${saved ? 'Replace' : 'Add'} ${title}`}
                aria-describedby={`${id}-problem`}
                aria-disabled={busy || undefined}
                data-missing={problem ? '' : undefined}
                onClick={() => !busy && form.openPicker(kind)}
              >
                {saved ? 'Replace' : 'Add'}
              </button>
              <input
                ref={form.pickerRef(kind)}
                type="file"
                // Never display:none: some browsers won't open it.
                className="sr-only"
                tabIndex={-1}
                aria-hidden="true"
                accept={ACCEPT}
                onChange={(event) => {
                  setTried(kind);
                  setAdded(null);
                  void form
                    .upload(kind, event.target.files?.[0])
                    .then((ok) => ok && setAdded(kind));
                  event.target.value = '';
                }}
              />
            </Paper>
          );
        })}
      </div>
      {form.rereadFailed && (
        <p className="dr-problem" role="alert">
          It was added, but didn’t show here.{' '}
          <button
            type="button"
            className="dr-panel__link"
            onClick={() => void form.reread()}
          >
            Try again
          </button>
        </p>
      )}
      <div className="dr-sendform__acts">
        <button
          type="submit"
          className="dr-btn dr-btn--purple"
          disabled={!online}
          aria-disabled={busy || undefined}
        >
          {!online
            ? 'Send when you’re back online'
            : busy && line.text === SENDING
              ? 'Sending…'
              : view.state === 'more_needed'
                ? 'Send it again'
                : 'Send to TipMe'}
        </button>
        <button
          type="button"
          className="dr-btn dr-btn--quiet"
          aria-disabled={busy || undefined}
          onClick={() => void save()}
        >
          Save for later
        </button>
      </div>
    </form>
  );
}
