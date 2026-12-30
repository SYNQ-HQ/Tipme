import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Ask } from '~/ui/ask';
import type {
  InvitationAnswer,
  InvitationKind,
  InvitationPreview,
} from '@tipme/contracts';
import {
  invitationProblem,
  type InvitationOutcome,
  type InvitationProblem,
} from '@/app/dashboard/work/use-invitations';
import {
  acceptInvitation,
  declineInvitation,
  setInvitationBlock,
} from '@/lib/business/members-api';
import type { FlowPage } from '~/shell/flow';
import { useShell } from '~/shell/session';
import { Section, ValueRow } from '~/ui/list';
import { Alone, Face, Notice } from '~/ui/parts';
import { Button, buzz } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { useBigWords } from '~/ui/theme';
import { PROBLEM_WORDS } from './words';

/** One invitation, and how it is answered: by the link that was opened, or as one sent to this account. */
export interface Invited {
  id: string;
  invitation: InvitationPreview;
  answer: InvitationAnswer;
  /** Set for one sent to this account: it can stop that business inviting it. */
  businessId?: string;
}

/** What each kind asks, in a list of them. */
export const INVITED_TO: Record<InvitationKind, string> = {
  staff: 'Wants you on their team',
  manager: 'Wants you to help run it',
};

/** What saying yes means. */
function askWords(invitation: InvitationPreview): {
  title: string;
  body: string;
} {
  const name = invitation.businessName;
  if (invitation.kind === 'staff')
    return {
      title: `${name} wants you on their team`,
      body: 'Tips there go to your own balance. You can leave any time.',
    };
  return {
    title:
      invitation.role === 'owner'
        ? `${name} wants you to help run it, as an owner`
        : `${name} wants you to manage a place`,
    body: 'Your own tips still go to your own balance. You can step down any time.',
  };
}

/** One invitation, with its answers at the foot. */
export function useInvitationPage(
  invited: Invited | null,
  onAnswered: (invited: Invited, outcome: InvitationOutcome) => void,
): FlowPage {
  const [doing, setDoing] = useState<InvitationOutcome | null>(null);
  const [problem, setProblem] = useState<{
    of: string;
    why: InvitationProblem;
  } | null>(null);
  const run = async (
    of: Invited,
    step: () => Promise<{ ok: true } | { ok: false; code: string }>,
    outcome: InvitationOutcome,
  ) => {
    if (doing) return;
    setDoing(outcome);
    setProblem(null);
    const result = await step();
    setDoing(null);
    if (result.ok) {
      buzz.done();
      onAnswered(of, outcome);
    } else {
      buzz.refused();
      setProblem({ of: of.id, why: invitationProblem(result.code) });
    }
  };
  return {
    key: 'invitation',
    title: 'Invitation',
    small: true,
    held: doing !== null,
    body: invited && (
      <Page
        invited={invited}
        doing={doing}
        problem={problem?.of === invited.id ? problem.why : null}
        onAccept={() =>
          void run(invited, () => acceptInvitation(invited.answer), 'accepted')
        }
        onDecline={() =>
          void run(invited, () => declineInvitation(invited.answer), 'declined')
        }
        onStop={(businessId) =>
          Ask.alert(
            'Stop their invitations?',
            `${invited.invitation.businessName} won’t be able to invite you again.`,
            [
              { text: 'Cancel', style: 'cancel' },
              {
                text: 'Stop',
                style: 'destructive',
                onPress: () =>
                  void run(
                    invited,
                    () => setInvitationBlock(businessId, true),
                    'stopped',
                  ),
              },
            ],
          )
        }
      />
    ),
  };
}

function Page({
  invited: { invitation, businessId },
  doing,
  problem,
  onAccept,
  onDecline,
  onStop,
}: {
  invited: Invited;
  doing: InvitationOutcome | null;
  problem: InvitationProblem | null;
  onAccept: () => void;
  onDecline: () => void;
  onStop: (businessId: string) => void;
}) {
  const { profile } = useShell();
  const { title, body } = askWords(invitation);
  const other = (outcome: InvitationOutcome) =>
    doing !== null && doing !== outcome;
  return (
    <Screen
      testID="work-invitation"
      foot={
        <>
          <Button
            full
            kind="purple"
            label="Accept"
            busy={doing === 'accepted'}
            disabled={other('accepted')}
            onPress={onAccept}
          />
          <Beside>
            <Button
              full
              kind="quiet"
              label="Decline"
              busy={doing === 'declined'}
              disabled={other('declined')}
              onPress={onDecline}
            />
            {businessId && (
              <Button
                full
                bad
                kind="quiet"
                label="Stop invitations"
                busy={doing === 'stopped'}
                disabled={other('stopped')}
                onPress={() => onStop(businessId)}
              />
            )}
          </Beside>
        </>
      }
    >
      <Alone
        top
        art={<Face icon="shop" size={84} />}
        title={title}
        body={body}
      />
      {problem && (
        <Notice
          body={PROBLEM_WORDS[problem]}
          action={
            problem !== 'not_live'
              ? undefined
              : profile
                ? { label: 'Go to your page', href: '/dashboard/page' }
                : {
                    label: 'Turn on your own page',
                    href: '/dashboard/settings/own-page',
                  }
          }
        />
      )}
      {!invitation.verified && (
        <Notice body="TipMe hasn’t checked this business yet." />
      )}
      <Section>
        {[
          invitation.locationName && (
            <ValueRow key="place" label="Place">
              {invitation.locationName}
            </ValueRow>
          ),
          invitation.kind === 'staff' && (
            <ValueRow key="keep" label="They keep">
              Nothing
            </ValueRow>
          ),
        ]}
      </Section>
    </Screen>
  );
}

/** Two answers of the same weight, side by side; one under the other in very large words. */
export function Beside({ children }: { children: React.ReactNode }) {
  const big = useBigWords();
  return (
    <View style={[styles.beside, big ? styles.under : null]}>
      {(Array.isArray(children) ? children : [children])
        .filter(Boolean)
        .map((child, i) => (
          <View key={i} style={big ? null : styles.half}>
            {child}
          </View>
        ))}
    </View>
  );
}

const styles = StyleSheet.create({
  beside: { flexDirection: 'row', gap: 10, marginTop: 10 },
  under: { flexDirection: 'column' },
  half: { flex: 1 },
});
