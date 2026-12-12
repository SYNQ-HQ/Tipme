import {
  GIFT_REFERENCE_PATTERN,
  OPS_GIVING_QUEUE_PAGE,
  type GiftStatus,
  type GivingDocumentType,
  type GivingVerificationState,
  type GivingVerificationView,
  type OpsGiftRow,
  type OpsGivingContact,
  type GivingOrganisationStatus,
  type GivingOrgType,
  type GivingRole,
  type OpsGivingListQuery,
  type OpsGivingOrganisationDetail,
  type OpsGivingOrganisationRow,
  type OpsGivingOverview,
  type OpsGivingQueueRow,
} from '@tipme/contracts';
import { type GivingReadiness, type GivingRoute } from '@tipme/domain';
import { createHash } from 'node:crypto';
import { and, asc, eq, isNull, ne, sql } from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import type { PhotoStore } from '../photo-store.js';
import {
  givingAdmins,
  givingBranches,
  givingDocuments,
  givingOrganisations,
  givingVerifications,
  issues,
  notifications,
  users,
} from '../schema.js';
import { recordAudit } from './audit.js';
import { idFromKey } from './collect-guards.js';
import { mailOwner } from './account-mail.js';
import { maskPhoneLast4 } from './business-ops.js';
import { maskEmail } from './email-address.js';
import { givingReadinessFor } from './giving-account-readiness.js';
import { recordGivingAudit } from './giving-audit.js';
import { verificationViewOf } from './giving-verification.js';
import { guarded, OperationError } from './errors.js';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { resolveIssue } from './issues.js';
import { readMailboxes, sharesMailbox } from './staff.js';
import type { MailSealing } from './mail-queue.js';

// TipMe Giving, Task 5 (spec §6.2, §6.7, §9a): what TipMe staff see of an organisation and its
// verification, and what they decide. Contacts are masked (access-control rule 6), as
// `listOpsBusinesses` does. Verifying is the serious action `giving.verify` (its definition is in
// serious-actions-registered.ts); asking for more, suspending and restoring are one person with a
// reason on `giving.manage`; opening a document is `private.view` with a reason (ruling G-R2).

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const QUEUE_LIMIT = OPS_GIVING_QUEUE_PAGE;

const idOf = (organisationId: string) => {
  if (!UUID.test(organisationId))
    throw new OperationError('GIVING_ORGANISATION_NOT_FOUND');
  return organisationId;
};

const iso = (value: Date | string) => new Date(value).toISOString();

type QueueSql = {
  organisation_id: string;
  verification_id: string;
  slug: string;
  name: string;
  type: GivingOrgType;
  state: 'submitted' | 'more_needed';
  submitted_at: Date | string | null;
  contact_email: string;
  documents: number;
};

/**
 * The verification queue, oldest submission first (`submitted` by default: waiting on staff;
 * `more_needed`: waiting on the organisation). `cursor` is the last row's `verificationId`.
 */
export function opsGivingVerificationQueue(
  db: Database,
  q: { state?: 'submitted' | 'more_needed'; cursor?: string },
): Promise<OpsGivingQueueRow[]> {
  return guarded(async () => {
    const state = q.state ?? 'submitted';
    const after =
      q.cursor && UUID.test(q.cursor)
        ? sql`AND (v.submitted_at, v.id) > (SELECT c.submitted_at, c.id FROM giving_verifications c WHERE c.id = ${q.cursor})`
        : sql``;
    const result = await db.execute<QueueSql>(sql`
      SELECT o.id AS organisation_id, v.id AS verification_id, o.slug, o.name, o.type, v.state,
             v.submitted_at, o.contact_email,
             (SELECT count(*)::int FROM giving_documents d WHERE d.verification_id = v.id) AS documents
        FROM giving_verifications v
        JOIN giving_organisations o ON o.id = v.organisation_id
       WHERE v.state = ${state} ${after}
       ORDER BY v.submitted_at ASC, v.id ASC
       LIMIT ${QUEUE_LIMIT}`);
    return result.rows.map((row) => ({
      organisationId: row.organisation_id,
      verificationId: row.verification_id,
      slug: row.slug,
      name: row.name,
      type: row.type,
      state: row.state,
      submittedAt: row.submitted_at ? iso(row.submitted_at) : null,
      contactEmailMasked: maskEmail(row.contact_email),
      documents: Number(row.documents),
    }));
  });
}

