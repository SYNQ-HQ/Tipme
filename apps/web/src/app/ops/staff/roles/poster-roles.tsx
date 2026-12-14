'use client';
import { useEffect, useRef, useState } from 'react';
import { OPS_PERMISSIONS, type OpsRole } from '@tipme/contracts';
import { PosterSheet } from '@/app/dashboard/poster-more';
import { Banner } from '@/components/dashboard-poster';
import { LoadFailed } from '@/components/dashboard/load-failed';
import {
  ActionOutcome,
  type ActionOutcomeState,
} from '@/components/ops/action-outcome';
import {
  GiantCount,
  HoldPill,
  OpsCard,
  PosterHead,
  useSlam,
} from '@/components/ops/ops-poster-parts';
import { ReasonAction } from '@/components/ops/reason-action';
import { WaitingRequests } from '@/components/ops/waiting-requests';
import {
  listCount,
  matrixTicked,
  roleAskStale,
  rolesMatrix,
} from '@/lib/ops-poster';
import { NewRole, Role, useRoles } from './roles-parts';

// The admin Roles in the poster style (plan 2026-12-14-ops-poster-staff; reference/admin.html
// SCREENS.roles). Presentation only: the read, New role, a role's edit (tick, Review who is
// affected, Why, Save) and Delete are today's (roles-parts.tsx), with their fresh code, second
// person and refusals; the server still refuses giving what you don't hold. A tick in the matrix
// opens that role's editor with the tick made: nothing is sent until today's Save role.

const HI = 'Roles:';

const stampOf = (outcome: ActionOutcomeState, done: string) =>
  outcome.kind === 'waiting' ? 'SENT FOR APPROVAL' : done;

type Opened = { id: string; startTicked?: string[]; n: number };

