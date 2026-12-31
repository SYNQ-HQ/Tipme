import { createHash } from 'node:crypto';
import { GIVING_SETTLEMENT_COPY } from '@tipme/contracts';
import { compareOrganisationBankName, nameWords } from '@tipme/domain';
import { and, eq, isNull, sql } from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import {
  collectBankNameReviews,
  givingAdmins,
  givingOrganisations,
  notifications,
  payoutDestinations,
} from '../schema.js';
import { replacedBankRow } from './bank-rows.js';
import { recordAudit } from './audit.js';
import { sealBankName } from './bank-name-reviews.js';
import { registeredNameOf } from './giving-settlement-bank.js';
import { recordGivingAudit } from './giving-audit.js';
import { idFromKey } from './collect-guards.js';
import { guarded, OperationError } from './errors.js';
import { newId } from './ids.js';
import { markResolved, openIssue } from './issues.js';
import type { MailSealing } from './mail-queue.js';
import { alertAccountProblem } from './phone-alerts.js';

// An organisation's bank-name check (spec 2026-12-09 §8): a bank whose account name only partly
// matches the organisation's registered name waits for staff in the Bank names queue. It reuses
// the person's review table (`collect_bank_name_reviews`, owned by an organisation instead of a
// page) and never touches a page's review: every query here is on `organisation_id`.

/** The serious action that approves an organisation's bank-name review. */
export const GIVING_BANK_NAME_APPROVE_ACTION = 'giving_bank_name.approve';

/** Only this stays of the registered name a bank was checked against, so staff can tell whether it changed. */
export const registeredNameDigest = (name: string): string =>
  createHash('sha256').update(nameWords(name).join(' ')).digest('hex');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const openReviewOf = (organisationId: string) =>
  and(
    eq(collectBankNameReviews.organisationId, organisationId),
    eq(collectBankNameReviews.status, 'open'),
  );

const currentBanksOf = (organisationId: string) =>
  and(
    eq(payoutDestinations.organisationId, organisationId),
    isNull(payoutDestinations.replacedAt),
  );

/** The organisation row, locked: the lock a bank save takes, so a decision and a re-add take turns. */
async function lockOrganisation(tx: Tx, organisationId: string) {
  await tx
    .select({ id: givingOrganisations.id })
    .from(givingOrganisations)
    .where(eq(givingOrganisations.id, organisationId))
    .for('update');
}

/**
 * Closes the organisation's open review, if any, because a newer bank save made it moot: the review
 * becomes `superseded` with the bank's name wiped, and its issue is resolved by the system. Run under
 * the organisation's lock (a bank save takes it).
 */
export async function supersedeOrganisationBankNameReviewIn(
  tx: Tx,
  input: { organisationId: string; now: Date },
): Promise<void> {
  const [review] = await tx
    .update(collectBankNameReviews)
    .set({ status: 'superseded', bankNameSealed: null, decidedAt: input.now })
    .where(openReviewOf(input.organisationId))
    .returning({ issueId: collectBankNameReviews.issueId });
  if (!review) return;
  await markResolved(tx, {
    issueId: review.issueId,
    resolvedBy: 'system',
    staffUserId: null,
    reason: 'A newer bank save replaced the bank this review was about.',
    now: input.now,
  });
}

/**
 * Opens a bank-name review for staff, in the caller's transaction: any open review is superseded,
 * the organisation's current bank rows wait on the review (`name_check` review: withdrawals wait for
 * it), an issue is opened and the bank's account name is kept sealed until staff decide. Only the
 * registered name's digest stays. Only a `partial` match opens a review: `none` is
 * GIVING_BANK_NAME_MISMATCH and a full match is INVALID_INPUT, both before anything is written, and
 * so is a `destinationRef` that is not one of the organisation's current banks.
 */
export async function openOrganisationBankNameReviewIn(
  tx: Tx,
  input: {
    organisationId: string;
    destinationRef: string;
    registeredName: string;
    bankAccountName: string;
    sealing: MailSealing;
    now: Date;
  },
): Promise<{ reviewId: string }> {
  const outcome = compareOrganisationBankName(
    input.registeredName,
    input.bankAccountName,
  );
  // Only a partial match goes to staff. No words in common is the save's refusal, and a full match
  // needs no review: both are refused before anything is written.
  if (outcome === 'none') throw new OperationError('GIVING_BANK_NAME_MISMATCH');
  if (outcome !== 'partial') throw new OperationError('INVALID_INPUT');
  await lockOrganisation(tx, input.organisationId);
  // The review is about a bank the organisation holds now: the reference must be one of its rows.
  if (!(await bankStillCurrent(tx, input.organisationId, input.destinationRef)))
    throw new OperationError('INVALID_INPUT');
  await supersedeOrganisationBankNameReviewIn(tx, input);
  await tx
    .update(payoutDestinations)
    .set({ nameCheck: 'review' })
    .where(currentBanksOf(input.organisationId));
  const reviewId = newId();
  const issue = await openIssue(tx, {
    kind: 'giving_bank_name',
    subject: { organisationId: input.organisationId },
    dedupeKey: `giving_bank_name.${input.organisationId}.${reviewId}`,
    note: `Bank account name and registered name need a staff decision (${outcome}).`,
    now: input.now,
  });
  await tx.insert(collectBankNameReviews).values({
    id: reviewId,
    organisationId: input.organisationId,
    issueId: issue.id,
    destinationReference: input.destinationRef,
    source: 'add',
    outcome,
    legalNameDigest: registeredNameDigest(input.registeredName),
    bankNameSealed: sealBankName(input.sealing, input.bankAccountName),
    createdAt: input.now,
  });
  return { reviewId };
}