/** An admin as staff may see them without a reveal: a masked email, or the phone's last 4. */
const userHintOf = (email: string | null, phone: string | null): string => {
  if (email) return maskEmail(email);
  const last4 = phone ? maskPhoneLast4(phone) : undefined;
  return last4 ? `Phone ending ${last4}` : 'No contact on the account';
};

/** The staff detail's submission: the contact person and authority note only through the reveal (G-R28). */
function withoutPerson(
  id: string,
  view: GivingVerificationView,
): NonNullable<OpsGivingOrganisationDetail['verification']> {
  return {
    id,
    state: view.state,
    registeredName: view.registeredName,
    registrationNumber: view.registrationNumber,
    staffNote: view.staffNote,
    submittedAt: view.submittedAt,
    documents: view.documents,
    requiredDocuments: view.requiredDocuments,
    missing: view.missing,
  };
}

/**
 * Ruling G-R29: nobody acts as staff on an organisation they run, or registered, by id or by a
 * shared mailbox, as the serious actions refuse a subject (APPROVAL_SUBJECT, 403).
 */
async function refuseOwnOrganisation(
  db: Database | Tx,
  organisationId: string,
  staffUserId: string,
): Promise<void> {
  const people = await givingOrganisationPeople(db, organisationId);
  if (people.includes(staffUserId))
    throw new OperationError('APPROVAL_SUBJECT');
  const theirs = await readMailboxes(db, staffUserId);
  for (const person of people)
    if (sharesMailbox(theirs, await readMailboxes(db, person)))
      throw new OperationError('APPROVAL_SUBJECT');
}

/** One organisation, masked. Throws GIVING_ORGANISATION_NOT_FOUND. */
export function opsGivingOrganisation(
  db: Database | Tx,
  organisationId: string,
  readiness: GivingReadiness,
): Promise<OpsGivingOrganisationDetail> {
  return guarded(async () => {
    const id = idOf(organisationId);
    const [org] = await db
      .select()
      .from(givingOrganisations)
      .where(eq(givingOrganisations.id, id));
    if (!org) throw new OperationError('GIVING_ORGANISATION_NOT_FOUND');
    const branches = await db
      .select({
        id: givingBranches.id,
        slug: givingBranches.slug,
        name: givingBranches.name,
        city: givingBranches.city,
        closedAt: givingBranches.closedAt,
      })
      .from(givingBranches)
      .where(eq(givingBranches.organisationId, id))
      .orderBy(asc(givingBranches.createdAt), asc(givingBranches.slug));
    const admins = await db
      .select({
        adminId: givingAdmins.id,
        role: givingAdmins.role,
        email: users.email,
        phone: users.phoneE164,
      })
      .from(givingAdmins)
      .innerJoin(users, eq(users.id, givingAdmins.userId))
      .where(
        and(
          eq(givingAdmins.organisationId, id),
          isNull(givingAdmins.removedAt),
        ),
      )
      .orderBy(asc(givingAdmins.createdAt), asc(givingAdmins.id));
    const verification = await verificationViewOf(db, id);
    const last4 = org.contactPhone
      ? maskPhoneLast4(org.contactPhone)
      : undefined;
    const route = org.givingRoute as GivingRoute;
    const taking = await givingReadinessFor(db, {
      organisationId: id,
      verified: org.status === 'verified',
      route,
      readiness,
    });
    return {
      route,
      takingGifts: taking.takingGifts,
      notTakingReason: taking.reason,
      id: org.id,
      slug: org.slug,
      name: org.name,
      type: org.type as GivingOrgType,
      status: org.status as GivingOrganisationStatus,
      plan: org.plan as 'free' | 'pro',
      createdAt: org.createdAt.toISOString(),
      ...(org.verifiedAt ? { verifiedAt: org.verifiedAt.toISOString() } : {}),
      ...(org.suspendedReason ? { suspendedReason: org.suspendedReason } : {}),
      contactEmailMasked: maskEmail(org.contactEmail),
      ...(last4 ? { contactPhoneLast4: last4 } : {}),
      branches: branches.map(({ closedAt, ...branch }) => ({
        ...branch,
        closed: closedAt !== null,
      })),
      admins: admins.map((admin) => ({
        adminId: admin.adminId,
        role: admin.role as GivingRole,
        userHint: userHintOf(admin.email, admin.phone),
      })),
      verification:
        verification.id === null
          ? null
          : withoutPerson(verification.id, verification.view),
    };
  });
}