export function PosterRoles() {
  const root = useRef<HTMLDivElement>(null);
  const { fire, stamp } = useSlam(root);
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
  const [creating, setCreating] = useState(false);
  const [opened, setOpened] = useState<Opened | null>(null);
  const [asking, setAsking] = useState<{
    held: OpsRole;
    send: (reason: string) => Promise<string | null>;
  } | null>(null);
  const [sending, setSending] = useState(false);
  const openedRole = roles?.find((role) => role.id === opened?.id) ?? null;
  // A read that changed the held role (or failed) closes the "Are you sure?" rather than delete a
  // stale one.
  if (asking && !sending && roleAskStale(asking.held, problem !== '', roles))
    setAsking(null);

  const confirmBox = useRef<HTMLDivElement>(null);
  // The confirm shows after this renders: put the cursor in the Why box once it is shown.
  useEffect(() => {
    if (asking) confirmBox.current?.querySelector('textarea')?.focus();
  }, [asking]);

  // After an outcome with every sheet closed, focus lands on the page: the outcome, or (after a
  // delete, which today's page says nothing about) the matrix. A sheet's own effect has closed its
  // dialog before this runs.
  const saidAt = useRef<HTMLDivElement>(null);
  const matrixAt = useRef<HTMLDivElement>(null);
  const focusNext = useRef<'said' | 'matrix' | null>(null);
  const roleOpen = openedRole !== null && asking === null;
  useEffect(() => {
    if (asking !== null || creating || roleOpen || !focusNext.current) return;
    const at = focusNext.current === 'said' ? saidAt : matrixAt;
    focusNext.current = null;
    (
      at.current?.querySelector<HTMLElement>(
        '[data-testid="action-outcome"]',
      ) ?? at.current
    )?.focus();
  });

  const open = (role: OpsRole, startTicked?: string[]) =>
    setOpened((was) => ({ id: role.id, startTicked, n: (was?.n ?? 0) + 1 }));

  if (!allowed)
    return (
      <div className="dp ops-now ops-platform-poster ops-staff-poster">
        <PosterHead
          title="Roles"
          chip="Roles"
          hi={HI}
          big={<GiantCount value="—" label={HI} />}
          say={null}
          sticker={{ kind: 'bell', tilt: 10 }}
        />
        <div className="ops-banners">
          <Banner icon="lock" title="Not part of your role">
            Managing roles needs the “staff.manage” permission.
          </Banner>
        </div>
      </div>
    );

  const matrix = roles ? rolesMatrix(roles, OPS_PERMISSIONS) : null;

  return (
    <div ref={root} className="dp ops-now ops-platform-poster ops-staff-poster">
      <PosterHead
        title="Roles"
        chip="Roles"
        hi={HI}
        big={
          <GiantCount
            value={listCount(problem ? null : (roles?.length ?? null))}
            label={HI}
          />
        }
        say={{
          text: 'A new role starts with nothing ticked. A role can’t be deleted while anyone has it.',
          highlight: 'nothing ticked',
        }}
        sticker={{ kind: 'bell', tilt: 10 }}
      >
        <div className="ops-lacts dp-rl">
          <button
            type="button"
            className="dp-pill dp-pill-white"
            aria-haspopup="dialog"
            onClick={() => setCreating(true)}
          >
            New role…
          </button>
        </div>
      </PosterHead>
      {stamp}
      {/* Hidden while it holds nothing: no outcome yet, and nothing waiting (which says nothing). */}
      <div className="ops-dps-page ops-today ops-staff-extras">
        {/* While a sheet is open the outcome is said, and focused, inside it instead. */}
        <div ref={saidAt}>{outcome && <ActionOutcome outcome={outcome} />}</div>
        <WaitingRequests
          title="Role changes waiting"
          permission="staff.manage"
          refresh={refresh}
        />
      </div>
      {/* A failed read shows only today's words, never roles read before it. */}
      {problem && (
        <div className="ops-dps-page ops-today">
          <LoadFailed dense title="Couldn’t load the roles" onRetry={load}>
            {problem}
          </LoadFailed>
        </div>
      )}
      {!roles && !problem && (
        <p className="ops-mute" role="status">
          Loading the roles
        </p>
      )}
      {matrix && !problem && (
        <div ref={matrixAt} tabIndex={-1} className="ops-focus-quiet">
          <OpsCard title="Who can do what">
            <div className="ops-ot">
              <table aria-label="Who can do what">
                <thead>
                  <tr>
                    <th scope="col">Permission</th>
                    {roles!.map((role) => (
                      <th key={role.id} scope="col">
                        <button
                          type="button"
                          className="ops-rowbtn ops-colbtn"
                          aria-haspopup="dialog"
                          aria-label={`Open the role ${role.name}`}
                          onClick={() => open(role)}
                        >
                          {role.name}
                        </button>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {matrix.rows.map((row) => (
                    <tr key={row.permission}>
                      <th scope="row">
                        <code>{row.permission}</code>
                      </th>
                      {roles!.map((role, j) => {
                        const on = row.held[j]!;
                        // Today's picker: a built-in role can't be edited, and nobody gives
                        // what they don't hold (taking one off is always allowed).
                        const locked =
                          !matrix.roles[j]!.editable ||
                          (!on && !access.permissions.includes(row.permission));
                        return (
                          <td key={role.id}>
                            <label className="ops-tick">
                              <input
                                type="checkbox"
                                checked={on}
                                disabled={locked}
                                aria-label={`${role.name} can ${row.permission}`}
                                onChange={() =>
                                  open(
                                    role,
                                    matrixTicked(role, row.permission, !on),
                                  )
                                }
                              />
                            </label>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </OpsCard>
        </div>
      )}
      <PosterSheet
        open={creating}
        onClose={() => setCreating(false)}
        title="New role"
        testId="role-new-sheet"
      >
        {creating && (
          <div className="ops-dps-page">
            <NewRole
              held={access.permissions}
              startOpen
              onCancel={() => setCreating(false)}
              onDone={(next) => {
                fire(stampOf(next, 'CREATED'));
                setOutcome(next);
                // Close the sheet first, then focus the outcome on the page.
                focusNext.current = 'said';
                setCreating(false);
                void load();
              }}
            />
          </div>
        )}
      </PosterSheet>
      {/* The role's sheet steps aside (its dialog closes, it stays rendered) while its "Are you
          sure?" shows, and comes back after it. */}
      <PosterSheet
        open={roleOpen}
        onClose={() => {
          if (asking === null) setOpened(null);
        }}
        title={openedRole?.name ?? 'Role'}
        testId="role-sheet"
      >
        {openedRole && opened && (
          <div className="ops-dps-page">
            <Role
              key={`${openedRole.id}-${opened.n}`}
              role={openedRole}
              held={access.permissions}
              startTicked={opened.startTicked}
              onChanged={() => void load()}
              onOutcome={(next) => fire(stampOf(next, 'SAVED'))}
              remove={(send) => (
                <HoldPill
                  label="Hold to delete"
                  name={`Hold to delete the role ${openedRole.name}`}
                  onDone={() => setAsking({ held: openedRole, send })}
                />
              )}
            />
          </div>
        )}
      </PosterSheet>
      <PosterSheet
        open={asking !== null}
        onClose={() => setAsking(null)}
        title="Are you sure?"
        testId="role-confirm"
        busy={sending}
      >
        {asking && (
          <div className="ops-dps-page ops-confirm" ref={confirmBox}>
            <p>Delete the role “{asking.held.name}”.</p>
            <ReasonAction
              startOpen
              open="Delete…"
              field="Why delete this role?"
              submit="Delete role"
              onCancel={() => setAsking(null)}
              onSubmit={async (reason) => {
                setSending(true);
                const problem = await asking
                  .send(reason)
                  .finally(() => setSending(false));
                if (!problem) {
                  fire('DELETED');
                  focusNext.current = 'matrix';
                  setOpened(null);
                  setAsking(null);
                }
                return problem;
              }}
            />
          </div>
        )}
      </PosterSheet>
    </div>
  );
}
