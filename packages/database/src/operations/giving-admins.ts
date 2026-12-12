import { createHash, randomBytes } from 'node:crypto';
import type {
  GivingAdminRow,
  GivingInvitationAccepted,
  GivingInvitationCreated,
  GivingInvitationRequest,
  GivingInvitationRow,
  GivingInvitationState,
} from '@tipme/contracts';
import {
  branchesInForce,
  GIVING_FREE_ADMIN_LIMIT,
  GIVING_PRO_ADMIN_LIMIT,
  GIVING_PRO_ROLES,
  INVITATION_DAYS,
  type GivingRole,
} from '@tipme/domain';
import { GIVING_ROLE_WORDS } from '@tipme/mail';
import { sql } from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import { givingAdminOf, givingSeatOf } from './giving-access.js';
import { recordGivingAudit } from './giving-audit.js';
import { guarded, OperationError } from './errors.js';
import { newId } from './ids.js';
import { enqueueMail, type MailSealing } from './mail-queue.js';

// TipMe Giving, Task 4 (spec §3, §7): an organisation's admins join by invitation, by email or by a
// one-time link, as Business's invitations do (business-invitations.ts). Only a code's sha256 is
// kept; every bad answer (unknown, used, expired, revoked, declined, or addressed to someone else)
// is INVITATION_INVALID. Only roles that manage branches and admins (owner, HQ admin) invite, list
// and remove; anyone else gets NOT_A_GIVING_ADMIN, which reads as an unknown organisation.
//
// Locks are always taken organisation first, then the invitation or admin row, so two writers on
// one organisation never deadlock, and the seat is re-checked under the organisation's lock (a seat
// removed while the write waited can't still act).

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const DAY_MS = 86_400_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CODE = /^[A-Z2-7]{16}$/;
const sha256 = (value: string) =>
  createHash('sha256').update(value).digest('hex');
/** 16 characters of base32: 80 random bits (256 is a multiple of 32, so each is uniform). */
const newCode = () =>
  Array.from(randomBytes(16), (byte) => BASE32[byte & 31]).join('');
/** Where the code is used: only ever in the fragment, which no server or log sees. */
export const givingJoinLink = (code: string) =>
  `/dashboard/giving#join=${code}`;

type Plan = 'free' | 'pro';
type LockedOrganisation = {
  name: string;
  plan: Plan;
  branchesOn: boolean;
  suspended: boolean;
};

async function lockOrganisation(
  tx: Tx,
  organisationId: string,
): Promise<LockedOrganisation> {
  const result = await tx.execute<{
    name: string;
    plan: string;
    branches_on: boolean;
    status: string;
  }>(sql`
    SELECT name, plan, branches_on, status FROM giving_organisations
     WHERE id = ${organisationId} FOR UPDATE`);
  const row = result.rows[0];
  if (!row) throw new OperationError('NOT_A_GIVING_ADMIN');
  return {
    name: row.name,
    plan: row.plan as Plan,
    branchesOn: row.branches_on,
    suspended: row.status === 'suspended',
  };
}

/** The seat may manage admins, checked once to answer early and again under the lock. */
async function lockAsManager(
  tx: Tx,
  userId: string,
  organisationId: string,
): Promise<LockedOrganisation> {
  await givingAdminOf(tx, userId, organisationId, {
    action: 'manage_branches_admins',
  });
  const organisation = await lockOrganisation(tx, organisationId);
  await givingAdminOf(tx, userId, organisationId, {
    action: 'manage_branches_admins',
  });
  return organisation;
}

/**
 * Whether one more seat of `role` fits the plan (spec §7): Free is the owner and one HQ admin, with
 * no Finance, Viewer or branch admins (GIVING_PRO_REQUIRED); Pro is 25 non-owner admins (ruling
 * G-R3, provisional). Only open seats not suspended by a Pro lapse count (G-R12). An invitation
 * holds a seat until it is answered or expires, so inviting passes `countInvitationsAt`; accepting
 * re-checks seats only (as Business's ruling R4). Call it under the organisation's row lock.
 */