/**
 * Everyone a verification concerns, by user id: the organisation's open seats (lapse-suspended ones
 * too: they still run it) and whoever registered it. None of them may ask for or decide it, even
 * when they are staff (owner's ruling, 6 Nov 2026, as for a business).
 */
export async function givingOrganisationPeople(
  db: Database | Tx,
  organisationId: string,
): Promise<string[]> {
  if (!UUID.test(organisationId)) return [];
  const admins = await db
    .select({ userId: givingAdmins.userId })
    .from(givingAdmins)
    .where(
      and(
        eq(givingAdmins.organisationId, organisationId),
        isNull(givingAdmins.removedAt),
      ),
    );
  const [org] = await db
    .select({ createdBy: givingOrganisations.createdBy })
    .from(givingOrganisations)
    .where(eq(givingOrganisations.id, organisationId));
  return [
    ...new Set([
      ...admins.map((admin) => admin.userId),
      ...(org ? [org.createdBy] : []),
    ]),
  ];
}

/**
 * What `giving.verify` pins: the slug and status (as `business.verify`), the name and type TipMe
 * checks (ruling G-R27), and the submission as staff saw it: its row, state, when it was sent, the
 * details staff check and its documents. If any moves before approval (fix round 1, I1: a
 * more_needed round re-sends the same row with new content), the request goes stale.
 *
 * The contact person and authority note are private (ruling G-R28: read only through the audited
 * reveal), and the pin is stored in `approval_requests.pinned` for as long as the request is kept.
 * So they are pinned as one sha256 digest (final review A, M1), never in plain text: a change to
 * either still moves the pin. The digest covers both with the submission's id, so it matches nothing
 * outside this row and is not a lookup of a name by itself.
 */
export async function givingVerifyFacts(
  db: Database | Tx,
  organisationId: string,
): Promise<{
  status: string;
  slug: string;
  name: string;
  type: string;
  verification: {
    id: string;
    state: string;
    submittedAt: string | null;
    registeredName: string | null;
    registrationNumber: string | null;
    privateDetailsSha256: string;
    documentIds: string[];
  } | null;
} | null> {
  if (!UUID.test(organisationId)) return null;
  const [row] = await db
    .select({
      status: givingOrganisations.status,
      slug: givingOrganisations.slug,
      name: givingOrganisations.name,
      type: givingOrganisations.type,
    })
    .from(givingOrganisations)
    .where(eq(givingOrganisations.id, organisationId));
  if (!row) return null;
  const [open] = await db
    .select({
      id: givingVerifications.id,
      state: givingVerifications.state,
      submittedAt: givingVerifications.submittedAt,
      registeredName: givingVerifications.registeredName,
      registrationNumber: givingVerifications.registrationNumber,
      contactPerson: givingVerifications.contactPerson,
      authorityNote: givingVerifications.authorityNote,
    })
    .from(givingVerifications)
    .where(
      and(
        eq(givingVerifications.organisationId, organisationId),
        ne(givingVerifications.state, 'approved'),
      ),
    );
  if (!open) return { ...row, verification: null };
  const documents = await db
    .select({ id: givingDocuments.id })
    .from(givingDocuments)
    .where(eq(givingDocuments.verificationId, open.id));
  const { contactPerson, authorityNote, ...visible } = open;
  return {
    ...row,
    verification: {
      ...visible,
      submittedAt: open.submittedAt?.toISOString() ?? null,
      privateDetailsSha256: createHash('sha256')
        .update(
          JSON.stringify([
            'giving.verify',
            open.id,
            contactPerson,
            authorityNote,
          ]),
        )
        .digest('hex'),
      documentIds: documents.map((doc) => doc.id).sort(),
    },
  };
}

