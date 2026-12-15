# Ops poster: Staff group (plan 2026-12-14)

Batch 7, the last, of the admin (`/ops`) in the approved "guards off" poster style, stacked on
`feat/ops-poster-record` (plan `2026-12-14-ops-poster-record.md`). Staff members, Roles and Your
access, from `reference/admin.html` (`ONAV` Staff group, `OT.staff`, `SCREENS.roles`,
`OT.access`, `OSC`). Presentation only: every read, permission, fresh code, required reason,
second person, request body, refusal and audit write keeps today's code path, and so do the
server's own rules (nobody gives what they don't hold or changes their own access; the last owner
stays). Same switch (`dashboard_poster`); off, each page is exactly today's.

## The reference's three pages on today's routes

| Reference (`ONAV`)    | Scene (`OSC`) | Today's route       | Why                                                                                |
| --------------------- | ------------- | ------------------- | ---------------------------------------------------------------------------------- |
| `staff` Staff members | ink           | `/ops/staff/people` | its heading is already "Staff members"; who is on staff, role, additions, removals |
| `roles` Roles         | purple        | `/ops/staff/roles`  | roles and their permissions                                                        |
| `access` Your access  | lilac         | `/ops/staff`        | its heading is already "Your access"; your role and permissions                    |

Where the reference has something today lacks, it is left out and asked about, never invented:
Staff's Last seen (no read has it: today's "On staff since" stands in its column), the generic
Search box (no server search). Where today has more than the reference, it is kept: invitation
state, Change role, Adjust access, Reset authenticator, Resend invitation, Remove, the waiting
requests, each role's description and Delete, and Your access's links for staff managers.

## Tasks

1. **Pure model** in `apps/web/src/lib/ops-poster.ts` (test: `apps/web/test/ops-poster.test.mjs`).
   - `opsPosterRedesigned` also covers `/ops/staff`, `/ops/staff/people`, `/ops/staff/roles`.
   - `staffRow(person)`: Name (email, or today's "No email on the account"), Role, Additions,
     Removals, today's state word (Set up / Invited / Invitation expired) and its otg tone, On
     staff since.
   - `staffTape(people)`: how many hold each role, never an address.
   - `rolesMatrix(roles)`: the reference's "Who can do what", every permission (alphabetical, as
     the reference) by every role; a built-in role's column can't be ticked.
   - `matrixTicked(role, permission, on)`: the role's ticks with one changed, to start today's
     edit with.
   - `accessHead(role)`: "Owner." (or today's role id) and the reference's sentence for owners.
   - `accessRows(permissions, describe)`: Permission and What it lets you do, alphabetical.
   - `staffAskStale` / `roleAskStale`: a confirm closes when a re-read changed what was held, or
     failed.
2. **Shared logic lifted out of today's pages, unchanged**:
   - People (`app/ops/staff/people/staff-parts.tsx`): `useStaffPeople` (both reads, outcome,
     refresh), `AddPerson`, `ChangeRole`, `AdjustAccess`, `Person`, `sentOutcome`. `AddPerson`
     takes `startOpen`/`onCancel` (default off: today's button); `Person` takes a `remove` slot
     (default today's Remove…) and `reset` slot.
   - Roles (`app/ops/staff/roles/roles-parts.tsx`): `useRoles`, `NewRole` (`startOpen`/`onCancel`),
     `Role` (`startTicked` to open its editor with a tick changed; a `remove` slot for Delete).
3. **Staff members** (`poster-staff.tsx`, ink): "Staff: **N**", the reference's sentence, tape,
   today's rule line and waiting requests, "Add…" (today's form in a sheet), `.ot` (Name, Role,
   Additions, Removals, On staff since); a row opens the person in a sheet with today's actions.
   "Hold to remove from staff" (0.9 s, or Enter) → Are you sure? with today's Why → today's
   request → REMOVED. "Hold to reset authenticator" (owners only, as today) → RESET or SENT FOR
   APPROVAL. Today's forms' outcomes slam: ADDED / CHANGED / SENT FOR APPROVAL.
4. **Roles** (`poster-roles.tsx`, purple): "Roles: **N**", the reference's sentence (today's
   words), "New role…" (white pill: today's form in a sheet), "Who can do what" matrix; a role's
   heading opens its sheet (today's role), a tick opens that sheet's editor with the tick made
   (today's Review who is affected → Why → Save). "Hold to delete" → Why → DELETED.
5. **Your access** (`poster-access.tsx`, lilac): "Your role: **Owner.**", tape of permissions,
   `.ot` (Permission, What it lets you do); today's links for staff managers.
6. **E2E** `tests/e2e/ops-poster-staff.spec.ts` (@alone, serial): switch off → today's three; on →
   each head, a person's sheet, held Remove (answer held: nothing removed) → REMOVED, Enter → the
   confirm closes when the person changes; a role's sheet from the matrix tick → Review → Save;
   a role without staff.manage sees no invite, remove, role-change or role-edit actions.
   `ops-poster.spec.ts`'s "page not yet drawn" with a scene moves to `/ops/providers/confirm`.
7. Screenshots (temporary `zz-` spec), reference vs ours; existing specs for these pages re-run.