export async function assertCanAddGivingAdmin(
  tx: Tx,
  organisationId: string,
  role: GivingRole,
  plan: Plan,
  opts: { countInvitationsAt?: Date } = {},
): Promise<void> {
  if (role === 'owner') throw new OperationError('INVALID_INPUT');
  if (plan === 'free' && GIVING_PRO_ROLES.includes(role))
    throw new OperationError('GIVING_PRO_REQUIRED');
  const limit =
    plan === 'pro' ? GIVING_PRO_ADMIN_LIMIT : GIVING_FREE_ADMIN_LIMIT;
  const at = opts.countInvitationsAt;
  const result = await tx.execute<{ seats: number }>(sql`
    SELECT (SELECT count(*) FROM giving_admins
             WHERE organisation_id = ${organisationId} AND role <> 'owner'
               AND removed_at IS NULL AND lapse_suspended_at IS NULL)::int
         + ${
           at
             ? sql`(SELECT count(*) FROM giving_invitations
                     WHERE organisation_id = ${organisationId}
                       AND accepted_at IS NULL AND declined_at IS NULL AND revoked_at IS NULL
                       AND expires_at > ${at})::int`
             : sql`0`
         } AS seats`);
  if ((result.rows[0]?.seats ?? 0) >= limit)
    throw new OperationError('GIVING_ADMIN_LIMIT');
}

/**
 * A branch admin's branch: it must be this organisation's (else NOT_A_GIVING_ADMIN, as another
 * organisation's id reads), open, and branches must be in force (Pro with branches on).
 */
async function assertBranchOpen(
  tx: Tx,
  organisationId: string,
  organisation: LockedOrganisation,
  branchId: string,
): Promise<void> {
  if (!UUID.test(branchId)) throw new OperationError('NOT_A_GIVING_ADMIN');
  const result = await tx.execute<{ closed: boolean }>(sql`
    SELECT closed_at IS NOT NULL AS closed FROM giving_branches
     WHERE id = ${branchId} AND organisation_id = ${organisationId}`);
  const branch = result.rows[0];
  if (!branch) throw new OperationError('NOT_A_GIVING_ADMIN');
  if (branch.closed || !branchesInForce(organisation))
    throw new OperationError('GIVING_BRANCH_UNAVAILABLE');
}

/**
 * The owner or an HQ admin invites someone. By email, the code goes only to that address (and the
 * account with that proven address, if any, is the mail's user); by link, the link is in this
 * answer only. The same open email invitation again (same address, role and branch) is not sent
 * twice. Each new invitation writes `admin.invite`.
 */