/** The approver's words: which organisation, at which address. No contact details. */
export async function describeGivingVerify(
  db: Database | Tx,
  organisationId: string,
): Promise<string> {
  const [row] = await db
    .select({ name: givingOrganisations.name, slug: givingOrganisations.slug })
    .from(givingOrganisations)
    .where(eq(givingOrganisations.id, idOf(organisationId)));
  if (!row) throw new OperationError('GIVING_ORGANISATION_NOT_FOUND');
  return `Verify ${row.name} (usetipme.xyz/give/${row.slug}) so it can take gifts.`;
}

async function lockOrganisation(tx: Tx, organisationId: string) {
  const [row] = await tx
    .select({
      slug: givingOrganisations.slug,
      name: givingOrganisations.name,
      status: givingOrganisations.status,
      verifiedAt: givingOrganisations.verifiedAt,
    })
    .from(givingOrganisations)
    .where(eq(givingOrganisations.id, idOf(organisationId)))
    .for('update');
  if (!row) throw new OperationError('GIVING_ORGANISATION_NOT_FOUND');
  return row;
}

/** The submission staff are deciding, locked: there must be one, and it must be submitted. */
async function lockSubmitted(tx: Tx, organisationId: string) {
  const [row] = await tx
    .select({
      id: givingVerifications.id,
      state: givingVerifications.state,
      submittedAt: givingVerifications.submittedAt,
    })
    .from(givingVerifications)
    .where(
      and(
        eq(givingVerifications.organisationId, organisationId),
        ne(givingVerifications.state, 'approved'),
      ),
    )
    .for('update');
  return row?.state === 'submitted' ? row : null;
}

/** The organisation's owner: who hears the outcome. */
async function ownerOf(tx: Tx, organisationId: string) {
  const [row] = await tx
    .select({ userId: givingAdmins.userId })
    .from(givingAdmins)
    .where(
      and(
        eq(givingAdmins.organisationId, organisationId),
        eq(givingAdmins.role, 'owner'),
        isNull(givingAdmins.removedAt),
      ),
    );
  return row?.userId ?? null;
}

/** The owner's in-app notice of the outcome, once per key (the mail's own dedupe suffix). */
async function tellOwnerInApp(
  tx: Tx,
  input: {
    userId: string;
    kind: 'giving_verified' | 'giving_more_needed';
    organisationId: string;
    title: string;
    body: string;
    key: string;
    now: Date;
  },
): Promise<void> {
  await tx
    .insert(notifications)
    .values({
      id: idFromKey(input.key),
      userId: input.userId,
      kind: input.kind,
      givingOrganisationId: input.organisationId,
      title: input.title,
      body: input.body,
      createdAt: input.now,
    })
    .onConflictDoNothing();
}

/**
 * The serious action's work (`giving.verify`), in the caller's transaction: a pending organisation
 * whose submission is waiting becomes verified (its slug, name and type lock: Task 3), the
 * submission is approved, the `giving_waiting` issue is resolved and the owner is emailed once.
 * Anything else is INVALID_INPUT, so a dry run at asking refuses it. The caller refreshes the public
 * page with the slug (Task 8, ruling G-R17).
 */
