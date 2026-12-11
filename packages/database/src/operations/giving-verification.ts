import { randomUUID } from 'node:crypto';
import {
  GIVING_DOCUMENTS_PER_VERIFICATION,
  type GivingDocumentKind,
  type GivingDocumentType,
  type GivingVerificationDocument,
  type GivingVerificationInput,
  type GivingVerificationState,
  type GivingVerificationView,
} from '@tipme/contracts';
import { and, asc, eq, ne, sql } from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import type { PhotoStore } from '../photo-store.js';
import {
  givingDocuments,
  givingOrganisations,
  givingVerifications,
} from '../schema.js';
import { givingAdminOf } from './giving-access.js';
import { recordGivingAudit } from './giving-audit.js';
import { givingRequiredDocuments } from './giving-settings.js';
import { guarded, OperationError } from './errors.js';
import { newId } from './ids.js';
import { removeObjects } from './page-images.js';

// TipMe Giving, Task 5 (spec §6.2): the owner sends what TipMe checks before the organisation can
// take gifts: the registered name, a contact person, and the documents the settings in force ask
// for. Only the owner (`manage_verification_plan`); anyone else reads as an unknown organisation.
// One open submission at a time (`giving_verifications_open`): a draft, then submitted; staff
// verify it or ask for more (giving-ops.ts), and after more_needed it can be sent again. While
// staff check it, and once verified, nothing about it changes (GIVING_VERIFICATION_CLOSED).

const NEED = { action: 'manage_verification_plan' } as const;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type VerificationRow = typeof givingVerifications.$inferSelect;

/** Locks the organisation (so two writes take turns) and answers its status. */
async function lockOrganisation(tx: Tx, organisationId: string) {
  const [row] = await tx
    .select({ status: givingOrganisations.status })
    .from(givingOrganisations)
    .where(eq(givingOrganisations.id, organisationId))
    .for('update');
  if (!row) throw new OperationError('NOT_A_GIVING_ADMIN');
  return row.status;
}

async function openRow(
  db: Database | Tx,
  organisationId: string,
): Promise<VerificationRow | null> {
  const [row] = await db
    .select()
    .from(givingVerifications)
    .where(
      and(
        eq(givingVerifications.organisationId, organisationId),
        ne(givingVerifications.state, 'approved'),
      ),
    );
  return row ?? null;
}

/**
 * The open submission to change, made as a draft if there is none. Refused once the organisation is
 * verified (or suspended, which it was first), and while staff are checking it.
 */
async function editableRow(
  tx: Tx,
  organisationId: string,
): Promise<VerificationRow> {
  const status = await lockOrganisation(tx, organisationId);
  if (status !== 'pending')
    throw new OperationError('GIVING_VERIFICATION_CLOSED');
  const open = await openRow(tx, organisationId);
  if (open) {
    if (open.state === 'submitted')
      throw new OperationError('GIVING_VERIFICATION_CLOSED');
    return open;
  }
  const [created] = await tx
    .insert(givingVerifications)
    .values({ id: newId(), organisationId, state: 'draft' })
    .returning();
  return created!;
}

async function documentsOf(
  db: Database | Tx,
  verificationId: string,
): Promise<GivingVerificationDocument[]> {
  const rows = await db
    .select({
      id: givingDocuments.id,
      kind: givingDocuments.kind,
      contentType: givingDocuments.contentType,
      sizeBytes: givingDocuments.sizeBytes,
      createdAt: givingDocuments.createdAt,
    })
    .from(givingDocuments)
    .where(eq(givingDocuments.verificationId, verificationId))
    .orderBy(asc(givingDocuments.createdAt), asc(givingDocuments.id));
  return rows.map((row) => ({
    id: row.id,
    kind: row.kind as GivingDocumentKind,
    contentType: row.contentType as GivingDocumentType,
    sizeBytes: row.sizeBytes,
    uploadedAt: row.createdAt.toISOString(),
  }));
}