/** An organisation's open review and its owner, read under the organisation's lock. Null when it is not an open organisation review. */
async function lockedReview(tx: Tx, reviewId: string) {
  if (!UUID.test(reviewId)) return null;
  const [probe] = await tx
    .select({ organisationId: collectBankNameReviews.organisationId })
    .from(collectBankNameReviews)
    .where(eq(collectBankNameReviews.id, reviewId));
  if (!probe?.organisationId) return null;
  const organisationId = probe.organisationId;
  await lockOrganisation(tx, organisationId);
  const [review] = await tx
    .select()
    .from(collectBankNameReviews)
    .where(eq(collectBankNameReviews.id, reviewId));
  if (!review) return null;
  const [owner] = await tx
    .select({ userId: givingAdmins.userId })
    .from(givingAdmins)
    .where(
      and(
        eq(givingAdmins.organisationId, organisationId),
        eq(givingAdmins.role, 'owner'),
        isNull(givingAdmins.removedAt),
      ),
    );
  return { review, organisationId, ownerId: owner?.userId ?? null };
}

const REFUSED = (reason: string) =>
  new OperationError('COLLECT_ACTION_REFUSED', reason);

/** Whether the bank a review is about is still one of the organisation's current rows. */
async function bankStillCurrent(
  tx: Tx,
  organisationId: string,
  destinationReference: string,
): Promise<boolean> {
  const [row] = await tx
    .select({ id: payoutDestinations.id })
    .from(payoutDestinations)
    .where(
      and(
        currentBanksOf(organisationId),
        eq(payoutDestinations.destinationReference, destinationReference),
      ),
    )
    .limit(1);
  return Boolean(row);
}

/** Closes the review as decided (its sealed name is wiped: the table's CHECK insists), resolves its issue, and writes the organisation's own trail. */
async function decide(
  tx: Tx,
  input: {
    review: { id: string; issueId: string };
    organisationId: string;
    status: 'approved' | 'refused';
    staffUserId: string;
    reason: string;
    now: Date;
  },
): Promise<void> {
  await tx
    .update(collectBankNameReviews)
    .set({
      status: input.status,
      bankNameSealed: null,
      decidedBy: input.staffUserId,
      decidedAt: input.now,
    })
    .where(
      and(
        eq(collectBankNameReviews.id, input.review.id),
        eq(collectBankNameReviews.status, 'open'),
      ),
    );
  await markResolved(tx, {
    issueId: input.review.issueId,
    resolvedBy: input.staffUserId,
    staffUserId: input.staffUserId,
    reason: input.reason,
    now: input.now,
  });
  // A null actor is TipMe staff; who decided is in the staff audit (the issue's resolution) and on the review.
  await recordGivingAudit(tx, {
    organisationId: input.organisationId,
    actorUserId: null,
    action: 'giving.bank_review_decided',
    subjectId: input.review.id,
    now: input.now,
  });
}

/** The owner's in-app notice of the decision, once per review. */
async function tellOwner(
  tx: Tx,
  input: {
    ownerId: string | null;
    kind: 'giving_bank_approved' | 'giving_bank_refused';
    organisationId: string;
    reviewId: string;
    now: Date;
  },
): Promise<void> {
  if (!input.ownerId) return;
  const [org] = await tx
    .select({ name: givingOrganisations.name })
    .from(givingOrganisations)
    .where(eq(givingOrganisations.id, input.organisationId));
  const words =
    GIVING_SETTLEMENT_COPY.bankNotices[
      input.kind === 'giving_bank_approved' ? 'approved' : 'refused'
    ];
  const notice = { title: words.title(org?.name ?? ''), body: words.body };
  const key = `${input.kind}.${input.reviewId}`;
  await tx
    .insert(notifications)
    .values({
      id: idFromKey(key),
      userId: input.ownerId,
      kind: input.kind,
      givingOrganisationId: input.organisationId,
      ...notice,
      createdAt: input.now,
    })
    .onConflictDoNothing();
  if (input.kind === 'giving_bank_refused')
    await alertAccountProblem(tx, {
      userId: input.ownerId,
      key,
      notice,
      href: `/dashboard/giving/settlement?org=${input.organisationId}`,
    });
}