export async function verifyGivingOrganisation(
  tx: Tx,
  input: {
    organisationId: string;
    staffUserId: string;
    reason: string;
    now: Date;
    /** For the outcome email, queued in this transaction. */
    sealing: MailSealing;
  },
): Promise<{ slug: string }> {
  const org = await lockOrganisation(tx, input.organisationId);
  if (org.status !== 'pending') throw new OperationError('INVALID_INPUT');
  const submission = await lockSubmitted(tx, input.organisationId);
  if (!submission) throw new OperationError('INVALID_INPUT');
  await tx
    .update(givingOrganisations)
    .set({
      status: 'verified',
      verifiedAt: input.now,
      verifiedBy: input.staffUserId,
    })
    .where(eq(givingOrganisations.id, input.organisationId));
  await tx
    .update(givingVerifications)
    .set({
      state: 'approved',
      decidedBy: input.staffUserId,
      decidedAt: input.now,
    })
    .where(eq(givingVerifications.id, submission.id));
  // A null actor is TipMe staff; who decided is in the staff audit and on the submission.
  await recordGivingAudit(tx, {
    organisationId: input.organisationId,
    actorUserId: null,
    action: 'verification.decided',
    subjectId: submission.id,
    now: input.now,
  });
  const waiting = await tx
    .select({ id: issues.id })
    .from(issues)
    .where(
      and(
        eq(issues.kind, 'giving_waiting'),
        eq(issues.status, 'open'),
        sql`${issues.subject}->>'organisationId' = ${input.organisationId}`,
      ),
    );
  for (const issue of waiting)
    await resolveIssue(tx, {
      issueId: issue.id,
      staffUserId: input.staffUserId,
      reason: input.reason,
      now: input.now,
    });
  const owner = await ownerOf(tx, input.organisationId);
  if (owner) {
    await mailOwner(tx, input.sealing, {
      userId: owner,
      type: 'giving_verification_outcome',
      data: {
        organisationName: org.name,
        outcome: 'verified',
        staffRequest: null,
      },
      dedupeKey: `giving_verification_outcome.verified.${submission.id}`,
      now: input.now,
    });
    await tellOwnerInApp(tx, {
      userId: owner,
      kind: 'giving_verified',
      organisationId: input.organisationId,
      title: GIVING_COPY.notices.verifiedTitle(org.name),
      body: GIVING_COPY.notices.verifiedBody,
      key: `giving_verified.${submission.id}`,
      now: input.now,
    });
  }
  await recordAudit(tx, {
    staffUserId: input.staffUserId,
    action: 'giving.verified',
    permission: 'giving.manage',
    subjectType: 'giving_organisation',
    subjectId: input.organisationId,
    reason: input.reason,
    now: input.now,
  });
  return { slug: org.slug };
}

/**
 * Staff need more before verifying: the waiting submission becomes `more_needed` with the note the
 * owner reads (by email, and on the verification), and the owner can send it again. One person
 * with a reason; nothing goes live. GIVING_NOT_WAITING unless a submission is waiting.
 */
export function requestMoreVerification(
  db: Database,
  input: {
    organisationId: string;
    staffUserId: string;
    note: string;
    reason: string;
    sealing: MailSealing;
    now?: Date;
  },
): Promise<void> {
  return guarded(() =>
    db.transaction(async (tx) => {
      const now = input.now ?? new Date();
      const org = await lockOrganisation(tx, input.organisationId);
      await refuseOwnOrganisation(tx, input.organisationId, input.staffUserId);
      const submission =
        org.status === 'pending'
          ? await lockSubmitted(tx, input.organisationId)
          : null;
      if (!submission) throw new OperationError('GIVING_NOT_WAITING');
      await tx
        .update(givingVerifications)
        .set({
          state: 'more_needed',
          staffNote: input.note,
          decidedBy: input.staffUserId,
          decidedAt: now,
        })
        .where(eq(givingVerifications.id, submission.id));
      await recordGivingAudit(tx, {
        organisationId: input.organisationId,
        actorUserId: null,
        action: 'verification.decided',
        subjectId: submission.id,
        now,
      });
      const owner = await ownerOf(tx, input.organisationId);
      // One email per round: each sending again has its own submitted time.
      if (owner) {
        const round = `${submission.id}.${submission.submittedAt?.getTime() ?? 0}`;
        await mailOwner(tx, input.sealing, {
          userId: owner,
          type: 'giving_verification_outcome',
          data: {
            organisationName: org.name,
            outcome: 'more_needed',
            staffRequest: input.note,
          },
          dedupeKey: `giving_verification_outcome.more_needed.${round}`,
          now,
        });
        await tellOwnerInApp(tx, {
          userId: owner,
          kind: 'giving_more_needed',
          organisationId: input.organisationId,
          title: GIVING_COPY.notices.moreTitle(org.name),
          body: GIVING_COPY.notices.moreBody(input.note),
          key: `giving_more_needed.${round}`,
          now,
        });
      }
      await recordAudit(tx, {
        staffUserId: input.staffUserId,
        action: 'giving.more_requested',
        permission: 'giving.manage',
        subjectType: 'giving_organisation',
        subjectId: input.organisationId,
        reason: input.reason,
        now,
      });
    }),
  );
}

