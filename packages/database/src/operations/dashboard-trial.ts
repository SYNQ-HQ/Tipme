import type {
  DashboardTrialGroup,
  OpsDashboardTrialPerson,
} from '@tipme/contracts';
import { and, desc, eq, isNotNull, isNull, sql } from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import { dashboardTrialPeople, profiles, users } from '../schema.js';
import { recordAudit } from './audit.js';
import { maskEmail, normaliseEmail } from './email-address.js';
import { guarded, sqlStateOf } from './errors.js';
import { newId } from './ids.js';
import { checkedReason, withAuditChange } from './staff.js';

/*
 * The side-by-side trial of the redesigned dashboard (25 Dec 2026). Staff holding `switches.manage`
 * put a person's email in the `new` or the `old` group, move them, and take them out, each with a
 * reason, audited by the entry's id and never the address. As with the poster's preview emails
 * (dashboard-preview.ts), a person matches only by their verified sign-in email. Not money.
 */

const PERMISSION = 'switches.manage';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Everyone in the trial, newest first, masked as Ops shows every contact. */
export async function listDashboardTrial(
  db: Database,
): Promise<OpsDashboardTrialPerson[]> {
  const rows = await db
    .select({
      id: dashboardTrialPeople.id,
      email: dashboardTrialPeople.email,
      groupName: dashboardTrialPeople.groupName,
      useNew: dashboardTrialPeople.useNew,
      addedBy: dashboardTrialPeople.addedBy,
      addedAt: dashboardTrialPeople.addedAt,
      reason: dashboardTrialPeople.reason,
      accountId: users.id,
      handle: profiles.handle,
    })
    .from(dashboardTrialPeople)
    // By the address as it is now, as dashboardTrialFor matches: what decides what they see.
    .leftJoin(
      users,
      and(
        eq(sql`lower(${users.email})`, dashboardTrialPeople.email),
        isNotNull(users.emailVerifiedAt),
      ),
    )
    .leftJoin(profiles, eq(profiles.userId, users.id))
    .where(isNull(dashboardTrialPeople.removedAt))
    .orderBy(desc(dashboardTrialPeople.addedAt));
  return rows.map((row) => ({
    id: row.id,
    email: maskEmail(row.email),
    account: row.accountId !== null,
    handle: row.handle,
    group: row.groupName,
    useNew: row.groupName === 'new' && row.accountId ? row.useNew : null,
    addedBy: row.addedBy,
    addedAt: row.addedAt.toISOString(),
    reason: row.reason,
  }));
}

/** One live entry, and its audit row: joining (`from` null) or moving between the groups. */
async function writeEntry(
  tx: Tx,
  input: {
    email: string;
    from: DashboardTrialGroup | null;
    to: DashboardTrialGroup;
    staffId: string;
    reason: string;
    now: Date;
  },
): Promise<string> {
  const id = newId();
  const [account] = await tx
    .select({ id: users.id })
    .from(users)
    .where(
      and(
        eq(sql`lower(${users.email})`, input.email),
        isNotNull(users.emailVerifiedAt),
      ),
    );
  await tx.insert(dashboardTrialPeople).values({
    id,
    email: input.email,
    userId: account?.id ?? null,
    groupName: input.to,
    reason: input.reason,
    addedBy: input.staffId,
    addedAt: input.now,
  });
  await recordAudit(tx, {
    staffUserId: input.staffId,
    action: input.from ? 'dashboard_trial.moved' : 'dashboard_trial.added',
    permission: PERMISSION,
    subjectType: 'dashboard_trial_person',
    subjectId: id,
    reason: withAuditChange(input.reason, { from: input.from, to: input.to }),
    now: input.now,
  });
  return id;
}

/** Closes a live entry; undefined when it is not there (or another change took it first). */
async function closeEntry(
  tx: Tx,
  input: { id: string; staffId: string; reason: string; now: Date },
) {
  const [closed] = await tx
    .update(dashboardTrialPeople)
    .set({
      removedAt: input.now,
      removedBy: input.staffId,
      removeReason: input.reason,
    })
    .where(
      and(
        eq(dashboardTrialPeople.id, input.id),
        isNull(dashboardTrialPeople.removedAt),
      ),
    )
    .returning();
  return closed;
}

export type AddDashboardTrialResult =
  | { ok: true; id: string }
  | { ok: false; reason: 'invalid_email' | 'already_listed' };

/** Puts an email in a group (stored in lower case). A malformed reason throws INVALID_INPUT. */
export function addDashboardTrialPerson(
  db: Database,
  input: {
    staffId: string;
    email: string;
    group: DashboardTrialGroup;
    reason: string;
    now?: Date;
  },
): Promise<AddDashboardTrialResult> {
  const now = input.now ?? new Date();
  return guarded(async () => {
    const reason = checkedReason(input.reason);
    const email = normaliseEmail(input.email);
    if (!email) return { ok: false, reason: 'invalid_email' };
    try {
      const id = await db.transaction((tx) =>
        writeEntry(tx, {
          email,
          from: null,
          to: input.group,
          staffId: input.staffId,
          reason,
          now,
        }),
      );
      return { ok: true, id };
    } catch (error) {
      // The partial unique index: the address is in a group already.
      if (sqlStateOf(error) === '23505')
        return { ok: false, reason: 'already_listed' };
      throw error;
    }
  });
}

