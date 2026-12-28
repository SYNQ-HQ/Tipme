import { useState } from 'react';
import {
  SHARE_REPORT_LIMIT,
  SHARE_REPORT_REASONS,
  type MyMembership,
  type ShareReportReason,
} from '@tipme/contracts';
import { leaveMembership, updateMembership } from '@/lib/business/members-api';
import { reportBusiness } from '@/lib/business/shares-api';
import { Ask, FAILED, SheetActs, Step, useRun } from '~/business/sheets';
import { Field } from '~/ui/field';
import { Choices, Problem, SwitchRow } from '~/ui/parts';
import { Quiet } from '~/withdraw/parts';

const REASON_WORDS: Record<ShareReportReason, string> = {
  pressure: 'I’m being pressured to accept a share',
  wrong_share: 'The share isn’t what we agreed',
  other: 'Something else',
};

type StepProps = {
  membership: MyMembership;
  /** It worked: the sheet closes, says so, and the page reads again. */
  onDone: (words: string) => void;
};

/** The name and photo customers see at this place. */
export function ShownStep({ membership, onDone }: StepProps) {
  const [name, setName] = useState(membership.shownName);
  const [photo, setPhoto] = useState(membership.showPhoto);
  const [wrong, setWrong] = useState(false);
  const { busy, problem, go } = useRun();
  const save = async () => {
    const shownName = name.trim();
    setWrong(false);
    if (shownName === '' || Array.from(shownName).length > 30)
      return setWrong(true);
    const result = await updateMembership(membership.memberId, {
      shownName,
      showPhoto: photo,
    });
    if (result.ok) return onDone('Saved');
    if (result.fields?.includes('shownName')) return setWrong(true);
    return FAILED;
  };
  return (
    <Step title="How customers see you" busy={busy}>
      <Field
        label={`Name at ${membership.location.name}`}
        value={name}
        autoComplete="off"
        autoCapitalize="words"
        editable={!busy}
        problem={wrong ? 'Use 1 to 30 characters.' : undefined}
        onChangeText={setName}
      />
      <SwitchRow
        on="sheet"
        first
        label="Show my photo"
        value={photo}
        disabled={busy}
        onChange={setPhoto}
      />
      <Problem>{problem}</Problem>
      <SheetActs main="Save" busy={busy} onMain={() => void go(save)} />
    </Step>
  );
}

export const LeaveStep = ({
  membership,
  onDone,
  onClose,
}: StepProps & { onClose: () => void }) => (
  <Ask
    title={`Leave ${membership.location.name}?`}
    words="You stop showing there straight away. Your tips and balance stay yours."
    yes="Leave"
    no="Stay"
    onClose={onClose}
    run={async () => {
      const result = await leaveMembership(membership.memberId);
      // 404: already gone, which is what was asked for.
      if (!result.ok && result.status !== 404) return FAILED;
      onDone(`You left ${membership.business.name}`);
    }}
  />
);

/** Only TipMe reads this; the business is never told. */
export function ReportStep({ membership, onDone }: StepProps) {
  const [reason, setReason] = useState<ShareReportReason>('pressure');
  const [body, setBody] = useState('');
  const { busy, problem, go } = useRun();
  const send = async () => {
    const text = body.trim();
    const result = await reportBusiness(membership.memberId, {
      reason,
      ...(text ? { body: text } : {}),
    });
    if (!result.ok) return FAILED;
    onDone('Report sent. Thank you.');
  };
  return (
    <Step title="What’s wrong?" busy={busy}>
      <Choices
        label="Reason"
        options={SHARE_REPORT_REASONS.map((id) => ({
          id,
          label: REASON_WORDS[id],
        }))}
        value={reason}
        onChange={setReason}
      />
      <Field
        label="Tell us more, if you like"
        multiline
        maxLength={SHARE_REPORT_LIMIT}
        value={body}
        editable={!busy}
        onChangeText={setBody}
      />
      <Quiet>
        {`Only TipMe reads this. ${membership.business.name} isn’t told.`}
      </Quiet>
      <Problem>{problem}</Problem>
      <SheetActs main="Send report" busy={busy} onMain={() => void go(send)} />
    </Step>
  );
}