export function inviteGivingAdmin(
  db: Database,
  sealing: MailSealing,
  userId: string,
  organisationId: string,
  input: GivingInvitationRequest,
  now: Date = new Date(),
): Promise<GivingInvitationCreated> {
  return guarded(() =>
    db.transaction(async (tx) => {
      const organisation = await lockAsManager(tx, userId, organisationId);
      // An organisation TipMe paused invites nobody until it is restored (as Business does).
      if (organisation.suspended)
        throw new OperationError('GIVING_ORGANISATION_SUSPENDED');
      const role = input.role as GivingRole;
      // The contract checks this too; the database's check would answer a 500.
      if ((role === 'branch_admin') !== (input.branchId !== undefined))
        throw new OperationError('INVALID_INPUT');
      if (organisation.plan === 'free' && GIVING_PRO_ROLES.includes(role))
        throw new OperationError('GIVING_PRO_REQUIRED');
      if (input.branchId !== undefined)
        await assertBranchOpen(
          tx,
          organisationId,
          organisation,
          input.branchId,
        );

      const target = input.target;
      const emailLower =
        target.kind === 'email' ? target.email.trim().toLowerCase() : null;
      if (emailLower) {
        const open = await tx.execute<{ id: string }>(sql`
          SELECT id FROM giving_invitations
           WHERE organisation_id = ${organisationId} AND role = ${role}
             AND branch_id IS NOT DISTINCT FROM ${input.branchId ?? null}::uuid
             AND target = 'email' AND email_lower = ${emailLower}
             AND accepted_at IS NULL AND declined_at IS NULL AND revoked_at IS NULL
             AND expires_at > ${now}
           LIMIT 1`);
        if (open.rows[0]) return { invitationId: open.rows[0].id, link: null };
      }

      await assertCanAddGivingAdmin(
        tx,
        organisationId,
        role,
        organisation.plan,
        {
          countInvitationsAt: now,
        },
      );

      const id = newId();
      const code = newCode();
      const expiresAt = new Date(now.getTime() + INVITATION_DAYS * DAY_MS);
      await tx.execute(sql`
        INSERT INTO giving_invitations
          (id, organisation_id, role, branch_id, target, email_lower, code_sha256, invited_by,
           created_at, expires_at)
        VALUES (${id}, ${organisationId}, ${role}, ${input.branchId ?? null}::uuid, ${target.kind},
                ${emailLower}, ${sha256(code)}, ${userId}, ${now}, ${expiresAt})`);
      await recordGivingAudit(tx, {
        organisationId,
        actorUserId: userId,
        action: 'admin.invite',
        subjectId: id,
        now,
      });
      if (emailLower) {
        const account = await tx.execute<{ id: string }>(sql`
          SELECT id FROM users
           WHERE lower(email) = ${emailLower} AND email_verified_at IS NOT NULL
             AND deleted_at IS NULL
           LIMIT 1`);
        await enqueueMail(tx, sealing, {
          type: 'giving_admin_invitation',
          to: emailLower,
          userId: account.rows[0]?.id ?? null,
          data: {
            organisationName: organisation.name,
            roleWords:
              GIVING_ROLE_WORDS[role as keyof typeof GIVING_ROLE_WORDS],
            link: givingJoinLink(code),
            validDays: INVITATION_DAYS,
          },
          dedupeKey: `giving_admin_invitation.${id}`,
          expiresAt,
          now,
        });
        // The code reaches only the person invited.
        return { invitationId: id, link: null };
      }
      return { invitationId: id, link: givingJoinLink(code) };
    }),
  );
}

type Answerable = {
  id: string;
  organisation_id: string;
  role: string;
  branch_id: string | null;
  invited_by: string;
  accepted_by: string | null;
  open: boolean;
  addressed: boolean;
};

/**
 * The invitation a code names, locked after its organisation. `open` is unanswered and unexpired;
 * `addressed` is whether this person may answer it (anyone signed in for a link; the proven
 * matching address for an email).
 */
async function lockByCode(
  tx: Tx,
  userId: string,
  code: string,
  now: Date,
): Promise<{ row: Answerable; organisation: LockedOrganisation }> {
  if (!CODE.test(code)) throw new OperationError('INVITATION_INVALID');
  const hash = sha256(code);
  const found = await tx.execute<{ organisation_id: string }>(sql`
    SELECT organisation_id FROM giving_invitations WHERE code_sha256 = ${hash}`);
  const organisationId = found.rows[0]?.organisation_id;
  if (!organisationId) throw new OperationError('INVITATION_INVALID');
  const organisation = await lockOrganisation(tx, organisationId);
  const result = await tx.execute<Answerable>(sql`
    SELECT i.id, i.organisation_id, i.role, i.branch_id, i.invited_by, i.accepted_by,
           (i.accepted_at IS NULL AND i.declined_at IS NULL AND i.revoked_at IS NULL
            AND i.expires_at > ${now}) AS open,
           (i.target = 'link'
            OR (i.target = 'email' AND u.email_verified_at IS NOT NULL
                AND i.email_lower = lower(u.email))) AS addressed
      FROM giving_invitations i
      JOIN users u ON u.id = ${userId} AND u.deleted_at IS NULL
     WHERE i.code_sha256 = ${hash}
       FOR UPDATE OF i`);
  const row = result.rows[0];
  if (!row) throw new OperationError('INVITATION_INVALID');
  return { row, organisation };
}

/**
 * The person joins with their own account. Accepting re-checks the plan and the seats (not other
 * open invitations); refused, the invitation stays open. Whoever already holds a seat, including
 * someone who just accepted this same code, gets ALREADY_A_MEMBER. Writes `admin.join`.
 */