/**
 * Pauses a verified organisation (its page stops taking gifts; Task 8 shows it). The row keeps
 * `verified_at` and gains `suspended_at` and the reason, as the table's checks require, and
 * `last_suspended_at`, which a restore keeps. Suspending a suspended one changes nothing; a pending
 * one is GIVING_NOT_VERIFIED.
 */
export function suspendGivingOrganisation(
  db: Database,
  input: {
    organisationId: string;
    staffUserId: string;
    reason: string;
    now?: Date;
  },
): Promise<{ slug: string; changed: boolean }> {
  return guarded(() =>
    db.transaction(async (tx) => {
      const now = input.now ?? new Date();
      const org = await lockOrganisation(tx, input.organisationId);
      await refuseOwnOrganisation(tx, input.organisationId, input.staffUserId);
      if (org.status === 'suspended') return { slug: org.slug, changed: false };
      if (org.status !== 'verified')
        throw new OperationError('GIVING_NOT_VERIFIED');
      await tx
        .update(givingOrganisations)
        .set({
          status: 'suspended',
          suspendedAt: now,
          lastSuspendedAt: now,
          suspendedReason: input.reason,
        })
        .where(eq(givingOrganisations.id, input.organisationId));
      await recordAudit(tx, {
        staffUserId: input.staffUserId,
        action: 'giving.suspended',
        permission: 'giving.manage',
        subjectType: 'giving_organisation',
        subjectId: input.organisationId,
        reason: input.reason,
        now,
      });
      return { slug: org.slug, changed: true };
    }),
  );
}

/** Lifts a suspension: the organisation is verified again. A verified one changes nothing. */
export function restoreGivingOrganisation(
  db: Database,
  input: {
    organisationId: string;
    staffUserId: string;
    reason: string;
    now?: Date;
  },
): Promise<{ slug: string; changed: boolean }> {
  return guarded(() =>
    db.transaction(async (tx) => {
      const org = await lockOrganisation(tx, input.organisationId);
      await refuseOwnOrganisation(tx, input.organisationId, input.staffUserId);
      if (org.status === 'verified') return { slug: org.slug, changed: false };
      if (org.status !== 'suspended')
        throw new OperationError('GIVING_NOT_VERIFIED');
      await tx
        .update(givingOrganisations)
        .set({ status: 'verified', suspendedAt: null, suspendedReason: null })
        .where(eq(givingOrganisations.id, input.organisationId));
      await recordAudit(tx, {
        staffUserId: input.staffUserId,
        action: 'giving.restored',
        permission: 'giving.manage',
        subjectType: 'giving_organisation',
        subjectId: input.organisationId,
        reason: input.reason,
        ...(input.now ? { now: input.now } : {}),
      });
      return { slug: org.slug, changed: true };
    }),
  );
}

/**
 * One verification document, inline (ruling G-R2, provisional: one person with `private.view`, a
 * fresh code and a reason; §9a's "serious action" wording is the owner's open question). Every open
 * is audited as `giving_document.open` with the reason, in the same transaction as the read; it
 * never changes the verification. A document of another organisation reads as not found.
 */
export function openGivingDocument(
  db: Database,
  input: {
    organisationId: string;
    documentId: string;
    staffUserId: string;
    reason: string;
  },
  store?: PhotoStore,
): Promise<{ contentType: GivingDocumentType; bytes: Buffer }> {
  return guarded(async () => {
    if (!UUID.test(input.organisationId) || !UUID.test(input.documentId))
      throw new OperationError('GIVING_DOCUMENT_NOT_FOUND');
    const found = await db.transaction(async (tx) => {
      await refuseOwnOrganisation(tx, input.organisationId, input.staffUserId);
      const [doc] = await tx
        .select({
          contentType: givingDocuments.contentType,
          bytes: givingDocuments.bytes,
          objectKey: givingDocuments.objectKey,
        })
        .from(givingDocuments)
        .innerJoin(
          givingVerifications,
          eq(givingVerifications.id, givingDocuments.verificationId),
        )
        .where(
          and(
            eq(givingDocuments.id, input.documentId),
            eq(givingVerifications.organisationId, input.organisationId),
          ),
        );
      if (!doc) throw new OperationError('GIVING_DOCUMENT_NOT_FOUND');
      await recordAudit(tx, {
        staffUserId: input.staffUserId,
        action: 'giving_document.open',
        permission: 'private.view',
        subjectType: 'giving_document',
        subjectId: input.documentId,
        reason: input.reason,
      });
      return doc;
    });
    const bytes =
      found.bytes ??
      (found.objectKey && store ? await store.get(found.objectKey) : null);
    if (!bytes) throw new OperationError('GIVING_DOCUMENT_NOT_FOUND');
    return { contentType: found.contentType as GivingDocumentType, bytes };
  });
}

