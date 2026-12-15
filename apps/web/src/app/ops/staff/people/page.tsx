'use client';
import { Skeleton, Slip } from '@tipme/ui';
import { ActionOutcome } from '@/components/ops/action-outcome';
import { useOpsPosterOn } from '@/components/ops/ops-poster-frame';
import { ReadFailureNotice } from '@/components/ops/read-failure-notice';
import { WaitingRequests } from '@/components/ops/waiting-requests';
import { PosterStaff } from './poster-staff';
import { AddPerson, Person, useStaffPeople } from './staff-parts';

/** Who is on staff and what they can do. Everything here is re-checked by the server. */
export default function PeoplePage() {
  // The dashboard_poster switch on: the poster Staff members (plan 2026-12-14-ops-poster-staff),
  // with the same reads, forms, requests and refusals (staff-parts.tsx).
  if (useOpsPosterOn()) return <PosterStaff />;
  return <TodaysPeople />;
}

function TodaysPeople() {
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

  if (!allowed)
    return (
      <Slip dense tone="neutral" title="Not part of your role">
        Managing people needs the “staff.manage” permission.
      </Slip>
    );
  return (
    <div className="ops-dashboard ops-page-body">
      {/* Matches its menu link; "People" is every account, under Work (UI audit, 15 Nov 2026). */}
      <h1>Staff members</h1>
      <p className="tm-hint">
        Effective access is the role’s permissions, plus additions, minus
        removals. You can’t give what you don’t hold, or change your own access.
      </p>
      {outcome && <ActionOutcome outcome={outcome} />}
      <WaitingRequests
        title="Staff changes waiting"
        permission="staff.manage"
        refresh={refresh}
      />
      {roles && (
        <AddPerson
          roles={roles}
          onOutcome={(next) => {
            setOutcome(next);
            void load();
          }}
        />
      )}
      {problem && (
        <ReadFailureNotice
          failure={problem}
          title="Couldn’t load the people"
          onRetry={() => void load()}
        />
      )}
      {!people && !problem && <Skeleton label="Loading the people" />}
      {people && (
        <div className="ops-list">
          {people.map((person) => (
            <Person
              key={person.userId}
              person={person}
              roles={roles}
              held={access.permissions}
              mayReset={access.role === 'owner'}
              onChanged={() => void load()}
              onRemoved={(text) => {
                setOutcome({ kind: 'done', actedAlone: false, text });
                void load();
              }}
            />
          ))}
        </div>
      )}
    </div>
  );
}