export function acceptGivingInvitation(
  db: Database,
  userId: string,
  code: string,
  now: Date = new Date(),
): Promise<GivingInvitationAccepted> {
  return guarded(() =>
    db.transaction(async (tx) => {
      const { row, organisation } = await lockByCode(tx, userId, code, now);
      // A paused organisation's invitations can't be answered until it is restored.
      if (organisation.suspended)
        throw new OperationError('INVITATION_INVALID');
      // A seat a Giving Pro lapse paused isn't "seated" (Task 14 fix 1): it has no access, so the
      // person may take this invitation, and the paused seat closes when they do.
      const open = (
        await tx.execute<{ id: string; paused: boolean }>(sql`
          SELECT id, lapse_suspended_at IS NOT NULL AS paused FROM giving_admins
           WHERE organisation_id = ${row.organisation_id} AND user_id = ${userId}
             AND removed_at IS NULL
           FOR UPDATE`)
      ).rows[0];
      const seated = open !== undefined && !open.paused;
      if (!row.open || !row.addressed) {
        // Only the person who used this code, still seated (a second tap, a parallel accept), is
        // told they're in; a removed admin reopening it gets the one answer for a used code.
        if (row.accepted_by === userId && seated)
          throw new OperationError('ALREADY_A_MEMBER');
        throw new OperationError('INVITATION_INVALID');
      }
      const role = row.role as GivingRole;
      if (seated) throw new OperationError('ALREADY_A_MEMBER');
      await assertCanAddGivingAdmin(
        tx,
        row.organisation_id,
        role,
        organisation.plan,
      );
      if (row.branch_id)
        await assertBranchOpen(
          tx,
          row.organisation_id,
          organisation,
          row.branch_id,
        ).catch((error: unknown) => {
          // A branch closed (or branches turned off) since: the invitation can't be used now.
          if (error instanceof OperationError)
            throw new OperationError('INVITATION_INVALID');
          throw error;
        });
      if (open?.paused) {
        await tx.execute(sql`
          UPDATE giving_admins SET removed_at = ${now}, may_withdraw = false
           WHERE id = ${open.id}`);
        await recordGivingAudit(tx, {
          organisationId: row.organisation_id,
          actorUserId: userId,
          action: 'admin.remove',
          subjectId: open.id,
          now,
        });
      }
      const adminId = newId();
      await tx.execute(sql`
        INSERT INTO giving_admins (id, organisation_id, user_id, role, branch_id, added_by, created_at)
        VALUES (${adminId}, ${row.organisation_id}, ${userId}, ${role}, ${row.branch_id}::uuid,
                ${row.invited_by}, ${now})`);
      await tx.execute(sql`
        UPDATE giving_invitations SET accepted_at = ${now}, accepted_by = ${userId}
         WHERE id = ${row.id}`);
      await recordGivingAudit(tx, {
        organisationId: row.organisation_id,
        actorUserId: userId,
        action: 'admin.join',
        subjectId: adminId,
        now,
      });
      return { organisationId: row.organisation_id, role };
    }),
  );
}

/** The person says no. The organisation sees "declined", and the seat is free again. */
export function declineGivingInvitation(
  db: Database,
  userId: string,
  code: string,
  now: Date = new Date(),
): Promise<void> {
  return guarded(() =>
    db.transaction(async (tx) => {
      const { row, organisation } = await lockByCode(tx, userId, code, now);
      if (organisation.suspended || !row.open || !row.addressed)
        throw new OperationError('INVITATION_INVALID');
      await tx.execute(sql`
        UPDATE giving_invitations SET declined_at = ${now} WHERE id = ${row.id}`);
    }),
  );
}

/** The owner or an HQ admin withdraws an open invitation, which frees its seat. */
export function revokeGivingInvitation(
  db: Database,
  userId: string,
  organisationId: string,
  invitationId: string,
  now: Date = new Date(),
): Promise<void> {
  return guarded(() =>
    db.transaction(async (tx) => {
      await lockAsManager(tx, userId, organisationId);
      if (!UUID.test(invitationId))
        throw new OperationError('INVITATION_INVALID');
      const result = await tx.execute<{ open: boolean }>(sql`
        SELECT (accepted_at IS NULL AND declined_at IS NULL AND revoked_at IS NULL
                AND expires_at > ${now}) AS open
          FROM giving_invitations
         WHERE id = ${invitationId} AND organisation_id = ${organisationId}
           FOR UPDATE`);
      if (!result.rows[0]?.open) throw new OperationError('INVITATION_INVALID');
      await tx.execute(sql`
        UPDATE giving_invitations SET revoked_at = ${now} WHERE id = ${invitationId}`);
    }),
  );
}

