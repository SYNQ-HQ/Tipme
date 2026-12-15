'use client';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { PosterSheet } from '@/components/dashboard-poster/poster-sheet';
import { ActionOutcome } from '@/components/ops/action-outcome';
import { GivingAskMore } from '@/components/ops/giving-ask-more';
import {
  HoldPill,
  PosterHead,
  useSlam,
} from '@/components/ops/ops-poster-parts';
import { ReasonAction } from '@/components/ops/reason-action';
import { useWebOrigin } from '@/lib/business/codes-api';
import { can, useOpsAccess } from '@/lib/ops-client';
import { givingStatusWord, orgAskStale } from '@/lib/ops-poster';
import { GivingPills } from '../../giving-poster-parts';
import { OrgMoneyPanel } from './org-money-panel';
import { OrgSections, useGivingOrganisation } from './org-parts';

// One Giving organisation in the poster style (plan 2026-12-14-ops-poster-giving). Not drawn in
// the reference: built as Businesses' sheet (obiz) is, as a page. The giant answer is its status in
// the list's own words; Verify is held (0.9 s, or Enter) before today's Why; Pause, Restore and Ask
// for more open today's forms in a sheet. Everything else is today's sections, on the calm card:
// Details, Gift route, Contact with Reveal details and the documents, Verification, Branches,
// Admins and Money (org-parts.tsx, org-route-panel.tsx, org-money-panel.tsx).

type Action = 'verify' | 'suspend' | 'restore';
type Ask = { action: Action; status: string; state: string };

const STAMPS: Record<Action, string> = {
  verify: 'VERIFIED',
  suspend: 'PAUSED',
  restore: 'RESTORED',
};