/**
 * The submission as its owner and TipMe staff see it: the open one, else the approved one, else
 * nothing sent yet (`not_started`), with its row id (null then) for the ops detail (giving-ops.ts).
 * The owner's answer leaves the id out: nothing on their side addresses a submission by it.
 */
export async function verificationViewOf(
  db: Database | Tx,
  organisationId: string,
  now: Date = new Date(),
): Promise<{ id: string | null; view: GivingVerificationView }> {
  const rows = await db
    .select()
    .from(givingVerifications)
    .where(eq(givingVerifications.organisationId, organisationId))
    .orderBy(sql`${givingVerifications.decidedAt} DESC NULLS FIRST`);
  const row = rows.find((r) => r.state !== 'approved') ?? rows[0] ?? null;
  const requiredDocuments = await givingRequiredDocuments(db, now);
  const documents = row ? await documentsOf(db, row.id) : [];
  const has = new Set(documents.map((doc) => doc.kind));
  return {
    id: row?.id ?? null,
    view: {
      state: (row?.state ?? 'not_started') as GivingVerificationState,
      registeredName: row?.registeredName ?? null,
      registrationNumber: row?.registrationNumber ?? null,
      contactPerson: row?.contactPerson ?? null,
      authorityNote: row?.authorityNote ?? null,
      staffNote: row?.staffNote ?? null,
      submittedAt: row?.submittedAt?.toISOString() ?? null,
      documents,
      requiredDocuments,
      missing: requiredDocuments.filter((kind) => !has.has(kind)),
    },
  };
}

const viewFor = async (
  db: Database | Tx,
  organisationId: string,
  now?: Date,
): Promise<GivingVerificationView> =>
  (await verificationViewOf(db, organisationId, now)).view;

/** The owner's view of where verification stands. */
export function givingVerificationOf(
  db: Database,
  userId: string,
  organisationId: string,
): Promise<GivingVerificationView> {
  return guarded(async () => {
    await givingAdminOf(db, userId, organisationId, NEED);
    return viewFor(db, organisationId);
  });
}

/** The owner saves the details (a PUT: a field left out is cleared). Makes the draft if needed. */
export function saveVerification(
  db: Database,
  userId: string,
  organisationId: string,
  input: GivingVerificationInput,
  now: Date = new Date(),
): Promise<GivingVerificationView> {
  return guarded(async () => {
    await givingAdminOf(db, userId, organisationId, NEED);
    await db.transaction(async (tx) => {
      const row = await editableRow(tx, organisationId);
      // Again under the lock: a seat removed while this waited can't still change anything.
      await givingAdminOf(tx, userId, organisationId, NEED);
      await tx
        .update(givingVerifications)
        .set({
          registeredName: input.registeredName ?? null,
          registrationNumber: input.registrationNumber ?? null,
          contactPerson: input.contactPerson ?? null,
          authorityNote: input.authorityNote ?? null,
        })
        .where(eq(givingVerifications.id, row.id));
    });
    return viewFor(db, organisationId, now);
  });
}

/**
 * One document, as sent (the API checked its type, its first bytes and its size). Kept in the
 * private bucket when there is one, else in Postgres; never in a public place (§9a). The object is
 * written before its row and removed if the row isn't (giving-images.ts says why).
 */
