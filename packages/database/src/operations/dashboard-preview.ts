import type { OpsDashboardPreviewEmail } from '@tipme/contracts';
import { and, desc, eq, isNotNull, isNull, sql } from 'drizzle-orm';
import type { Database } from '../client.js';
import {
  dashboardPreviewChoices,
  dashboardPreviewEmails,
  users,
} from '../schema.js';
import { recordAudit } from './audit.js';
import { maskEmail, normaliseEmail } from './email-address.js';
import { guarded, sqlStateOf } from './errors.js';
import { newId } from './ids.js';
import { checkedReason } from './staff.js';

/*
 * Preview emails for the new dashboard (owner, 13 Dec 2026): "a couple of emails that will have
 * access to the new UI while it's being built". Staff holding `switches.manage` (the permission
 * that sets the dashboard_poster switch) add and remove them, with a reason, audited. Not money.
 * The audit keeps the entry's id, never the address. A person matches only by their verified
 * sign-in email, so nobody can claim a listed address without proving it.
 */

const PERMISSION = 'switches.manage';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The listed emails, newest first, masked as Ops shows every contact. */
export async function listDashboardPreviewEmails(
  db: Database,
): Promise<OpsDashboardPreviewEmail[]> {
  const rows = await db
    .select()
    .from(dashboardPreviewEmails)
    .where(isNull(dashboardPreviewEmails.removedAt))
    .orderBy(desc(dashboardPreviewEmails.addedAt));
  return rows.map((row) => ({
    id: row.id,
    email: maskEmail(row.email),
    addedBy: row.addedBy,
    addedAt: row.addedAt.toISOString(),
    reason: row.reason,
  }));
}

export type AddDashboardPreviewResult =
  | { ok: true; id: string }
  | { ok: false; reason: 'invalid_email' | 'already_listed' };

/** Lists an email (stored in lower case). A malformed reason throws INVALID_INPUT. */
export function addDashboardPreviewEmail(
  db: Database,
  input: { staffId: string; email: string; reason: string; now?: Date },
): Promise<AddDashboardPreviewResult> {
  const now = input.now ?? new Date();
  return guarded(async () => {
    const reason = checkedReason(input.reason);
    const email = normaliseEmail(input.email);
    if (!email) return { ok: false, reason: 'invalid_email' };
    const id = newId();
    try {
      await db.transaction(async (tx) => {
        await tx.insert(dashboardPreviewEmails).values({
          id,
          email,
          reason,
          addedBy: input.staffId,
          addedAt: now,
        });
        await recordAudit(tx, {
          staffUserId: input.staffId,
          action: 'dashboard_preview.email_added',
          permission: PERMISSION,
          subjectType: 'dashboard_preview_email',
          subjectId: id,
          reason,
          now,
        });
      });
    } catch (error) {
      // The partial unique index: the address is listed already.
      if (sqlStateOf(error) === '23505')
        return { ok: false, reason: 'already_listed' };
      throw error;
    }
    return { ok: true, id };
  });
}

/**
 * Takes an email off the list; its row stays as history. Effective on the person's next page load
 * (every read below goes to the database). False when there is no such listed email.
 */
export function removeDashboardPreviewEmail(
  db: Database,
  input: { staffId: string; id: string; reason: string; now?: Date },
): Promise<boolean> {
  const now = input.now ?? new Date();
  return guarded(async () => {
    const reason = checkedReason(input.reason);
    if (!UUID.test(input.id)) return false;
    return db.transaction(async (tx) => {
      const [removed] = await tx
        .update(dashboardPreviewEmails)
        .set({ removedAt: now, removedBy: input.staffId, removeReason: reason })
        .where(
          and(
            eq(dashboardPreviewEmails.id, input.id),
            isNull(dashboardPreviewEmails.removedAt),
          ),
        )
        .returning({ id: dashboardPreviewEmails.id });
      if (!removed) return false;
      await recordAudit(tx, {
        staffUserId: input.staffId,
        action: 'dashboard_preview.email_removed',
        permission: PERMISSION,
        subjectType: 'dashboard_preview_email',
        subjectId: removed.id,
        reason,
        now,
      });
      return true;
    });
  });
}

/**
 * Whether this person's verified sign-in email is listed (and the live entry's id, which a preview
 * ticket is bound to: removing and re-adding the email ends older tickets), and their choice (the new dashboard unless
 * they turned it off). Not listed: `useNew` is false, whatever they chose before.
 */
export async function dashboardPreviewFor(
  db: Pick<Database, 'select'>,
  userId: string,
): Promise<{ listed: boolean; useNew: boolean; entryId: string | null }> {
  const [row] = await db
    .select({
      listed: dashboardPreviewEmails.id,
      useNew: dashboardPreviewChoices.useNew,
    })
    .from(users)
    .leftJoin(
      dashboardPreviewEmails,
      and(
        eq(dashboardPreviewEmails.email, sql`lower(${users.email})`),
        isNull(dashboardPreviewEmails.removedAt),
      ),
    )
    .leftJoin(
      dashboardPreviewChoices,
      eq(dashboardPreviewChoices.userId, users.id),
    )
    .where(and(eq(users.id, userId), isNotNull(users.emailVerifiedAt)));
  const entryId = row?.listed ?? null;
  const listed = entryId !== null;
  return { listed, useNew: listed && (row?.useNew ?? true), entryId };
}

/** A listed person's choice. False (and nothing stored) when they are not listed. */
export async function setDashboardPreviewChoice(
  db: Database,
  input: { userId: string; useNew: boolean; now?: Date },
): Promise<boolean> {
  const now = input.now ?? new Date();
  if (!(await dashboardPreviewFor(db, input.userId)).listed) return false;
  await db
    .insert(dashboardPreviewChoices)
    .values({ userId: input.userId, useNew: input.useNew, changedAt: now })
    .onConflictDoUpdate({
      target: dashboardPreviewChoices.userId,
      set: { useNew: input.useNew, changedAt: now },
    });
  return true;
}
