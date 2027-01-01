import {
  BUSINESS_NAME_NOTICES,
  nextNameChange,
  type BusinessNameRefusal,
  type BusinessNameState,
  type OpsBusinessNameChange,
} from '@tipme/contracts';
import { and, desc, eq, gt, isNotNull, isNull, ne, sql } from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import {
  businesses,
  businessNameChanges,
  issues,
  notifications,
  payoutDestinations,
} from '../schema.js';
import { mailOwner } from './account-mail.js';
import { recordAudit } from './audit.js';
import { managerOf } from './business-access.js';
import { businessManagerUsers } from './business-ops.js';
import { guarded, OperationError } from './errors.js';
import { registeredNameDigest } from './giving-settlement-reviews.js';
import { newId } from './ids.js';
import { markResolved, openIssue } from './issues.js';
import type { MailSealing } from './mail-queue.js';
import { refuseOwnRecord } from './own-record.js';

// A verified business's new name (board batch 49, owner 1 Jan 2027; ADR-0030). Its badge says TipMe checked
// it, so customers never see a name staff haven't: an owner asks, and a second person approves, as for
// verifying it. Three approved in any 12 months. The address stays, so printed codes keep working.

/** The serious action that gives a business its new name. */
export const BUSINESS_RENAME_ACTION = 'business.rename';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** How long the owners are told that the last one was refused. */
const REFUSED_SHOWN_MS = 30 * 86_400_000;
/** More than the longest year, so leap years are `nextNameChange`'s business alone. */
const YEAR_MS = 367 * 86_400_000;

/** The business, locked: the lock a withdrawal, a bank save and every other change to it take. */
async function locked(tx: Tx, businessId: string) {
  if (!UUID.test(businessId)) throw new OperationError('BUSINESS_NOT_FOUND');
  const [business] = await tx
    .select({
      name: businesses.name,
      slug: businesses.slug,
      status: businesses.status,
      plan: businesses.plan,
    })
    .from(businesses)
    .where(eq(businesses.id, businessId))
    .for('update');
  if (!business) throw new OperationError('BUSINESS_NOT_FOUND');
  return business;
}

const yearOf = async (db: Database | Tx, businessId: string, now: Date) => {
  const approved = await db
    .select({ at: businessNameChanges.decidedAt })
    .from(businessNameChanges)
    .where(
      and(
        eq(businessNameChanges.businessId, businessId),
        eq(businessNameChanges.status, 'approved'),
        gt(businessNameChanges.decidedAt, new Date(now.getTime() - YEAR_MS)),
      ),
    );
  return nextNameChange(
    approved.map(({ at }) => at!),
    now,
  );
};

/** The names the business's banks were checked against: none for a bank saved before the check existed. */
const checkedBanks = (db: Database | Tx, businessId: string) =>
  db
    .select({ digest: payoutDestinations.nameDigest })
    .from(payoutDestinations)
    .where(
      and(
        eq(payoutDestinations.businessId, businessId),
        isNull(payoutDestinations.replacedAt),
        ne(payoutDestinations.status, 'rejected'),
        isNotNull(payoutDestinations.nameCheck),
      ),
    );

/** Where its new name stands, for its owners. The caller checks who is asking. */
export async function businessNameState(
  db: Database | Tx,
  businessId: string,
  now: Date = new Date(),
): Promise<BusinessNameState> {
  const [last] = await db
    .select()
    .from(businessNameChanges)
    .where(eq(businessNameChanges.businessId, businessId))
    .orderBy(desc(businessNameChanges.createdAt), desc(businessNameChanges.id))
    .limit(1);
  const refused =
    last?.status === 'refused' &&
    now.getTime() - last.decidedAt!.getTime() < REFUSED_SHOWN_MS;
  return {
    ...(await yearOf(db, businessId, now)),
    waiting:
      last?.status === 'waiting' ? { id: last.id, name: last.toName } : null,
    refused: refused
      ? { name: last.toName, refusal: last.refusal as BusinessNameRefusal }
      : null,
    bankChecked: (await checkedBanks(db, businessId)).length > 0,
  };
}

/**
 * An owner asks for a new name. Nothing customers see changes. BUSINESS_NAME_WAITING while staff have
 * another, BUSINESS_NAME_LIMIT once the year's are used.
 */