export function addVerificationDocument(
  db: Database,
  userId: string,
  organisationId: string,
  doc: {
    kind: GivingDocumentKind;
    contentType: GivingDocumentType;
    bytes: Buffer;
  },
  store?: PhotoStore,
  now: Date = new Date(),
): Promise<{ documentId: string }> {
  return guarded(async () => {
    // Asked before anything is uploaded: a stranger's bytes never reach the bucket.
    await givingAdminOf(db, userId, organisationId, NEED);
    const documentId = newId();
    const objectKey = store
      ? `giving-documents/${organisationId}/${randomUUID()}`
      : null;
    if (store && objectKey) await store.put(objectKey, doc.bytes);
    try {
      await db.transaction(async (tx) => {
        const row = await editableRow(tx, organisationId);
        await givingAdminOf(tx, userId, organisationId, NEED);
        const [count] = await tx
          .select({ n: sql<number>`count(*)::int` })
          .from(givingDocuments)
          .where(eq(givingDocuments.verificationId, row.id));
        if ((count?.n ?? 0) >= GIVING_DOCUMENTS_PER_VERIFICATION)
          throw new OperationError('GIVING_DOCUMENT_LIMIT');
        await tx.insert(givingDocuments).values({
          id: documentId,
          verificationId: row.id,
          kind: doc.kind,
          contentType: doc.contentType,
          sizeBytes: doc.bytes.length,
          ...(objectKey
            ? { bytes: null, objectKey }
            : { bytes: doc.bytes, objectKey: null }),
          uploadedBy: userId,
          createdAt: now,
        });
      });
    } catch (error) {
      if (objectKey) await removeObjects(store, [objectKey]);
      throw error;
    }
    return { documentId };
  });
}

/**
 * One saved document of the organisation, as sent, for its owner (`manage_verification_plan`).
 * Any of the organisation's verifications; from Postgres or the private bucket. A malformed id, a
 * document of another organisation or missing bytes read as not found. Writes no audit row: it is
 * the owner's own file (staff opens are audited in giving-ops.ts).
 */
export function givingDocumentForOwner(
  db: Database,
  input: { userId: string; organisationId: string; documentId: string },
  store?: PhotoStore,
): Promise<{ contentType: GivingDocumentType; bytes: Buffer }> {
  return guarded(async () => {
    await givingAdminOf(db, input.userId, input.organisationId, NEED);
    if (!UUID.test(input.documentId))
      throw new OperationError('GIVING_DOCUMENT_NOT_FOUND');
    const [doc] = await db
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
    const bytes =
      doc.bytes ??
      (doc.objectKey && store ? await store.get(doc.objectKey) : null);
    if (!bytes) throw new OperationError('GIVING_DOCUMENT_NOT_FOUND');
    return { contentType: doc.contentType as GivingDocumentType, bytes };
  });
}

/**
 * Sends the open submission to TipMe: every required document (the settings in force) and the
 * registered name and contact person. Sending one already sent changes nothing. The
 * `giving_waiting` issue registration opened stays open until staff decide.
 */
export function submitVerification(
  db: Database,
  userId: string,
  organisationId: string,
  now: Date = new Date(),
): Promise<GivingVerificationView> {
  return guarded(async () => {
    await givingAdminOf(db, userId, organisationId, NEED);
    await db.transaction(async (tx) => {
      const status = await lockOrganisation(tx, organisationId);
      await givingAdminOf(tx, userId, organisationId, NEED);
      if (status !== 'pending')
        throw new OperationError('GIVING_VERIFICATION_CLOSED');
      const row = await openRow(tx, organisationId);
      if (row?.state === 'submitted') return;
      const requiredDocuments = await givingRequiredDocuments(tx, now);
      const sent = row ? await documentsOf(tx, row.id) : [];
      const has = new Set(sent.map((doc) => doc.kind));
      if (!row || requiredDocuments.some((kind) => !has.has(kind)))
        throw new OperationError('GIVING_DOCUMENTS_MISSING');
      if (!row.registeredName || !row.contactPerson)
        throw new OperationError('GIVING_DETAILS_MISSING');
      await tx
        .update(givingVerifications)
        .set({ state: 'submitted', submittedBy: userId, submittedAt: now })
        .where(eq(givingVerifications.id, row.id));
      await recordGivingAudit(tx, {
        organisationId,
        actorUserId: userId,
        action: 'verification.submit',
        subjectId: row.id,
        now,
      });
    });
    return viewFor(db, organisationId, now);
  });
}
