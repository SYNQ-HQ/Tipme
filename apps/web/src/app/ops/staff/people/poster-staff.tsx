'use client';
import { useEffect, useRef, useState } from 'react';
import type { OpsStaffPerson } from '@tipme/contracts';
import { Slip } from '@tipme/ui';
import { PosterSheet } from '@/components/dashboard-poster/poster-sheet';
import { Banner, Tape } from '@/components/dashboard-poster';
import {
  ActionOutcome,
  type ActionOutcomeState,
} from '@/components/ops/action-outcome';
import {
  GiantCount,
  HoldPill,
  OpsCard,
  OpsTable,
  PosterHead,
  useSlam,
} from '@/components/ops/ops-poster-parts';
import { ReadFailureNotice } from '@/components/ops/read-failure-notice';
import { ReasonAction } from '@/components/ops/reason-action';
import { WaitingRequests } from '@/components/ops/waiting-requests';
import {
  listCount,
  staffAskStale,
  staffRow,
  staffTape,
} from '@/lib/ops-poster';
import {
  AddPerson,
  Person,
  useStaffPeople,
  type PersonOutcomeKind,
} from './staff-parts';

// The admin Staff members in the poster style (plan 2026-12-14-ops-poster-staff; reference/
// admin.html OT.staff). Presentation only: the reads, Add a person, Change role, Adjust access,
// Resend invitation, Reset authenticator and Remove are today's (staff-parts.tsx), with their
// Why, fresh code, second person and refusals; the server still refuses giving what you don't
// hold, changing your own access and removing the last owner. The reference's Last seen is not
// read anywhere: today's "On staff since" stands in its column.

const HI = 'Staff:';

type Ask = {
  action: 'remove' | 'reset';
  held: OpsStaffPerson;
  send: (reason: string) => Promise<string | null>;
};

/** The slammed word for what a person's change came to. */
const STAMPS: Record<PersonOutcomeKind, string> = {
  role: 'CHANGED',
  access: 'CHANGED',
  reset: 'RESET',
  resend: 'SENT',
};
const stampOf = (outcome: ActionOutcomeState, done: string) =>
  outcome.kind === 'waiting' ? 'SENT FOR APPROVAL' : done;