export function askBusinessName(
  db: Database,
  input: { userId: string; businessId: string; name: string; now?: Date },
): Promise<BusinessNameState> {
  const { userId, businessId, name } = input;
  const now = input.now ?? new Date();
  return guarded(() =>
    db.transaction(async (tx) => {
      await managerOf(tx, userId, businessId, { owner: true });
      const business = await locked(tx, businessId);
      // Again under the lock: an owner removed meanwhile can't still ask.
      await managerOf(tx, userId, businessId, { owner: true });
      if (business.status !== 'verified')
        throw new OperationError('BUSINESS_NOT_VERIFIED');
      if (business.plan !== 'pro')
        throw new OperationError('BUSINESS_PRO_REQUIRED');
      if (business.name === name) throw new OperationError('INVALID_INPUT');
      const state = await businessNameState(tx, businessId, now);
      if (state.waiting) throw new OperationError('BUSINESS_NAME_WAITING');
      if (state.left === 0) throw new OperationError('BUSINESS_NAME_LIMIT');
      const id = newId();
      await tx.insert(businessNameChanges).values({
        id,
        businessId,
        fromName: business.name,
        toName: name,
        askedBy: userId,
        createdAt: now,
      });
      // Ids only. The owner who asked is its person, so they can't decide it when they are staff.
      await openIssue(tx, {
        dedupeKey: issueKey(id),
        kind: 'business_rename',
        subject: { businessId, userId },
        now,
      });
      await recordAudit(tx, {
        staffUserId: userId,
        action: 'business.name_asked',
        subjectType: 'business',
        subjectId: businessId,
        now,
      });
      return businessNameState(tx, businessId, now);
    }),
  );
}

const issueKey = (changeId: string) => `business_rename.${changeId}`;

/** Ends the change, waiting until now. False when it isn't: someone got there first. */
async function end(
  tx: Tx,
  input: {
    businessId: string;
    changeId: string;
    now: Date;
    /** The staff member who decided it; null when its owners took it back. */
    staffUserId: string | null;
    reason: string;
  } & (
    | { status: 'approved' | 'cancelled' }
    | { status: 'refused'; refusal: BusinessNameRefusal }
  ),
) {
  if (!UUID.test(input.changeId)) return null;
  const [change] = await tx
    .update(businessNameChanges)
    .set({
      status: input.status,
      decidedAt: input.now,
      ...(input.status === 'refused' && { refusal: input.refusal }),
    })
    .where(
      and(
        eq(businessNameChanges.id, input.changeId),
        eq(businessNameChanges.businessId, input.businessId),
        eq(businessNameChanges.status, 'waiting'),
      ),
    )
    .returning({ name: businessNameChanges.toName });
  if (!change) return null;
  const [issue] = await tx
    .select({ id: issues.id })
    .from(issues)
    .where(eq(issues.dedupeKey, issueKey(input.changeId)));
  if (issue)
    await markResolved(tx, {
      issueId: issue.id,
      resolvedBy: input.staffUserId ?? 'system',
      staffUserId: input.staffUserId,
      reason: input.reason,
      now: input.now,
    });
  return change;
}

/** Any owner takes it back, whatever the plan. One already decided or taken back changes nothing. */
export function cancelBusinessName(
  db: Database,
  input: { userId: string; businessId: string; changeId: string; now?: Date },
): Promise<BusinessNameState> {
  const { userId, businessId, changeId } = input;
  const now = input.now ?? new Date();
  return guarded(() =>
    db.transaction(async (tx) => {
      await managerOf(tx, userId, businessId, { owner: true });
      await locked(tx, businessId);
      if (
        await end(tx, {
          businessId,
          changeId,
          status: 'cancelled',
          staffUserId: null,
          reason: 'An owner took the new name back.',
          now,
        })
      )
        await recordAudit(tx, {
          staffUserId: userId,
          action: 'business.name_cancelled',
          subjectType: 'business',
          subjectId: businessId,
          now,
        });
      return businessNameState(tx, businessId, now);
    }),
  );
}

/** The name waiting for staff, with the other businesses already called that, however they write it. */
export async function opsBusinessNameChange(
  db: Database | Tx,
  businessId: string,
): Promise<OpsBusinessNameChange | null> {
  const [change] = await db
    .select()
    .from(businessNameChanges)
    .where(
      and(
        eq(businessNameChanges.businessId, businessId),
        eq(businessNameChanges.status, 'waiting'),
      ),
    );
  if (!change) return null;
  const plain = (name: unknown) =>
    sql`regexp_replace(lower(${name}), '[^[:alnum:]]', '', 'g')`;
  const sameName = await db
    .select({
      id: businesses.id,
      name: businesses.name,
      slug: businesses.slug,
    })
    .from(businesses)
    .where(
      and(
        ne(businesses.id, businessId),
        sql`${plain(businesses.name)} = ${plain(sql`${change.toName}::text`)}`,
      ),
    )
    .orderBy(businesses.createdAt)
    .limit(5);
  return {
    id: change.id,
    name: change.toName,
    askedAt: change.createdAt.toISOString(),
    sameName,
  };
}