/**
 * The organisation's full contact and the submission's contact person and authority note (ruling
 * G-R28, after `revealBusinessContact`): `private.view` with a reason, audited as `giving.reveal`
 * in the same transaction. Refused to the organisation's own people (G-R29).
 */
export function revealGivingContact(
  db: Database,
  input: { organisationId: string; staffUserId: string; reason: string },
): Promise<OpsGivingContact> {
  return guarded(() =>
    db.transaction(async (tx) => {
      const id = idOf(input.organisationId);
      const [org] = await tx
        .select({
          contactName: givingOrganisations.contactName,
          contactEmail: givingOrganisations.contactEmail,
          contactPhone: givingOrganisations.contactPhone,
        })
        .from(givingOrganisations)
        .where(eq(givingOrganisations.id, id));
      if (!org) throw new OperationError('GIVING_ORGANISATION_NOT_FOUND');
      await refuseOwnOrganisation(tx, id, input.staffUserId);
      const { view } = await verificationViewOf(tx, id);
      await recordAudit(tx, {
        staffUserId: input.staffUserId,
        action: 'giving.reveal',
        permission: 'private.view',
        subjectType: 'giving_organisation',
        subjectId: id,
        reason: input.reason,
      });
      return {
        contactName: org.contactName,
        contactEmail: org.contactEmail,
        ...(org.contactPhone ? { contactPhone: org.contactPhone } : {}),
        contactPerson: view.contactPerson,
        authorityNote: view.authorityNote,
      };
    }),
  );
}

// ---- Task 16: the staff screens' reads (spec §6.7, ruling G-R41) ----