export function PosterOrganisation() {
  const { organisationId } = useParams<{ organisationId: string }>();
  // This copy of TipMe's host (staging staff see staging's), never production's written in.
  const webHost = useWebOrigin().replace(/^https?:\/\//, '');
  const root = useRef<HTMLDivElement>(null);
  const { fire, stamp } = useSlam(root);
  const access = useOpsAccess();
  const view = useGivingOrganisation(organisationId);
  const { org, missing, outcome, change, setOrg, setOutcome } = view;
  const [asking, setAsking] = useState<Ask | null>(null);
  const [askingMore, setAskingMore] = useState(false);
  const [sending, setSending] = useState(false);
  // Ask for more in flight (GivingAskMore's own send): its sheet stays until the answer is back.
  const [askMoreBusy, setAskMoreBusy] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const [staleNote, setStaleNote] = useState<string | null>(null);
  // A re-read that changed the organisation (or failed) closes the Are you sure? rather than act
  // on what it was; a refusal it had is said on the page, never lost.
  if (asking && !sending && orgAskStale(asking, missing !== null, org)) {
    setAsking(null);
    if (refused !== null) {
      setStaleNote(refused);
      setRefused(null);
    }
  }

  // Once a sheet has closed on an outcome, focus lands on it on the page (the sheet's own effect has
  // given focus back to its opener before this runs).
  const saidAt = useRef<HTMLDivElement>(null);
  const focusNext = useRef(false);
  useEffect(() => {
    if (asking !== null || askingMore || !focusNext.current) return;
    focusNext.current = false;
    saidAt.current
      ?.querySelector<HTMLElement>(
        '[data-testid="action-outcome"], [data-testid="giving-stale"]',
      )
      ?.focus();
  });

  const ask = (action: Action) => {
    // Nothing new while a request is in flight: its answer is said first.
    if (!org || sending || askMoreBusy) return;
    setStaleNote(null);
    setRefused(null);
    setAsking({
      action,
      status: org.status,
      state: org.verification?.state ?? 'not_started',
    });
  };
  const close = () => {
    setAsking(null);
    setRefused(null);
  };
  const send = async (
    action: Action,
    reason: string,
    done: string,
    verb: string,
  ) => {
    setSending(true);
    focusNext.current = true;
    let problem: string | null = null;
    try {
      problem = await change(action, reason, done, verb, (next) =>
        fire(next.kind === 'waiting' ? 'SENT FOR APPROVAL' : STAMPS[action]),
      );
    } finally {
      setRefused(problem);
      setSending(false);
    }
    if (problem) return problem;
    setAsking(null);
    return null;
  };

  const staleWords = staleNote && (
    <p
      role="alert"
      tabIndex={-1}
      className="ops-error ops-dps-page"
      data-testid="giving-stale"
    >
      <strong>Not done.</strong> {staleNote} This organisation was read again,
      so check it before you try again.
    </p>
  );
  const shell = (children: React.ReactNode) => (
    <div ref={root} className="dp ops-now ops-giving-poster">
      {children}
    </div>
  );
  const back = (
    <p className="ops-fil dp-rv">
      <Link className="dp-pill ops-pill-chip ops-pill-sm" href="/ops/giving">
        ← All organisations
      </Link>
    </p>
  );

  // A failed read, even after a good one, shows only the error, as today's page does.
  if (missing !== null)
    return shell(
      <>
        <PosterHead
          title="Organisation"
          chip="Organisation"
          hi="Organisation"
          big={<div className="ops-big dp-rl">—</div>}
          say={null}
          sticker={{ kind: 'heart', tilt: 12 }}
        />
        <GivingPills />
        {back}
        <div ref={saidAt}>{staleWords}</div>
        <div className="ops-dps-page ops-today" role="alert">
          {missing === 'not_found' ? (
            <p>
              <strong>No such organisation.</strong> It may have been typed
              wrong. Find it from the list.
            </p>
          ) : (
            <p>
              <strong>Couldn’t load this organisation.</strong> Check your
              connection and reload the page.
            </p>
          )}
        </div>
      </>,
    );
  if (!org)
    return shell(
      <p className="ops-mute" role="status">
        Loading the organisation
      </p>,
    );

  const manage = can(access, 'giving.manage');
  const state = org.verification?.state;
  const sent = state === 'submitted';

  return shell(
    <>
      <PosterHead
        title={org.name}
        chip="Organisation"
        hi={org.name}
        big={
          <div className="ops-big dp-rl" data-testid="giving-organisation-word">
            {givingStatusWord(org.status)}
          </div>
        }
        say={null}
        sticker={{ kind: 'heart', tilt: 12 }}
      >
        <p className="ops-since dp-rl">
          {webHost}/give/{org.slug}
        </p>
        {manage && org.status === 'pending' && !sent && (
          <p className="ops-since dp-rl">
            {state === 'more_needed'
              ? 'Waiting on the organisation: it was asked for more information and hasn’t sent its details again yet.'
              : 'Nothing to verify yet: its details haven’t been sent.'}
          </p>
        )}
        {manage && (
          <div className="ops-lacts dp-rl">
            {org.status === 'pending' && sent && (
              <>
                <HoldPill
                  label="Hold to verify"
                  name={`Hold to verify ${org.name}`}
                  onDone={() => ask('verify')}
                />
                <button
                  type="button"
                  className="dp-pill ops-pill-chip"
                  aria-haspopup="dialog"
                  onClick={() => {
                    if (sending || askMoreBusy) return;
                    setStaleNote(null);
                    setAskingMore(true);
                  }}
                >
                  Ask for more…
                </button>
              </>
            )}
            {org.status === 'verified' && (
              // Destructive: the red hold (reference .pill.bad); today's Why follows in the sheet.
              <HoldPill
                tone="bad"
                label="Hold to pause"
                name={`Hold to pause ${org.name}`}
                onDone={() => ask('suspend')}
              />
            )}
            {org.status === 'suspended' && (
              <button
                type="button"
                className="dp-pill ops-pill-chip"
                aria-haspopup="dialog"
                onClick={() => ask('restore')}
              >
                Restore this organisation…
              </button>
            )}
          </div>
        )}
      </PosterHead>
      {stamp}
      <GivingPills />
      {back}
      <div ref={saidAt}>
        {outcome && (
          <div className="ops-dps-page ops-outcome">
            <ActionOutcome outcome={outcome} />
          </div>
        )}
        {staleWords}
      </div>
      <div className="ops-dps-page ops-today">
        <OrgSections organisationId={organisationId} view={{ ...view, org }} />
        <OrgMoneyPanel organisationId={organisationId} />
      </div>
      <PosterSheet
        open={asking !== null}
        onClose={close}
        title="Are you sure?"
        testId="giving-organisation-confirm"
        busy={sending}
      >
        {asking?.action === 'verify' && (
          <div className="ops-dps-page ops-confirm">
            <p>
              Check its registered name and number and a contact first. Once
              verified, its giving page takes gifts and shows “Verified”. Its
              web address can’t change after that, because printed codes are
              never reprinted.
            </p>
            <ReasonAction
              startOpen
              holdMidSend
              open="Verify…"
              field="What did you check?"
              submit="Verify this organisation"
              variant="primary"
              onCancel={close}
              onSubmit={(reason) =>
                send(
                  'verify',
                  reason,
                  `${org.name} is verified. Its owner was emailed.`,
                  'verify it',
                )
              }
            />
          </div>
        )}
        {asking?.action === 'suspend' && (
          <div className="ops-dps-page ops-confirm">
            <p>
              Pausing stops its giving page taking gifts at once. Its admins and
              categories can’t change while it is paused.
            </p>
            <ReasonAction
              startOpen
              holdMidSend
              open="Pause this organisation…"
              field="Why pause it?"
              submit="Pause this organisation"
              onCancel={close}
              onSubmit={(reason) =>
                send('suspend', reason, `${org.name} is paused.`, 'pause it')
              }
            />
          </div>
        )}
        {asking?.action === 'restore' && (
          <div className="ops-dps-page ops-confirm">
            <p>Restoring lets its giving page take gifts again.</p>
            <ReasonAction
              startOpen
              holdMidSend
              open="Restore this organisation…"
              field="Why restore it?"
              submit="Restore this organisation"
              onCancel={close}
              onSubmit={(reason) =>
                send('restore', reason, `${org.name} is back.`, 'restore it')
              }
            />
          </div>
        )}
      </PosterSheet>
      <PosterSheet
        open={askingMore}
        onClose={() => setAskingMore(false)}
        title="Ask for more"
        testId="giving-ask-more"
        busy={askMoreBusy}
      >
        {askingMore && (
          <div className="ops-dps-page ops-confirm">
            <p>
              If something is missing or doesn’t match, ask the organisation for
              more information instead. It can change its details and send them
              again.
            </p>
            <GivingAskMore
              organisationId={org.id}
              startOpen
              onCancel={() => setAskingMore(false)}
              onBusy={setAskMoreBusy}
              onDone={(detail) => {
                focusNext.current = true;
                setOrg(detail);
                setOutcome({
                  kind: 'done',
                  actedAlone: false,
                  text: `${org.name} was asked for more information. Its owner was emailed your note.`,
                });
                setAskingMore(false);
              }}
            />
          </div>
        )}
      </PosterSheet>
    </>,
  );
}