export function PosterStaff() {
  const root = useRef<HTMLDivElement>(null);
  const { fire, stamp } = useSlam(root);
  const {
    access,
    allowed,
    people,
    roles,
    problem,
    outcome,
    setOutcome,
    refresh,
    load,
  } = useStaffPeople();
  const [adding, setAdding] = useState(false);
  const [openedId, setOpenedId] = useState<string | null>(null);
  const [asking, setAsking] = useState<Ask | null>(null);
  const [sending, setSending] = useState(false);
  // A person stays open across re-reads (their sheet shows the latest), and closes once gone.
  const opened = people?.find((person) => person.userId === openedId) ?? null;
  // What the open confirm's last request was refused with, shown under its Why as today's form does.
  const [refused, setRefused] = useState<string | null>(null);
  // Said where the person is (their sheet, or the page once they are gone) when a re-read closes a
  // confirm whose request was refused: they never just vanish with no word.
  const [staleNote, setStaleNote] = useState<string | null>(null);
  // A read that changed the held person (or failed) closes the "Are you sure?" rather than act on
  // a stale one.
  if (
    asking &&
    !sending &&
    staffAskStale(asking.held, problem !== null, people)
  ) {
    setAsking(null);
    if (refused !== null) {
      setStaleNote(staleWords(refused));
      setRefused(null);
    }
  }
  const ask = (next: Ask) => {
    setStaleNote(null);
    setRefused(null);
    setAsking(next);
  };
  // The confirm's request: its refusal is kept before the confirm can be closed by a re-read.
  const sendAsk = async (held: Ask, reason: string) => {
    setSending(true);
    let problem: string | null = null;
    try {
      problem = await held.send(reason);
    } finally {
      setRefused(problem);
      setSending(false);
    }
    return problem;
  };
  const closeAsk = () => {
    setRefused(null);
    setAsking(null);
  };

  const confirmBox = useRef<HTMLDivElement>(null);
  // The confirm shows after this renders: put the cursor in the Why box once it is shown.
  useEffect(() => {
    if (asking) confirmBox.current?.querySelector('textarea')?.focus();
  }, [asking]);

  // After an outcome, focus lands on it where it is shown: in the person's sheet while that is
  // open, on the page once every sheet has closed. A sheet's own effect has opened or closed its
  // dialog before this runs (a child's effects run first).
  const sheetBox = useRef<HTMLDivElement>(null);
  const saidAt = useRef<HTMLDivElement>(null);
  const focusNext = useRef<'sheet' | 'page' | null>(null);
  const personOpen = opened !== null && asking === null;
  // A note from a confirm a re-read closed takes focus where it is shown.
  useEffect(() => {
    if (!staleNote) return;
    (personOpen ? sheetBox : saidAt).current
      ?.querySelector<HTMLElement>('[data-testid="staff-stale"]')
      ?.focus();
  }, [staleNote, personOpen]);
  useEffect(() => {
    if (asking !== null || adding) return;
    if (focusNext.current === 'sheet' && personOpen) {
      focusNext.current = null;
      sheetBox.current
        ?.querySelector<HTMLElement>('[data-testid="action-outcome"]')
        ?.focus();
    }
    if (focusNext.current === 'page' && !personOpen) {
      focusNext.current = null;
      saidAt.current
        ?.querySelector<HTMLElement>('[data-testid="action-outcome"]')
        ?.focus();
    }
  });

  if (!allowed)
    return (
      <div className="dp ops-now ops-platform-poster ops-staff-poster">
        <PosterHead
          title="Staff members"
          chip="Staff members"
          hi={HI}
          big={<GiantCount value="—" label={HI} />}
          say={null}
          sticker={{ kind: 'heart', tilt: 12 }}
        />
        <div className="ops-banners">
          <Banner icon="lock" title="Not part of your role">
            Managing people needs the “staff.manage” permission.
          </Banner>
        </div>
      </div>
    );

  return (
    <div ref={root} className="dp ops-now ops-platform-poster ops-staff-poster">
      <PosterHead
        title="Staff members"
        chip="Staff members"
        hi={HI}
        big={
          <GiantCount
            value={listCount(problem ? null : (people?.length ?? null))}
            label={HI}
          />
        }
        say={{
          text: 'Effective access is the role’s permissions, plus additions, minus removals.',
          highlight: 'plus additions, minus removals',
        }}
        sticker={{ kind: 'heart', tilt: 12 }}
      />
      {stamp}
      {!problem && (
        <Tape
          items={staffTape(people ?? []).map((item) => ({
            id: item.id,
            content: (
              <>
                <b>{item.count}</b> {item.role}
              </>
            ),
          }))}
          tone="black"
          angle={-2.2}
        />
      )}
      <div className="ops-dps-page ops-today">
        <p>You can’t give what you don’t hold, or change your own access.</p>
        {/* While a sheet is open the outcome is said, and focused, inside it instead. */}
        <div ref={saidAt}>
          {outcome && <ActionOutcome outcome={outcome} />}
          {staleNote && !opened && <StaleNote text={staleNote} />}
        </div>
        <WaitingRequests
          title="Staff changes waiting"
          permission="staff.manage"
          refresh={refresh}
        />
      </div>
      {roles && !problem && (
        <div className="ops-fil dp-rv">
          <button
            type="button"
            className="dp-pill ops-pill-chip ops-pill-sm"
            aria-haspopup="dialog"
            onClick={() => setAdding(true)}
          >
            Add…<span className="dp-sr"> a person to staff</span>
          </button>
        </div>
      )}
      {/* A failed read shows only today's notice, never people read before it. */}
      {problem && (
        <div className="ops-dps-page ops-today">
          <ReadFailureNotice
            failure={problem}
            title="Couldn’t load the people"
            onRetry={() => void load()}
          />
        </div>
      )}
      {!people && !problem && (
        <p className="ops-mute" role="status">
          Loading the people
        </p>
      )}
      {people && !problem && (
        <OpsCard title="Everyone on staff">
          <OpsTable
            label="Staff members"
            head={['Name', 'Role', 'Additions', 'Removals', 'On staff since']}
            rows={people.map((person) => {
              const cells = staffRow(person);
              return {
                key: person.userId,
                cells: [
                  <span key="n" className="ops-wrap">
                    {cells.name}
                    <small className="ops-subline">
                      <span
                        className={`ops-tag ops-${cells.tone}`}
                        data-testid="staff-state"
                      >
                        {cells.state}
                      </span>
                    </small>
                  </span>,
                  cells.role,
                  <Codes key="a" list={cells.additions} />,
                  <Codes key="r" list={cells.removals} />,
                  cells.since,
                ],
                onOpen: () => setOpenedId(person.userId),
                openLabel: `Open ${cells.name}`,
              };
            })}
          />
        </OpsCard>
      )}
      <PosterSheet
        open={adding}
        onClose={() => setAdding(false)}
        title="Add a person"
        testId="staff-add-sheet"
      >
        {adding && roles && (
          <div className="ops-dps-page">
            <AddPerson
              roles={roles}
              startOpen
              onCancel={() => setAdding(false)}
              onOutcome={(next) => {
                fire(stampOf(next, 'ADDED'));
                setOutcome(next);
                // Close the sheet first, then focus the outcome on the page (above).
                focusNext.current = 'page';
                setAdding(false);
                void load();
              }}
            />
          </div>
        )}
      </PosterSheet>
      {/* The person's sheet steps aside (its dialog closes, it stays rendered) while their
          "Are you sure?" shows, and comes back after it. */}
      <PosterSheet
        open={personOpen}
        onClose={() => {
          if (asking === null) setOpenedId(null);
        }}
        title={opened ? staffRow(opened).name : 'Staff member'}
        testId="staff-sheet"
      >
        {opened && (
          <div className="ops-dps-page" ref={sheetBox}>
            {staleNote && <StaleNote text={staleNote} />}
            <Person
              key={opened.userId}
              person={opened}
              roles={roles}
              held={access.permissions}
              mayReset={access.role === 'owner'}
              onChanged={() => void load()}
              onOutcome={(next, kind) => fire(stampOf(next, STAMPS[kind]))}
              onRemoved={(text) => {
                fire('REMOVED');
                setOutcome({ kind: 'done', actedAlone: false, text });
                focusNext.current = 'page';
                setOpenedId(null);
                void load();
              }}
              reset={(send) => (
                <HoldPill
                  tone="bad"
                  label="Hold to reset authenticator"
                  name={`Hold to reset the authenticator of ${staffRow(opened).name}`}
                  onDone={() => ask({ action: 'reset', held: opened, send })}
                />
              )}
              remove={(send) => (
                <HoldPill
                  tone="bad"
                  label="Hold to remove from staff"
                  name={`Hold to remove ${staffRow(opened).name} from staff`}
                  onDone={() => ask({ action: 'remove', held: opened, send })}
                />
              )}
            />
          </div>
        )}
      </PosterSheet>
      <PosterSheet
        open={asking !== null}
        onClose={closeAsk}
        title="Are you sure?"
        testId="staff-confirm"
        busy={sending}
      >
        {asking && (
          <div className="ops-dps-page ops-confirm" ref={confirmBox}>
            <p>
              {asking.action === 'remove'
                ? `Remove ${staffRow(asking.held).name} from staff.`
                : `Reset the authenticator of ${staffRow(asking.held).name}.`}
            </p>
            {asking.action === 'remove' ? (
              <ReasonAction
                startOpen
                open="Remove…"
                field="Why remove them?"
                hint="Takes effect at once and ends their admin sessions. The audit trail stays."
                submit="Remove from staff"
                onCancel={closeAsk}
                onSubmit={async (reason) => {
                  const problem = await sendAsk(asking, reason);
                  if (!problem) setAsking(null);
                  return problem;
                }}
              />
            ) : (
              <ReasonAction
                startOpen
                open="Reset authenticator…"
                field="Why reset their authenticator?"
                hint="For a lost phone. They get a new link by email. Recorded in the audit log."
                submit="Reset authenticator"
                onCancel={closeAsk}
                onSubmit={async (reason) => {
                  // Back to the person's sheet, and its outcome, however the confirm closes (a
                  // reset re-reads the person, and that alone can close it).
                  focusNext.current = 'sheet';
                  const problem = await sendAsk(asking, reason);
                  if (problem) focusNext.current = null;
                  else setAsking(null);
                  return problem;
                }}
              />
            )}
          </div>
        )}
      </PosterSheet>
    </div>
  );
}

/** Today's refusal words, and that nothing more was sent once the person changed. */
function staleWords(refused: string): string {
  return `${refused} They changed meanwhile; nothing more was sent.`;
}

function StaleNote({ text }: { text: string }) {
  return (
    <div tabIndex={-1} data-testid="staff-stale">
      <Slip dense tone="error" title="Not done">
        {text}
      </Slip>
    </div>
  );
}

/** Permission names as the reference's codes, or its dash for none. */
function Codes({ list }: { list: string[] }) {
  if (list.length === 0) return <>—</>;
  return (
    <span className="ops-codes">
      {list.map((permission) => (
        <code key={permission}>{permission}</code>
      ))}
    </span>
  );
}
