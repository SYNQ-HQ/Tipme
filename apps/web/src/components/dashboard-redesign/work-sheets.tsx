'use client';
import { useId, useState } from 'react';
import {
  SHARE_REPORT_LIMIT,
  SHARE_REPORT_REASONS,
  type MyMembership,
  type ShareReportReason,
} from '@tipme/contracts';
import { leaveMembership, updateMembership } from '@/lib/business/members-api';
import { reportBusiness } from '@/lib/business/shares-api';
import {
  Field,
  Main,
  Problem,
  Quiet,
  SetSheet,
  Switch,
} from './settings-parts';

const FAILED = 'That didn’t go through. Please try again.';
const REASON_WORDS: Record<ShareReportReason, string> = {
  pressure: 'I’m being pressured to accept a share',
  wrong_share: 'The share isn’t what we agreed',
  other: 'Something else',
};

type SheetProps = {
  membership: MyMembership;
  onClose: () => void;
  /** It worked: the sheet closes, says so, and the page reads again. */
  onDone: (words: string) => void;
};

/** The name and photo customers see at this place. */
export function ShownSheet({ membership, onClose, onDone }: SheetProps) {
  const [name, setName] = useState(membership.shownName);
  const [photo, setPhoto] = useState(membership.showPhoto);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<'' | 'name' | 'failed'>('');
  const save = async () => {
    if (busy) return;
    const shownName = name.trim();
    if (shownName === '' || Array.from(shownName).length > 30)
      return setProblem('name');
    setBusy(true);
    setProblem('');
    const result = await updateMembership(membership.memberId, {
      shownName,
      showPhoto: photo,
    });
    setBusy(false);
    if (result.ok) onDone('Saved');
    else setProblem(result.fields?.includes('shownName') ? 'name' : 'failed');
  };
  return (
    <SetSheet title="How customers see you" busy={busy} onClose={onClose}>
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <Field
          label={`Name at ${membership.location.name}`}
          value={name}
          autoComplete="off"
          error={problem === 'name' ? 'Use 1 to 30 characters.' : ''}
          onChange={(event) => setName(event.target.value)}
        />
        <Switch title="Show my photo" on={photo} onChange={setPhoto} />
        <Problem text={problem === 'failed' ? FAILED : ''} />
        <Main busy={busy}>Save</Main>
      </form>
    </SetSheet>
  );
}

export function LeaveSheet({ membership, onClose, onDone }: SheetProps) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const leave = async () => {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    const result = await leaveMembership(membership.memberId);
    setBusy(false);
    // 404: already gone, which is what was asked for.
    if (result.ok || result.status === 404)
      onDone(`You left ${membership.business.name}`);
    else setFailed(true);
  };
  return (
    <SetSheet
      title={`Leave ${membership.location.name}?`}
      busy={busy}
      onClose={onClose}
    >
      <p className="dr-soft">
        You stop showing there straight away. Your tips and balance stay yours.
      </p>
      <Problem text={failed ? FAILED : ''} />
      <Main type="button" busy={busy} onClick={() => void leave()}>
        Leave
      </Main>
      <Quiet disabled={busy} onClick={onClose}>
        Stay
      </Quiet>
    </SetSheet>
  );
}

/** Only TipMe reads this; the business is never told. */
export function ReportBusinessSheet({
  membership,
  onClose,
  onDone,
}: SheetProps) {
  const id = useId();
  const [reason, setReason] = useState<ShareReportReason>('pressure');
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const send = async () => {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    const text = body.trim();
    const result = await reportBusiness(membership.memberId, {
      reason,
      ...(text ? { body: text } : {}),
    });
    setBusy(false);
    if (result.ok) onDone('Report sent. Thank you.');
    else setFailed(true);
  };
  return (
    <SetSheet title="What’s wrong?" busy={busy} onClose={onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void send();
        }}
      >
        <fieldset className="dr-choices">
          <legend className="sr-only">Reason</legend>
          {SHARE_REPORT_REASONS.map((option) => (
            <label key={option}>
              <input
                type="radio"
                name="reason"
                checked={reason === option}
                onChange={() => setReason(option)}
              />
              {REASON_WORDS[option]}
            </label>
          ))}
        </fieldset>
        <label className="dr-field" htmlFor={`${id}-more`}>
          Tell us more, if you like
        </label>
        <textarea
          id={`${id}-more`}
          className="dr-input dr-input--words"
          rows={3}
          maxLength={SHARE_REPORT_LIMIT}
          value={body}
          onChange={(event) => setBody(event.target.value)}
        />
        <p className="dr-soft">
          Only TipMe reads this. {membership.business.name} isn’t told.
        </p>
        <Problem text={failed ? FAILED : ''} />
        <Main busy={busy}>Send report</Main>
      </form>
    </SetSheet>
  );
}