export type MoveDashboardTrialResult =
  { ok: true; id: string } | { ok: false; reason: 'not_found' | 'same_group' };

/**
 * Moves someone to the group named: their entry closes and a new one opens, so tickets issued for the
 * old entry stop working and a choice made there is not carried over. Effective on their next load.
 */
export function moveDashboardTrialPerson(
  db: Database,
  input: {
    staffId: string;
    id: string;
    group: DashboardTrialGroup;
    reason: string;
    now?: Date;
  },
): Promise<MoveDashboardTrialResult> {
  const now = input.now ?? new Date();
  return guarded(async () => {
    const reason = checkedReason(input.reason);
    if (!UUID.test(input.id)) return { ok: false, reason: 'not_found' };
    return db.transaction(async (tx): Promise<MoveDashboardTrialResult> => {
      const [row] = await tx
        .select({ group: dashboardTrialPeople.groupName })
        .from(dashboardTrialPeople)
        .where(
          and(
            eq(dashboardTrialPeople.id, input.id),
            isNull(dashboardTrialPeople.removedAt),
          ),
        )
        .for('update');
      if (!row) return { ok: false, reason: 'not_found' };
      if (row.group === input.group) return { ok: false, reason: 'same_group' };
      const closed = await closeEntry(tx, { ...input, reason, now });
      if (!closed) return { ok: false, reason: 'not_found' };
      const id = await writeEntry(tx, {
        email: closed.email,
        from: closed.groupName,
        to: input.group,
        staffId: input.staffId,
        reason,
        now,
      });
      return { ok: true, id };
    });
  });
}

/**
 * Takes someone out of the trial; their row stays as history. Effective on their next page load.
 * False when there is no such live entry.
 */
export function removeDashboardTrialPerson(
  db: Database,
  input: { staffId: string; id: string; reason: string; now?: Date },
): Promise<boolean> {
  const now = input.now ?? new Date();
  return guarded(async () => {
    const reason = checkedReason(input.reason);
    if (!UUID.test(input.id)) return false;
    return db.transaction(async (tx) => {
      const removed = await closeEntry(tx, { ...input, reason, now });
      if (!removed) return false;
      await recordAudit(tx, {
        staffUserId: input.staffId,
        action: 'dashboard_trial.removed',
        permission: PERMISSION,
        subjectType: 'dashboard_trial_person',
        subjectId: removed.id,
        reason: withAuditChange(reason, { from: removed.groupName, to: null }),
        now,
      });
      return true;
    });
  });
}

/**
 * The group this person's verified sign-in email is in, the live entry's id (a ticket is bound to it,
 * so a move or a removal ends older ones), and whether they use the redesigned dashboard: only the
 * `new` group, unless they went back to the old one.
 */
export async function dashboardTrialFor(
  db: Pick<Database, 'select'>,
  userId: string,
): Promise<{
  group: DashboardTrialGroup | null;
  useNew: boolean;
  entryId: string | null;
}> {
  const [row] = await db
    .select({
      id: dashboardTrialPeople.id,
      group: dashboardTrialPeople.groupName,
      useNew: dashboardTrialPeople.useNew,
    })
    .from(users)
    .innerJoin(
      dashboardTrialPeople,
      and(
        eq(dashboardTrialPeople.email, sql`lower(${users.email})`),
        isNull(dashboardTrialPeople.removedAt),
      ),
    )
    .where(and(eq(users.id, userId), isNotNull(users.emailVerifiedAt)));
  if (!row) return { group: null, useNew: false, entryId: null };
  return {
    group: row.group,
    useNew: row.group === 'new' && row.useNew,
    entryId: row.id,
  };
}

/** The choice of someone in the `new` group. False (and nothing stored) for anyone else. */
export async function setDashboardTrialChoice(
  db: Database,
  input: { userId: string; useNew: boolean; now?: Date },
): Promise<boolean> {
  const mine = await dashboardTrialFor(db, input.userId);
  if (mine.group !== 'new' || !mine.entryId) return false;
  const [saved] = await db
    .update(dashboardTrialPeople)
    .set({ useNew: input.useNew, choiceAt: input.now ?? new Date() })
    // Still live: a move or a removal at the same moment wins.
    .where(
      and(
        eq(dashboardTrialPeople.id, mine.entryId),
        isNull(dashboardTrialPeople.removedAt),
      ),
    )
    .returning({ id: dashboardTrialPeople.id });
  return saved !== undefined;
}
