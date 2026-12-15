'use client';
import { Skeleton, Slip } from '@tipme/ui';
import { ActionOutcome } from '@/components/ops/action-outcome';
import { useOpsPosterOn } from '@/components/ops/ops-poster-frame';
import { WaitingRequests } from '@/components/ops/waiting-requests';
import { LoadFailed } from '@/components/dashboard/load-failed';
import { PosterRoles } from './poster-roles';
import { NewRole, Role, useRoles } from './roles-parts';

/** Sets of permissions, by name. Editing one affects everyone holding it. */
export default function RolesPage() {
  // The dashboard_poster switch on: the poster Roles (plan 2026-12-14-ops-poster-staff), with the
  // same read, forms, impact review, requests and refusals (roles-parts.tsx).
  if (useOpsPosterOn()) return <PosterRoles />;
  return <TodaysRoles />;
}

function TodaysRoles() {
  const {
    access,
    allowed,
    roles,
    problem,
    outcome,
    setOutcome,
    refresh,
    load,
  } = useRoles();
  if (!allowed)
    return (
      <Slip dense tone="neutral" title="Not part of your role">
        Managing roles needs the “staff.manage” permission.
      </Slip>
    );
  return (
    <div className="ops-dashboard ops-page-body">
      <h1>Roles</h1>
      <p className="tm-hint">
        A new role starts with nothing ticked. A role can’t be deleted while
        anyone has it.
      </p>
      {outcome && <ActionOutcome outcome={outcome} />}
      <WaitingRequests
        title="Role changes waiting"
        permission="staff.manage"
        refresh={refresh}
      />
      <NewRole
        held={access.permissions}
        onDone={(next) => {
          setOutcome(next);
          void load();
        }}
      />
      {problem && (
        <LoadFailed dense title="Couldn’t load the roles" onRetry={load}>
          {problem}
        </LoadFailed>
      )}
      {!roles && !problem && <Skeleton label="Loading the roles" />}
      {roles && (
        <div className="ops-list">
          {roles.map((role) => (
            <Role
              key={role.id}
              role={role}
              held={access.permissions}
              onChanged={() => void load()}
            />
          ))}
        </div>
      )}
    </div>
  );
}
