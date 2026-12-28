import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type { InvitationAnswer, InvitationPreview } from '@tipme/contracts';
import {
  invitationProblem,
  type InvitationOutcome,
  type InvitationProblem,
  type useInvitations,
} from '@/app/dashboard/work/use-invitations';
import {
  acceptInvitation,
  declineInvitation,
  setInvitationBlock,
} from '@/lib/business/members-api';
import { inviteWords } from '@/lib/redesign-work';
import { Lead, Line, ListPanel } from '~/business/parts';
import { Flow, SheetActs, Step } from '~/business/sheets';
import { Panel, Problem, Slip } from '~/ui/parts';
import { Button, TextButton } from '~/ui/press';
import { useTheme } from '~/ui/theme';
import { say } from '~/ui/toast';
import { Quiet } from '~/withdraw/parts';

const PROBLEM_WORDS: Record<InvitationProblem, string> = {
  not_live: 'Your TipMe page needs to be live first.',
  invalid:
    'This invitation isn’t valid any more. Ask the business for a new one.',
  already: 'You’re already there, so there’s nothing to accept.',
  failed: 'We couldn’t do that. Please try again.',
};

/** Invitations come above everything else on Work. */
export function WorkInvitations({
  from,
}: {
  from: ReturnType<typeof useInvitations>;
}) {
  const { linked, invitations } = from;
  return (
    <>
      {from.linkInvalid && (
        <Lead
          title="That invitation isn’t valid any more"
          body="It may have been used, or sent to another account. Ask the business for a new one."
        />
      )}
      {linked && (
        <Invitation
          invitation={linked.preview}
          answer={{ code: linked.code }}
          onAnswered={(outcome) =>
            from.answered(linked.preview.businessName, outcome, true)
          }
        />
      )}
      {invitations.map((invitation) => (
        <Invitation
          key={invitation.id}
          invitation={invitation}
          answer={{ invitationId: invitation.id }}
          businessId={invitation.businessId}
          onAnswered={(outcome) =>
            from.answered(invitation.businessName, outcome, false)
          }
        />
      ))}
      {from.blocked.length > 0 && (
        <ListPanel title="Invitations you stopped">
          {from.blocked.map((entry, i) => (
            <Line key={entry.businessId} first={i === 0} title={entry.name}>
              <Button
                label="Allow again"
                hint={entry.name}
                kind="quiet"
                small
                onPress={() =>
                  void from.allow(entry).then((ok) => {
                    if (!ok) say(PROBLEM_WORDS.failed);
                  })
                }
              />
            </Line>
          ))}
        </ListPanel>
      )}
    </>
  );
}

function Invitation({
  invitation,
  answer,
  businessId,
  onAnswered,
}: {
  invitation: InvitationPreview;
  answer: InvitationAnswer;
  /** Set for one sent to this account: it can stop that business inviting it. */
  businessId?: string;
  onAnswered: (outcome: InvitationOutcome) => void;
}) {
  const t = useTheme();
  const [doing, setDoing] = useState<InvitationOutcome | null>(null);
  const [problem, setProblem] = useState<InvitationProblem | null>(null);
  const [stopping, setStopping] = useState(false);
  const words = inviteWords(invitation);
  const busy = doing !== null;
  const run = async (
    step: () => Promise<{ ok: true } | { ok: false; code: string }>,
    outcome: InvitationOutcome,
  ) => {
    if (busy) return;
    setDoing(outcome);
    setProblem(null);
    const result = await step();
    setDoing(null);
    setStopping(false);
    if (result.ok) onAnswered(outcome);
    else setProblem(invitationProblem(result.code));
  };
  return (
    <Panel title={words.title} testID="work-invitation">
      <Quiet>{words.small}</Quiet>
      {!invitation.verified && (
        <View style={styles.slip}>
          <Slip>TipMe hasn’t checked this business yet.</Slip>
        </View>
      )}
      <Problem>{problem && PROBLEM_WORDS[problem]}</Problem>
      {problem === 'not_live' && (
        <TextButton
          label="Go to Settings"
          color={t.sheetLink}
          href="/dashboard/settings"
        />
      )}
      <View style={styles.acts}>
        <Button
          full
          kind="purple"
          label="Accept"
          busy={doing === 'accepted'}
          disabled={busy && doing !== 'accepted'}
          onPress={() => void run(() => acceptInvitation(answer), 'accepted')}
        />
        <Button
          full
          kind="quiet"
          label="Decline"
          busy={doing === 'declined'}
          disabled={busy && doing !== 'declined'}
          onPress={() => void run(() => declineInvitation(answer), 'declined')}
        />
      </View>
      {businessId && (
        <TextButton
          label={`Stop invitations from ${invitation.businessName}`}
          color={t.sheetLink}
          onPress={() => setStopping(true)}
        />
      )}
      <Flow
        onClose={() => setStopping(false)}
        step={
          stopping &&
          businessId && (
            <Step title="Stop their invitations?" busy={busy}>
              <Quiet>
                {`${invitation.businessName} won’t be able to invite you. You can allow them again on this page.`}
              </Quiet>
              <SheetActs
                main="Stop invitations"
                other="Go back"
                busy={busy}
                onMain={() =>
                  void run(
                    () => setInvitationBlock(businessId, true),
                    'stopped',
                  )
                }
                onOther={() => setStopping(false)}
              />
            </Step>
          )
        }
      />
    </Panel>
  );
}

const styles = StyleSheet.create({
  slip: { marginTop: 12 },
  acts: { gap: 8, marginTop: 16, marginBottom: 4 },
});