/**
 * The organisation's open seats, owner first, for the owner and HQ admins. A seat a Giving Pro
 * lapse suspended is listed `paused` (Task 14 fix 1): it has no access and holds no Free seat
 * (G-R12), but the owner can see it and remove it to bring someone else in. Never a phone or an
 * email: the name the person's own page shows, else plain words.
 */
export function listGivingAdmins(
  db: Database,
  userId: string,
  organisationId: string,
): Promise<GivingAdminRow[]> {
  return guarded(async () => {
    await givingAdminOf(db, userId, organisationId, {
      action: 'manage_branches_admins',
    });
    const result = await db.execute<{
      id: string;
      role: string;
      branch_id: string | null;
      user_id: string;
      display_name: string | null;
      created_at: Date | string;
      paused: boolean;
      may_withdraw: boolean;
    }>(sql`
      SELECT a.id, a.role, a.branch_id, a.user_id, p.display_name, a.created_at,
             a.lapse_suspended_at IS NOT NULL AS paused, a.may_withdraw
        FROM giving_admins a
        LEFT JOIN profiles p ON p.user_id = a.user_id AND p.page_state <> 'deleted'
       WHERE a.organisation_id = ${organisationId} AND a.removed_at IS NULL
       ORDER BY a.role <> 'owner', a.lapse_suspended_at IS NOT NULL, a.created_at, a.id`);
    return result.rows.map((row) => ({
      adminId: row.id,
      role: row.role as GivingRole,
      ...(row.branch_id ? { branchId: row.branch_id } : {}),
      name: row.display_name || 'A TipMe user',
      you: row.user_id === userId,
      joinedAt: new Date(row.created_at).toISOString(),
      mayWithdraw: row.may_withdraw,
      ...(row.paused ? { paused: true as const } : {}),
    }));
  });
}

/**
 * Giving slice 3b (spec §8): the owner, and only the owner, allows a named HQ admin to withdraw
 * (or stops them). Only an open HQ admin can be allowed (a branch admin, Finance or Viewer is
 * INVALID_INPUT); allowing is also refused for a seat a Pro lapse paused. Stopping works for any
 * open seat. A seat's removal clears it too (`removeGivingAdmin`), and the table's check keeps it
 * to HQ admins. Writes `giving.may_withdraw_changed` only when the answer changes.
 */
export function setMayWithdraw(
  db: Database,
  input: {
    organisationId: string;
    ownerUserId: string;
    adminId: string;
    mayWithdraw: boolean;
    now?: Date;
  },
): Promise<void> {
  const now = input.now ?? new Date();
  return guarded(() =>
    db.transaction(async (tx) => {
      await givingAdminOf(tx, input.ownerUserId, input.organisationId, {
        action: 'manage_branches_admins',
      });
      await lockOrganisation(tx, input.organisationId);
      const seat = await givingSeatOf(
        tx,
        input.ownerUserId,
        input.organisationId,
      );
      if (seat.role !== 'owner')
        throw new OperationError('GIVING_OWNER_REQUIRED');
      if (!UUID.test(input.adminId))
        throw new OperationError('NOT_A_GIVING_ADMIN');
      const result = await tx.execute<{
        role: string;
        may_withdraw: boolean;
        paused: boolean;
      }>(sql`
        SELECT role, may_withdraw, lapse_suspended_at IS NOT NULL AS paused
          FROM giving_admins
         WHERE id = ${input.adminId} AND organisation_id = ${input.organisationId}
           AND removed_at IS NULL
           FOR UPDATE`);
      const row = result.rows[0];
      if (!row) throw new OperationError('NOT_A_GIVING_ADMIN');
      if (input.mayWithdraw && (row.role !== 'hq_admin' || row.paused))
        throw new OperationError('INVALID_INPUT');
      if (row.may_withdraw === input.mayWithdraw) return;
      await tx.execute(sql`
        UPDATE giving_admins SET may_withdraw = ${input.mayWithdraw}
         WHERE id = ${input.adminId}`);
      await recordGivingAudit(tx, {
        organisationId: input.organisationId,
        actorUserId: input.ownerUserId,
        action: 'giving.may_withdraw_changed',
        subjectId: input.adminId,
        now,
      });
    }),
  );
}