const LIST_LIMIT = 100;
const likeOf = (text: string) =>
  `%${text.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

type OrganisationRowSql = {
  id: string;
  slug: string;
  name: string;
  type: GivingOrgType;
  status: GivingOrganisationStatus;
  plan: 'free' | 'pro';
  created_at: Date | string;
  contact_email: string;
  branches: number;
  verification: string | null;
  submitted_at: Date | string | null;
};

/**
 * Every organisation, newest first, contacts masked (as `listOpsBusinesses`). `q` matches the name
 * or slug only, never a contact. The verification is the open submission's state (or the approved
 * one's, once verified), `not_started` with none.
 */
export function listOpsGivingOrganisations(
  db: Database,
  query: OpsGivingListQuery,
): Promise<OpsGivingOrganisationRow[]> {
  return guarded(async () => {
    const conditions = [sql`TRUE`];
    if (query.status) conditions.push(sql`o.status = ${query.status}`);
    if (query.q) {
      const like = likeOf(query.q.toLowerCase());
      conditions.push(sql`(lower(o.name) LIKE ${like} OR o.slug LIKE ${like})`);
    }
    const result = await db.execute<OrganisationRowSql>(sql`
      SELECT o.id, o.slug, o.name, o.type, o.status, o.plan, o.created_at, o.contact_email,
             (SELECT count(*)::int FROM giving_branches b
               WHERE b.organisation_id = o.id AND b.closed_at IS NULL) AS branches,
             v.state AS verification, v.submitted_at
        FROM giving_organisations o
        LEFT JOIN LATERAL (
          SELECT state, CASE WHEN state = 'submitted' THEN submitted_at END AS submitted_at
            FROM giving_verifications
           WHERE organisation_id = o.id
           ORDER BY (state <> 'approved') DESC, decided_at DESC NULLS FIRST
           LIMIT 1) v ON TRUE
       WHERE ${sql.join(conditions, sql` AND `)}
       ORDER BY o.created_at DESC, o.id
       LIMIT ${LIST_LIMIT}`);
    return result.rows.map((row) => ({
      id: row.id,
      slug: row.slug,
      name: row.name,
      type: row.type,
      status: row.status,
      plan: row.plan,
      createdAt: iso(row.created_at),
      contactEmailMasked: maskEmail(row.contact_email),
      branches: Number(row.branches),
      verification: (row.verification ??
        'not_started') as GivingVerificationState,
      submittedAt: row.submitted_at ? iso(row.submitted_at) : null,
    }));
  });
}

/** The Giving overview's counts: organisations by status, and submissions waiting on staff. */
export function opsGivingOverview(db: Database): Promise<OpsGivingOverview> {
  return guarded(async () => {
    const result = await db.execute<{
      pending: number;
      verified: number;
      suspended: number;
      waiting: number;
    }>(sql`
      SELECT count(*) FILTER (WHERE status = 'pending')::int AS pending,
             count(*) FILTER (WHERE status = 'verified')::int AS verified,
             count(*) FILTER (WHERE status = 'suspended')::int AS suspended,
             (SELECT count(*)::int FROM giving_verifications WHERE state = 'submitted') AS waiting
        FROM giving_organisations`);
    const row = result.rows[0];
    return {
      pending: Number(row?.pending ?? 0),
      verified: Number(row?.verified ?? 0),
      suspended: Number(row?.suspended ?? 0),
      waiting: Number(row?.waiting ?? 0),
    };
  });
}

type GiftSql = {
  reference: string;
  organisation_id: string;
  organisation_slug: string;
  organisation_name: string;
  branch: string | null;
  category: string;
  amount_minor: string;
  status: GiftStatus;
  method: 'card' | 'bank_transfer' | null;
  created_at: Date | string;
  verified_at: Date | string | null;
  receipt_email_hint: string | null;
  route: GivingRoute;
  fee_minor: string | null;
  organisation_minor: string | null;
  booked: boolean;
};

/**
 * One gift by its whole reference, for support (§8). It never reads the giver's name, note,
 * purpose or sealed email: only the masked hint stored with the gift. Null when none matches.
 */
export function opsGiftByReference(
  db: Database,
  reference: string,
): Promise<OpsGiftRow | null> {
  return guarded(async () => {
    const wanted = reference.trim().toUpperCase();
    if (!GIFT_REFERENCE_PATTERN.test(wanted)) return null;
    const result = await db.execute<GiftSql>(sql`
      SELECT g.reference, o.id AS organisation_id, o.slug AS organisation_slug,
             o.name AS organisation_name, b.name AS branch, c.name AS category,
             g.amount_minor::text AS amount_minor, g.status, g.method, g.created_at, g.verified_at,
             g.receipt_email_hint, g.route, g.fee_minor::text AS fee_minor,
             g.organisation_minor::text AS organisation_minor,
             EXISTS (SELECT 1 FROM ledger_transactions t
                      WHERE t.gift_id = g.id AND t.operation_type = 'gift_payment') AS booked
        FROM giving_gifts g
        JOIN giving_organisations o ON o.id = g.organisation_id
        JOIN giving_categories c ON c.id = g.category_id
        LEFT JOIN giving_branches b ON b.id = g.branch_id
       WHERE g.reference = ${wanted}`);
    const row = result.rows[0];
    if (!row) return null;
    return {
      reference: row.reference,
      organisation: {
        id: row.organisation_id,
        slug: row.organisation_slug,
        name: row.organisation_name,
      },
      branch: row.branch,
      category: row.category,
      amountMinor: String(row.amount_minor),
      currency: 'NGN',
      status: row.status,
      method: row.method,
      createdAt: iso(row.created_at),
      verifiedAt: row.verified_at ? iso(row.verified_at) : null,
      emailHint: row.receipt_email_hint,
      route: row.route,
      feeMinor: row.fee_minor,
      organisationMinor: row.organisation_minor,
      booked: row.booked,
    };
  });
}
