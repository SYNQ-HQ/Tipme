'use client';
import Link from 'next/link';
import { useState } from 'react';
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
import { Main, Quiet, SetSheet } from './settings-parts';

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
  say,
}: {
  from: ReturnType<typeof useInvitations>;
  say: (words: string) => void;
}) {
  const { linked, invitations } = from;
  return (
    <>
      {from.linkInvalid && (
        <section className="dr-card" role="alert">
          <p className="dr-lead">That invitation isn’t valid any more</p>
          <p className="dr-quiet">
            It may have been used, or sent to another account. Ask the business
            for a new one.
          </p>
        </section>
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
        <section className="dr-panel" aria-labelledby="dr-stopped">
          <h2 id="dr-stopped">Invitations you stopped</h2>
          <ul className="dr-setlinks">
            {from.blocked.map((entry) => (
              <li key={entry.businessId}>
                <span>
                  <b>{entry.name}</b>
                </span>
                <button
                  type="button"
                  className="dr-btn dr-btn--quiet dr-btn--small"
                  onClick={() =>
                    void from.allow(entry).then((ok) => {
                      if (!ok) say('We couldn’t do that. Please try again.');
                    })
                  }
                >
                  Allow again
                  <span className="sr-only">: {entry.name}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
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
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<InvitationProblem | null>(null);
  const [stopping, setStopping] = useState(false);
  const words = inviteWords(invitation);
  const run = async (
    step: () => Promise<{ ok: true } | { ok: false; code: string }>,
    outcome: InvitationOutcome,
  ) => {
    if (busy) return;
    setBusy(true);
    setProblem(null);
    const result = await step();
    setBusy(false);
    setStopping(false);
    if (result.ok) onAnswered(outcome);
    else setProblem(invitationProblem(result.code));
  };
  return (
    <section className="dr-panel" aria-label={`Invitation: ${words.title}`}>
      <h2>{words.title}</h2>
      <p className="dr-soft">{words.small}</p>
      {!invitation.verified && (
        <p className="dr-slip">TipMe hasn’t checked this business yet.</p>
      )}
      <p className="dr-problem" role="alert">
        {problem && PROBLEM_WORDS[problem]}
        {problem === 'not_live' && (
          <>
            {' '}
            <Link className="dr-inlink" href="/dashboard/settings">
              Go to Settings
            </Link>
          </>
        )}
      </p>
      <div className="dr-acts">
        <button
          type="button"
          className="dr-btn dr-btn--purple"
          aria-busy={busy}
          onClick={() => void run(() => acceptInvitation(answer), 'accepted')}
        >
          Accept
        </button>
        <button
          type="button"
          className="dr-btn dr-btn--quiet"
          aria-busy={busy}
          onClick={() => void run(() => declineInvitation(answer), 'declined')}
        >
          Decline
        </button>
      </div>
      {businessId && (
        <button
          type="button"
          className="dr-textbtn"
          onClick={() => setStopping(true)}
        >
          Stop invitations from {invitation.businessName}
        </button>
      )}
      {stopping && businessId && (
        <SetSheet
          title="Stop their invitations?"
          busy={busy}
          onClose={() => setStopping(false)}
        >
          <p className="dr-soft">
            {invitation.businessName} won’t be able to invite you. You can allow
            them again on this page.
          </p>
          <Main
            type="button"
            busy={busy}
            onClick={() =>
              void run(() => setInvitationBlock(businessId, true), 'stopped')
            }
          >
            Stop invitations
          </Main>
          <Quiet disabled={busy} onClick={() => setStopping(false)}>
            Go back
          </Quiet>
        </SetSheet>
      )}
    </section>
  );
}