function stateOf(
  row: {
    accepted_at: unknown;
    declined_at: unknown;
    revoked_at: unknown;
    expires_at: Date | string;
  },
  now: Date,
): GivingInvitationState {
  if (row.accepted_at) return 'accepted';
  if (row.declined_at) return 'declined';
  if (row.revoked_at) return 'revoked';
  return new Date(row.expires_at).getTime() <= now.getTime()
    ? 'expired'
    : 'open';
}

/**
 * The owner's and HQ admins' list: open invitations and those of the last 30 days. The address
 * shown is the one the organisation typed itself.
 */
export function listGivingInvitations(
  db: Database,
  userId: string,
  organisationId: string,
  now: Date = new Date(),
): Promise<GivingInvitationRow[]> {
  return guarded(async () => {
    await givingAdminOf(db, userId, organisationId, {
      action: 'manage_branches_admins',
    });
    const result = await db.execute<{
      id: string;
      role: string;
      branch_id: string | null;
      target: string;
      email_lower: string | null;
      accepted_at: unknown;
      declined_at: unknown;
      revoked_at: unknown;
      expires_at: Date | string;
    }>(sql`
      SELECT id, role, branch_id, target, email_lower, accepted_at, declined_at, revoked_at,
             expires_at
        FROM giving_invitations
       WHERE organisation_id = ${organisationId}
         AND (created_at > ${new Date(now.getTime() - 30 * DAY_MS)}
              OR (accepted_at IS NULL AND declined_at IS NULL AND revoked_at IS NULL
                  AND expires_at > ${now}))
       ORDER BY created_at DESC, id
       LIMIT 100`);
    return result.rows.map((row) => ({
      id: row.id,
      role: row.role as GivingInvitationRow['role'],
      ...(row.branch_id ? { branchId: row.branch_id } : {}),
      target: row.target as 'email' | 'link',
      ...(row.email_lower ? { email: row.email_lower } : {}),
      state: stateOf(row, now),
      expiresAt: new Date(row.expires_at).toISOString(),
    }));
  });
}

/**
 * The owner or an HQ admin ends someone's seat. The owner's seat never ends this way
 * (GIVING_OWNER_REQUIRED). The row is kept with `removed_at`, and `admin.remove` is written. The
 * open invitations the person sent are withdrawn with it: someone who lost access shouldn't still
 * be bringing people in, and each would keep holding a seat.
 */
export function removeGivingAdmin(
  db: Database,
  userId: string,
  organisationId: string,
  adminId: string,
  now: Date = new Date(),
): Promise<void> {
  return guarded(() =>
    db.transaction(async (tx) => {
      await lockAsManager(tx, userId, organisationId);
      if (!UUID.test(adminId)) throw new OperationError('NOT_A_GIVING_ADMIN');
      const result = await tx.execute<{ role: string; user_id: string }>(sql`
        SELECT role, user_id FROM giving_admins
         WHERE id = ${adminId} AND organisation_id = ${organisationId}
           AND removed_at IS NULL
           FOR UPDATE`);
      const row = result.rows[0];
      if (!row) throw new OperationError('NOT_A_GIVING_ADMIN');
      if (row.role === 'owner')
        throw new OperationError('GIVING_OWNER_REQUIRED');
      await tx.execute(sql`
        UPDATE giving_admins SET removed_at = ${now}, may_withdraw = false
         WHERE id = ${adminId}`);
      await tx.execute(sql`
        UPDATE giving_invitations SET revoked_at = ${now}
         WHERE organisation_id = ${organisationId} AND invited_by = ${row.user_id}
           AND accepted_at IS NULL AND declined_at IS NULL AND revoked_at IS NULL
           AND expires_at > ${now}`);
      await recordGivingAudit(tx, {
        organisationId,
        actorUserId: userId,
        action: 'admin.remove',
        subjectId: adminId,
        now,
      });
    }),
  );
}