/**
 * Staff approve a bank whose name only partly matches the registered name, as the serious action
 * `giving_bank_name.approve` runs it, in its transaction. COLLECT_ACTION_REFUSED unless the review is
 * an open organisation's, its bank is still the current one and the registered name is the one it was
 * checked against. The organisation's current banks go from `review` to `approved`; the owner is
 * told once. A page's review is never touched.
 */
export async function approveOrganisationBankNameReview(
  tx: Tx,
  input: { reviewId: string; staffUserId: string; reason: string; now: Date },
): Promise<void> {
  const found = await lockedReview(tx, input.reviewId);
  if (!found) throw REFUSED('no_review');
  const { review, organisationId, ownerId } = found;
  if (review.status !== 'open') throw REFUSED('not_open');
  if (
    !(await bankStillCurrent(tx, organisationId, review.destinationReference))
  )
    throw REFUSED('bank_changed');
  // The approved name, the one the bank was saved against (a newer submission waiting for its check
  // changes nothing until TipMe approves it).
  const registered = await registeredNameOf(tx, organisationId);
  if (
    !registered ||
    registeredNameDigest(registered) !== review.legalNameDigest
  )
    throw REFUSED('name_changed');
  await tx
    .update(payoutDestinations)
    .set({ nameCheck: 'approved' })
    .where(
      and(
        currentBanksOf(organisationId),
        eq(payoutDestinations.nameCheck, 'review'),
      ),
    );
  await decide(tx, { ...input, review, organisationId, status: 'approved' });
  await tellOwner(tx, {
    ownerId,
    kind: 'giving_bank_approved',
    organisationId,
    reviewId: review.id,
    now: input.now,
  });
}

/**
 * Staff refuse the bank (one person, with a reason): the organisation's current banks become
 * `rejected` and replaced (ruling R5; `name_check` stays as it is), so the owner adds one in the
 * registered name, and the owner is told once. COLLECT_ACTION_REFUSED unless the review is an open
 * organisation's with its bank still current. A page's review is never touched.
 */
export function refuseOrganisationBankNameReview(
  db: Database,
  input: { reviewId: string; staffUserId: string; reason: string; now?: Date },
): Promise<void> {
  const now = input.now ?? new Date();
  return guarded(() =>
    db.transaction(async (tx) => {
      const found = await lockedReview(tx, input.reviewId);
      if (!found) throw REFUSED('no_review');
      const { review, organisationId, ownerId } = found;
      if (review.status !== 'open') throw REFUSED('not_open');
      if (
        !(await bankStillCurrent(
          tx,
          organisationId,
          review.destinationReference,
        ))
      )
        throw REFUSED('bank_changed');
      await tx
        .update(payoutDestinations)
        .set({ status: 'rejected', ...replacedBankRow(now) })
        .where(currentBanksOf(organisationId));
      await decide(tx, {
        review,
        organisationId,
        status: 'refused',
        staffUserId: input.staffUserId,
        reason: input.reason,
        now,
      });
      await tellOwner(tx, {
        ownerId,
        kind: 'giving_bank_refused',
        organisationId,
        reviewId: review.id,
        now,
      });
      // Staff's own trail, as a page's refusal (`collect_bank_name.refused`) writes: ids only, never
      // a name, a number or the staff member's words (those are the issue's resolution reason).
      await recordAudit(tx, {
        staffUserId: input.staffUserId,
        action: 'giving_bank_name.refused',
        permission: 'bank_names.review',
        subjectType: 'giving_organisation',
        subjectId: organisationId,
        reason: JSON.stringify({ reviewId: review.id, organisationId }),
        now,
      });
    }),
  );
}

/** What an approval is pinned on: the review's state and the bank it is about; null when it is not an organisation's review. */
export async function organisationBankNameReviewStamp(
  tx: Database | Tx,
  reviewId: string,
): Promise<{ status: string; destinationRef: string } | null> {
  if (!UUID.test(reviewId)) return null;
  const [row] = await tx
    .select({
      status: collectBankNameReviews.status,
      destinationRef: collectBankNameReviews.destinationReference,
    })
    .from(collectBankNameReviews)
    .where(
      and(
        eq(collectBankNameReviews.id, reviewId),
        sql`${collectBankNameReviews.organisationId} IS NOT NULL`,
      ),
    );
  return row ?? null;
}

/** The organisation a review is about, for the serious action's subjects and words. Null when it is not an organisation's. */
export async function organisationBankNameReviewOrganisation(
  db: Database | Tx,
  reviewId: string,
): Promise<string | null> {
  if (!UUID.test(reviewId)) return null;
  const [row] = await db
    .select({ organisationId: collectBankNameReviews.organisationId })
    .from(collectBankNameReviews)
    .where(eq(collectBankNameReviews.id, reviewId));
  return row?.organisationId ?? null;
}