/** What `business.rename` pins: a name taken back, changed or decided after asking makes it stale. */
export async function businessNameFacts(
  db: Database | Tx,
  input: { businessId: string; changeId: string },
): Promise<{ from: string; to: string; status: string } | null> {
  if (!UUID.test(input.businessId) || !UUID.test(input.changeId)) return null;
  const [row] = await db
    .select({
      from: businesses.name,
      to: businessNameChanges.toName,
      status: businessNameChanges.status,
    })
    .from(businessNameChanges)
    .innerJoin(businesses, eq(businesses.id, businessNameChanges.businessId))
    .where(
      and(
        eq(businessNameChanges.id, input.changeId),
        eq(businessNameChanges.businessId, input.businessId),
      ),
    );
  return row ?? null;
}

interface Decision {
  businessId: string;
  changeId: string;
  staffUserId: string;
  reason: string;
  now: Date;
  sealing: MailSealing;
}

/** Each owner, in the bell and by email. */
async function tellOwners(
  tx: Tx,
  input: Decision,
  newName: string,
  answer: { refusal: BusinessNameRefusal } | { bankAgain: boolean },
) {
  const refusal = 'refusal' in answer ? answer.refusal : null;
  const bankAgain = 'bankAgain' in answer && answer.bankAgain;
  const notice = refusal
    ? BUSINESS_NAME_NOTICES.refused(newName, refusal)
    : BUSINESS_NAME_NOTICES.approved(newName, bankAgain);
  for (const userId of await businessManagerUsers(tx, input.businessId, {
    owners: true,
  })) {
    await tx.insert(notifications).values({
      id: newId(),
      userId,
      kind: refusal ? 'business_name_refused' : 'business_name_approved',
      businessId: input.businessId,
      ...notice,
      createdAt: input.now,
    });
    await mailOwner(tx, input.sealing, {
      userId,
      type: 'business_name_decided',
      data: {
        businessId: input.businessId,
        newName,
        refusal,
        bankAgain,
      },
      dedupeKey: `business_name.${input.changeId}.${userId}`,
      now: input.now,
    });
  }
}

/**
 * The serious action's work (`business.rename`), in its transaction: the business has its new name and
 * each owner is told. A bank checked against the old name has to be added again before money leaves, which
 * is `businessBankBlock`'s rule for any rename, so the owners hear that too. INVALID_INPUT unless the
 * change is waiting and the business is verified, so a dry run at asking refuses it.
 */
export async function approveBusinessName(
  tx: Tx,
  input: Decision,
): Promise<{ slug: string }> {
  const { businessId, staffUserId, reason, now } = input;
  const business = await locked(tx, businessId);
  if (business.status !== 'verified') throw new OperationError('INVALID_INPUT');
  const change = await end(tx, { ...input, status: 'approved' });
  if (!change) throw new OperationError('INVALID_INPUT');
  await tx
    .update(businesses)
    .set({ name: change.name })
    .where(eq(businesses.id, businessId));
  await recordAudit(tx, {
    staffUserId,
    action: 'business.name_changed',
    permission: 'businesses.manage',
    subjectType: 'business',
    subjectId: businessId,
    reason,
    now,
  });
  const digest = registeredNameDigest(change.name);
  const banks = await checkedBanks(tx, businessId);
  await tellOwners(tx, input, change.name, {
    bankAgain: banks.some((bank) => bank.digest !== digest),
  });
  return { slug: business.slug };
}

/**
 * Staff refuse the name: one person, as nothing customers see changes. The owners read which of our
 * reasons it was; staff's own words stay in the audit log.
 */
export function refuseBusinessName(
  db: Database,
  input: Omit<Decision, 'now'> & { refusal: BusinessNameRefusal; now?: Date },
): Promise<void> {
  const decision = { ...input, now: input.now ?? new Date() };
  const { businessId, staffUserId, reason, now, refusal } = decision;
  return guarded(() =>
    db.transaction(async (tx) => {
      await locked(tx, businessId);
      await refuseOwnRecord(tx, {
        staffUserId,
        owners: await businessManagerUsers(tx, businessId),
        permission: 'businesses.manage',
      });
      const change = await end(tx, { ...decision, status: 'refused' });
      if (!change) throw new OperationError('INVALID_INPUT');
      await recordAudit(tx, {
        staffUserId,
        action: 'business.name_refused',
        permission: 'businesses.manage',
        subjectType: 'business',
        subjectId: businessId,
        reason,
        now,
      });
      await tellOwners(tx, decision, change.name, { refusal });
    }),
  );
}
