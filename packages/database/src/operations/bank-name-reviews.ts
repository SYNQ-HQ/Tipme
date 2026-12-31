import { hkdfSync } from 'node:crypto';
import {
  bachsEnvironment,
  COLLECT_BANK_NAME_NOTICES,
  recordedProviderName,
  type OpsCollectBankName,
  type OpsCollectBankNameBusiness,
  type OpsCollectBankNameOrganisation,
  type OpsCollectBankNamePage,
} from '@tipme/contracts';
import { compareBankName, nameWords } from '@tipme/domain';
import {
  and,
  asc,
  eq,
  inArray,
  isNull,
  ne,
  notExists,
  or,
  sql,
} from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import {
  businesses,
  collectBankNameReviews,
  givingOrganisations,
  givingVerifications,
  issues,
  notifications,
  payoutDestinations,
  profiles,
  withdrawalHolds,
} from '../schema.js';
import { mailOwner } from './account-mail.js';
import { replacedBankRow } from './bank-rows.js';
import { recordAudit } from './audit.js';
import { idFromKey } from './collect-guards.js';
import {
  collectAccountReference,
  legalNameDigest,
  onCollectPath,
  parseLegalName,
} from './collect-verification.js';
import { guarded, OperationError } from './errors.js';
import { newId } from './ids.js';
import { markResolved, openIssue } from './issues.js';
import type { MailSealing } from './mail-queue.js';
import {
  errorName,
  isRateLimited,
  PAYOUT_SWEEP_MAX_RATE_LIMITED_IN_A_ROW,
} from './payout-destinations.js';
import { holdWithdrawals } from './payouts.js';
import { alertAccountProblem } from './phone-alerts.js';
import { openSecret, sealSecret } from './secret-box.js';

// TipMe's own bank-name check on You collect (spec 2026-12-09 §3.3): a bank whose account name only
// partly matches the typed legal name waits for staff. The bank's name is kept sealed, and only
// until the review is decided or superseded (the table's CHECK wipes it then).

const bankNameKey = (sealing: MailSealing) =>
  Buffer.from(hkdfSync('sha256', sealing.key, '', 'collect-bank-name', 32));

/** Seals the bank's account name for a review; its own key, derived from the sealing key. */
export function sealBankName(sealing: MailSealing, name: string): string {
  return sealSecret(bankNameKey(sealing), name);
}

/** Opens a sealed bank account name. Throws if the key is wrong or the text was altered. */
export function openBankName(sealing: MailSealing, sealed: string): string {
  return openSecret(bankNameKey(sealing), sealed);
}

const openReviewOf = (profileId: string) =>
  and(
    eq(collectBankNameReviews.profileId, profileId),
    eq(collectBankNameReviews.status, 'open'),
  );

/** Whether the profile has a bank-name review waiting for staff. */
export async function bankNameReviewOpen(
  tx: Pick<Tx, 'select'>,
  profileId: string,
): Promise<boolean> {
  const [open] = await tx
    .select({ id: collectBankNameReviews.id })
    .from(collectBankNameReviews)
    .where(openReviewOf(profileId))
    .limit(1);
  return Boolean(open);
}

/**
 * Closes the profile's open review, if any, because a newer bank save (or an account reset) made it
 * moot (BC-14): the review becomes `superseded` with the bank's name wiped, its issue is resolved by
 * the system, and its `bank_name` hold is released. Run under the profile lock. True when one closed.
 *
 * A bank save brings its own check, so it closes whatever review is open. A reset passes the
 * destination references it replaced: the review closes only when its bank is one of them, or is no
 * longer current. A reset that archives another provider's bank leaves it, and its hold, alone.
 */
export async function supersedeBankNameReviewIn(
  tx: Tx,
  input: {
    profileId: string;
    now: Date;
    replacedReferences?: readonly string[];
    reason?: string;
  },
): Promise<boolean> {
  const aboutReplacedBank = input.replacedReferences
    ? or(
        inArray(
          collectBankNameReviews.destinationReference,
          input.replacedReferences as string[],
        ),
        notExists(
          tx
            .select({ one: sql`1` })
            .from(payoutDestinations)
            .where(
              and(
                eq(payoutDestinations.profileId, input.profileId),
                eq(
                  payoutDestinations.destinationReference,
                  collectBankNameReviews.destinationReference,
                ),
                isNull(payoutDestinations.replacedAt),
              ),
            ),
        ),
      )
    : undefined;
  const [review] = await tx
    .update(collectBankNameReviews)
    .set({ status: 'superseded', bankNameSealed: null, decidedAt: input.now })
    .where(and(openReviewOf(input.profileId), aboutReplacedBank))
    .returning({ issueId: collectBankNameReviews.issueId });
  if (!review) return false;
  await markResolved(tx, {
    issueId: review.issueId,
    resolvedBy: 'system',
    staffUserId: null,
    reason:
      input.reason ??
      'A newer bank save replaced the bank this review was about.',
    now: input.now,
  });
  await releaseBankNameHold(tx, { issueId: review.issueId, staffUserId: null });
  return true;
}

/** Releases the `bank_name` hold a review's issue placed, if it is still on. */
async function releaseBankNameHold(
  tx: Tx,
  input: { issueId: string; staffUserId: string | null },
): Promise<void> {
  // The database's clock, as every hold release sets it: the payout start job compares it with a
  // request's time and a staff Resume.
  await tx
    .update(withdrawalHolds)
    .set({
      releasedAt: sql`clock_timestamp()`,
      releasedBy: input.staffUserId,
    })
    .where(
      and(
        eq(withdrawalHolds.issueId, input.issueId),
        eq(withdrawalHolds.reason, 'bank_name'),
        isNull(withdrawalHolds.releasedAt),
      ),
    );
}

/**
 * Opens a bank-name review for staff (spec §3.3), in the caller's transaction and under the profile
 * row lock it already holds (`setPayoutDestination` takes it; the backfill must take it too): any
 * open review is superseded, every current bank row of the profile waits on the review, an issue
 * and a `bank_name` withdrawal hold are opened, and the opening is audited with ids and words only.
 * A rejected row stays rejected (the partner's refusal is permanent); it is marked for review too.
 */
export async function openBankNameReviewIn(
  tx: Tx,
  input: {
    profileId: string;
    destinationRef: string;
    source: 'add' | 'backfill';
    outcome: 'partial' | 'none' | 'unavailable';
    legalNameDigest: string;
    sealedBankName: string | null;
    now: Date;
  },
): Promise<{ reviewId: string; issueId: string }> {
  await supersedeBankNameReviewIn(tx, input);
  await tx
    .update(payoutDestinations)
    .set({
      nameCheck: 'review',
      status: sql`CASE WHEN ${payoutDestinations.status} = 'rejected' THEN 'rejected' ELSE 'pending_review' END`,
    })
    .where(
      and(
        eq(payoutDestinations.profileId, input.profileId),
        isNull(payoutDestinations.replacedAt),
      ),
    );
  const reviewId = newId();
  const key = `collect_bank_name.${input.profileId}.${input.destinationRef}`;
  const issueInput = {
    kind: 'collect_bank_name' as const,
    subject: { profileId: input.profileId },
    note: `Bank account name and legal name need a staff decision (${input.source}, ${input.outcome}).`,
    now: input.now,
  };
  let issue = await openIssue(tx, { ...issueInput, dedupeKey: key });
  // Issues are never reopened: the same account reviewed again after its earlier review closed
  // (superseded or decided) gets an issue of its own, or the hold below would join a closed one
  // and never be placed.
  if (!issue.opened && !(await issueIsOpen(tx, issue.id)))
    issue = await openIssue(tx, {
      ...issueInput,
      dedupeKey: `${key}.${reviewId}`,
    });
  await tx.insert(collectBankNameReviews).values({
    id: reviewId,
    profileId: input.profileId,
    issueId: issue.id,
    destinationReference: input.destinationRef,
    source: input.source,
    outcome: input.outcome,
    legalNameDigest: input.legalNameDigest,
    bankNameSealed: input.sealedBankName,
    createdAt: input.now,
  });
  await holdWithdrawals(tx, {
    profileId: input.profileId,
    reason: 'bank_name',
    issueId: issue.id,
  });
  await recordAudit(tx, {
    staffUserId: null,
    action: 'collect_bank_name.review_opened',
    subjectType: 'profile',
    subjectId: input.profileId,
    reason: JSON.stringify({ source: input.source, outcome: input.outcome }),
    now: input.now,
  });
  return { reviewId, issueId: issue.id };
}

async function issueIsOpen(tx: Tx, issueId: string): Promise<boolean> {
  const [row] = await tx
    .select({ status: issues.status })
    .from(issues)
    .where(eq(issues.id, issueId));
  return row?.status === 'open';
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * A review and its page, read under the page's row lock: the lock a bank save takes, so a decision
 * and a re-add take turns, and the review is read again once it is held. Null when there is none.
 */
async function lockedReview(tx: Tx, reviewId: string) {
  const profileId = await bankNameReviewProfile(tx, reviewId);
  if (!profileId) return null;
  const [profile] = await tx
    .select({
      userId: profiles.userId,
      displayName: profiles.displayName,
      legalName: profiles.collectLegalName,
      verifiedAt: profiles.collectVerifiedAt,
    })
    .from(profiles)
    .where(eq(profiles.id, profileId))
    .for('update');
  const [review] = await tx
    .select()
    .from(collectBankNameReviews)
    .where(eq(collectBankNameReviews.id, reviewId));
  if (!profile || !review) return null;
  // An organisation's review has no page: it is decided in giving-settlement-reviews.ts.
  if (review.profileId === null) return null;
  return { profile, review: { ...review, profileId: review.profileId } };
}

/** What an approval is pinned on: the review's state and the bank it is about. */
export async function bankNameReviewStamp(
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
    .where(eq(collectBankNameReviews.id, reviewId));
  return row ?? null;
}

/** The page a review is about, for the serious action's subjects and words. Null when unknown. */
export async function bankNameReviewProfile(
  db: Database | Tx,
  reviewId: string,
): Promise<string | null> {
  if (!UUID.test(reviewId)) return null;
  const [row] = await db
    .select({ profileId: collectBankNameReviews.profileId })
    .from(collectBankNameReviews)
    .where(eq(collectBankNameReviews.id, reviewId));
  return row?.profileId ?? null;
}

/**
 * Whether the bank a review is about is still one of the page's current rows. A decision on a bank
 * that is gone (re-added, or replaced by an account reset) would act on the wrong thing.
 */
async function bankStillCurrent(
  tx: Tx,
  review: { profileId: string; destinationReference: string },
): Promise<boolean> {
  const [current] = await tx
    .select({ id: payoutDestinations.id })
    .from(payoutDestinations)
    .where(
      and(
        eq(payoutDestinations.profileId, review.profileId),
        eq(
          payoutDestinations.destinationReference,
          review.destinationReference,
        ),
        isNull(payoutDestinations.replacedAt),
      ),
    )
    .limit(1);
  return Boolean(current);
}

/** Closes an open review as decided: its bank name is wiped (the table's CHECK insists). */
async function decide(
  tx: Tx,
  input: {
    reviewId: string;
    status: 'approved' | 'refused';
    staffUserId: string;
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
        eq(collectBankNameReviews.id, input.reviewId),
        eq(collectBankNameReviews.status, 'open'),
      ),
    );
}

/** The person's in-app notice of a review or its decision, once per review. */
async function tellPersonOnce(
  tx: Tx,
  input: {
    userId: string;
    kind:
      'collect_bank_review' | 'collect_bank_approved' | 'collect_bank_refused';
    notice: { title: string; body: string };
    reviewId: string;
    now: Date;
  },
): Promise<void> {
  await tx
    .insert(notifications)
    .values({
      id: idFromKey(`${input.kind}.${input.reviewId}`),
      userId: input.userId,
      kind: input.kind,
      title: input.notice.title,
      body: input.notice.body,
      createdAt: input.now,
    })
    .onConflictDoNothing();
  // A check under way or passed asks nothing of them, so the phone stays quiet.
  if (input.kind === 'collect_bank_refused')
    await alertAccountProblem(tx, {
      userId: input.userId,
      key: `${input.kind}.${input.reviewId}`,
      notice: input.notice,
      href: '/dashboard/withdraw',
    });
}

/** The greeting a mail about the page uses. */
const firstNameOf = (displayName: string) =>
  displayName.split(/\s+/)[0] || displayName || 'there';

/**
 * Staff approve a bank whose name only partly matches the legal name (spec §3.4), as the serious
 * action `collect_bank_name.approve` runs it, in its transaction. Refused unless the review is still
 * open, its bank is still the page's current one and the legal name is the one it was checked
 * against. The bank rows become `approved` but keep the partner's `pending_review`: the next status
 * read moves them to the partner's own answer, so a partner refusal still refuses. The issue gets
 * fixed words; the staff reason is in the serious action's own audit.
 */
export async function approveBankNameReview(
  tx: Tx,
  input: { reviewId: string; staffUserId: string; reason: string; now: Date },
): Promise<void> {
  const found = await lockedReview(tx, input.reviewId);
  if (!found) throw new OperationError('COLLECT_ACTION_REFUSED', 'no_review');
  const { profile, review } = found;
  if (review.status !== 'open')
    throw new OperationError('COLLECT_ACTION_REFUSED', 'not_open');
  if (!(await bankStillCurrent(tx, review)))
    throw new OperationError('COLLECT_ACTION_REFUSED', 'bank_changed');
  const legalName = parseLegalName(profile.legalName);
  if (!legalName || legalNameDigest(legalName) !== review.legalNameDigest)
    throw new OperationError('COLLECT_ACTION_REFUSED', 'name_changed');

  await tx
    .update(payoutDestinations)
    .set({ nameCheck: 'approved' })
    .where(
      and(
        eq(payoutDestinations.profileId, review.profileId),
        isNull(payoutDestinations.replacedAt),
      ),
    );
  await decide(tx, { ...input, status: 'approved' });
  await markResolved(tx, {
    issueId: review.issueId,
    resolvedBy: input.staffUserId,
    staffUserId: input.staffUserId,
    reason: 'Approved by staff.',
    now: input.now,
  });
  await releaseBankNameHold(tx, {
    issueId: review.issueId,
    staffUserId: input.staffUserId,
  });
  if (profile.userId)
    await tellPersonOnce(tx, {
      userId: profile.userId,
      kind: 'collect_bank_approved',
      notice: COLLECT_BANK_NAME_NOTICES.approved,
      reviewId: review.id,
      now: input.now,
    });
}

/**
 * Staff refuse a bank whose name only partly matches the legal name (spec §3.4): one person, in one
 * transaction under the page's row lock. Every current bank row is rejected and replaced, so the
 * person adds one in their name; before verification the typed legal name is cleared, as a partner
 * refusal clears it, and after it the name stays locked. The person is told in the app and by
 * email. False when the review is no longer open (decided, or a re-add superseded it) or its bank is
 * no longer current.
 */
export function refuseBankNameReview(
  db: Database,
  input: {
    reviewId: string;
    staffUserId: string;
    reason: string;
    sealing?: MailSealing | undefined;
    now: Date;
  },
): Promise<boolean> {
  return guarded(() =>
    db.transaction(async (tx) => {
      const found = await lockedReview(tx, input.reviewId);
      if (!found || found.review.status !== 'open') return false;
      const { profile, review } = found;
      // An account reset replaces the bank and leaves the review: nothing left to refuse or tell.
      if (!(await bankStillCurrent(tx, review))) return false;

      await tx
        .update(payoutDestinations)
        .set({ status: 'rejected', ...replacedBankRow(input.now) })
        .where(
          and(
            eq(payoutDestinations.profileId, review.profileId),
            isNull(payoutDestinations.replacedAt),
          ),
        );
      if (!profile.verifiedAt)
        await tx
          .update(profiles)
          .set({ collectLegalName: null })
          .where(eq(profiles.id, review.profileId));
      await decide(tx, { ...input, status: 'refused' });
      await markResolved(tx, {
        issueId: review.issueId,
        resolvedBy: input.staffUserId,
        staffUserId: input.staffUserId,
        reason: input.reason,
        now: input.now,
      });
      await releaseBankNameHold(tx, {
        issueId: review.issueId,
        staffUserId: input.staffUserId,
      });
      if (profile.userId)
        await tellPersonOnce(tx, {
          userId: profile.userId,
          kind: 'collect_bank_refused',
          notice: COLLECT_BANK_NAME_NOTICES.refused,
          reviewId: review.id,
          now: input.now,
        });
      if (input.sealing)
        await mailOwner(tx, input.sealing, {
          profileId: review.profileId,
          type: 'collect_bank_refused',
          data: { firstName: firstNameOf(profile.displayName) },
          dedupeKey: `collect_bank_refused.${review.id}`,
          now: input.now,
        });
      // Ids only: never a name, a number or the staff member's words. Those go to the audit log as the
      // `issue.resolved` row's reason (markResolved), which is why the screen warns against names there.
      await recordAudit(tx, {
        staffUserId: input.staffUserId,
        action: 'collect_bank_name.refused',
        permission: 'bank_names.review',
        subjectType: 'profile',
        subjectId: review.profileId,
        reason: JSON.stringify({
          reviewId: review.id,
          profileId: review.profileId,
        }),
        now: input.now,
      });
      return true;
    }),
  );
}

/** How many reviews the staff queue shows at once, oldest first, as the other ops lists cap theirs. */
export const BANK_NAME_QUEUE_LIMIT = 200;

/**
 * The open reviews for staff, oldest first (spec §3.3): the bank's account name beside the typed legal
 * name, which is why this list exists. A person's page, an organisation and a business share the
 * queue, each row with its `kind`. The sealed name is opened here and goes nowhere else. A review
 * whose bank is gone (an account reset) is skipped: nothing is left to decide.
 */
export function bankNameReviewsForStaff(
  db: Database,
  input: { sealing: MailSealing; limit?: number },
): Promise<OpsCollectBankName[]> {
  return guarded(async () => {
    const limit = input.limit ?? BANK_NAME_QUEUE_LIMIT;
    const [pages, organisations, fromBusinesses] = await Promise.all([
      pageBankNameRows(db, input.sealing, limit),
      organisationBankNameRows(db, input.sealing, limit),
      businessBankNameRows(db, input.sealing, limit),
    ]);
    return [...pages, ...organisations, ...fromBusinesses]
      .sort(
        (a, b) =>
          a.openedAt.localeCompare(b.openedAt) ||
          a.reviewId.localeCompare(b.reviewId),
      )
      .slice(0, limit);
  });
}

async function pageBankNameRows(
  db: Database,
  sealing: MailSealing,
  limit: number,
): Promise<OpsCollectBankNamePage[]> {
  const rows = await db
    .select({
      reviewId: collectBankNameReviews.id,
      profileId: profiles.id,
      handle: profiles.handle,
      legalName: profiles.collectLegalName,
      sealed: collectBankNameReviews.bankNameSealed,
      bankName: payoutDestinations.bankName,
      last4: payoutDestinations.accountLast4,
      source: collectBankNameReviews.source,
      outcome: collectBankNameReviews.outcome,
      openedAt: collectBankNameReviews.createdAt,
      withdrawalsHeld: sql<boolean>`EXISTS (
          SELECT 1 FROM withdrawal_holds h
           WHERE h.issue_id = ${collectBankNameReviews.issueId}
             AND h.reason = 'bank_name' AND h.released_at IS NULL)`,
    })
    .from(collectBankNameReviews)
    .innerJoin(profiles, eq(profiles.id, collectBankNameReviews.profileId))
    .innerJoin(
      payoutDestinations,
      and(
        eq(payoutDestinations.profileId, collectBankNameReviews.profileId),
        eq(
          payoutDestinations.destinationReference,
          collectBankNameReviews.destinationReference,
        ),
        isNull(payoutDestinations.replacedAt),
      ),
    )
    .where(eq(collectBankNameReviews.status, 'open'))
    .orderBy(
      asc(collectBankNameReviews.createdAt),
      asc(collectBankNameReviews.id),
    )
    .limit(limit);
  return rows.map((row) => ({
    kind: 'page' as const,
    reviewId: row.reviewId,
    profileId: row.profileId,
    handle: row.handle,
    legalName: parseLegalName(row.legalName),
    bankAccountName: row.sealed ? openBankName(sealing, row.sealed) : null,
    bankName: row.bankName,
    last4: row.last4,
    source: row.source as 'add' | 'backfill',
    outcome: row.outcome as 'partial' | 'none' | 'unavailable',
    openedAt: row.openedAt.toISOString(),
    withdrawalsHeld: row.withdrawalsHeld,
  }));
}

/** An organisation's open reviews: its approved registered name, beside the bank's name. */
async function organisationBankNameRows(
  db: Database,
  sealing: MailSealing,
  limit: number,
): Promise<OpsCollectBankNameOrganisation[]> {
  const rows = await db
    .select({
      reviewId: collectBankNameReviews.id,
      organisationId: givingOrganisations.id,
      organisationName: givingOrganisations.name,
      // The approved name, as registeredNameOf reads it: the one the bank was checked against,
      // never a submission still waiting for its check.
      registeredName: sql<
        string | null
      >`(SELECT v.registered_name FROM ${givingVerifications} v
           WHERE v.organisation_id = ${givingOrganisations.id} AND v.state = 'approved'
           ORDER BY v.decided_at DESC NULLS LAST
           LIMIT 1)`,
      sealed: collectBankNameReviews.bankNameSealed,
      bankName: payoutDestinations.bankName,
      last4: payoutDestinations.accountLast4,
      outcome: collectBankNameReviews.outcome,
      openedAt: collectBankNameReviews.createdAt,
      nameCheck: payoutDestinations.nameCheck,
    })
    .from(collectBankNameReviews)
    .innerJoin(
      givingOrganisations,
      eq(givingOrganisations.id, collectBankNameReviews.organisationId),
    )
    .innerJoin(
      payoutDestinations,
      and(
        eq(
          payoutDestinations.organisationId,
          collectBankNameReviews.organisationId,
        ),
        eq(
          payoutDestinations.destinationReference,
          collectBankNameReviews.destinationReference,
        ),
        isNull(payoutDestinations.replacedAt),
      ),
    )
    .where(eq(collectBankNameReviews.status, 'open'))
    .orderBy(
      asc(collectBankNameReviews.createdAt),
      asc(collectBankNameReviews.id),
    )
    .limit(limit);
  return rows.map((row) => ({
    kind: 'organisation' as const,
    reviewId: row.reviewId,
    organisationId: row.organisationId,
    organisationName: row.organisationName,
    registeredName: row.registeredName?.trim() ? row.registeredName : null,
    bankAccountName: row.sealed ? openBankName(sealing, row.sealed) : null,
    bankName: row.bankName,
    last4: row.last4,
    outcome: row.outcome as 'partial' | 'none' | 'unavailable',
    openedAt: row.openedAt.toISOString(),
    withdrawalsHeld: row.nameCheck === 'review',
  }));
}

/** A business's open reviews: the name it trades under, beside the bank's name. */
async function businessBankNameRows(
  db: Database,
  sealing: MailSealing,
  limit: number,
): Promise<OpsCollectBankNameBusiness[]> {
  const rows = await db
    .select({
      reviewId: collectBankNameReviews.id,
      businessId: businesses.id,
      businessName: businesses.name,
      sealed: collectBankNameReviews.bankNameSealed,
      bankName: payoutDestinations.bankName,
      last4: payoutDestinations.accountLast4,
      outcome: collectBankNameReviews.outcome,
      openedAt: collectBankNameReviews.createdAt,
      nameCheck: payoutDestinations.nameCheck,
    })
    .from(collectBankNameReviews)
    .innerJoin(businesses, eq(businesses.id, collectBankNameReviews.businessId))
    .innerJoin(
      payoutDestinations,
      and(
        eq(payoutDestinations.businessId, collectBankNameReviews.businessId),
        eq(
          payoutDestinations.destinationReference,
          collectBankNameReviews.destinationReference,
        ),
        isNull(payoutDestinations.replacedAt),
      ),
    )
    .where(eq(collectBankNameReviews.status, 'open'))
    .orderBy(
      asc(collectBankNameReviews.createdAt),
      asc(collectBankNameReviews.id),
    )
    .limit(limit);
  return rows.map((row) => ({
    kind: 'business' as const,
    reviewId: row.reviewId,
    businessId: row.businessId,
    businessName: row.businessName,
    bankAccountName: row.sealed ? openBankName(sealing, row.sealed) : null,
    bankName: row.bankName,
    last4: row.last4,
    outcome: row.outcome as 'partial' | 'none' | 'unavailable',
    openedAt: row.openedAt.toISOString(),
    withdrawalsHeld: row.nameCheck === 'review',
  }));
}

/**
 * Partner reads per run of the one-off check of existing banks (spec BC-12). They use the provider
 * key real payouts use, so a backlog is spread over many 15-minute runs.
 */
export const BANK_NAME_BACKFILL_MAX_READS = 50;
/** Failed reads of one bank, over as many runs, before it goes to staff as `unavailable` (BC-12). */
export const BANK_NAME_BACKFILL_MAX_TRIES = 5;

/** What the one-off check asks of the partner; structural, as in ADR-0004. */
export interface BankNameBackfillProvider {
  name: string;
  payoutDestinationDetails(
    accountRef: string,
    destinationRef: string,
  ): Promise<{
    status: 'usable' | 'pending_review' | 'rejected';
    accountName: string | null;
    accountNumber: string | null;
  }>;
  resolveBankAccount(input: {
    accountNumber: string;
    bankCode: string;
  }): Promise<{ accountName: string } | null>;
}

type BackfillOutcome = 'match' | 'partial' | 'none' | 'unavailable';

/** Words and counts only (BC-10): never a name, a number, its last four or a profile id. */
export type BankNameBackfillLog = (entry: {
  event: string;
  source: 'backfill';
  outcome?: BackfillOutcome | 'read_failed';
  error?: string;
  checked?: number;
  matched?: number;
  review?: number;
  failed?: number;
  left?: number;
}) => void;

/**
 * Current bank rows of You collect pages, on this provider, that TipMe has not checked yet. A bank
 * the partner refused is not one: its refusal is permanent, and a review would hold the person over
 * a bank that can't be used anyway (the add path never reviews one either). Nor is a bank whose page
 * has no partner account reference for this provider: there is nothing to read it by, and it would
 * keep `left` above zero for ever. (The mock provider reads by profile id and needs no account.)
 */
const backfillCandidates = (
  provider: string,
  environment: 'sandbox' | 'live' | null,
) =>
  and(
    eq(payoutDestinations.provider, provider),
    isNull(payoutDestinations.replacedAt),
    isNull(payoutDestinations.nameCheck),
    ne(payoutDestinations.status, 'rejected'),
    eq(profiles.collectionMode, 'collect'),
    provider === 'mock' || !environment
      ? undefined
      : sql`EXISTS (SELECT 1 FROM payment_accounts pa
                     WHERE pa.profile_id = ${payoutDestinations.profileId}
                       AND pa.provider = ${provider}
                       AND pa.environment = ${environment}
                       AND pa.provider_account_reference IS NOT NULL)`,
  );

interface BackfillRow {
  id: string;
  profileId: string;
  destinationRef: string;
  bankCode: string;
  last4: string;
}

/** What the partner says of a bank: its account name, and whether the number is this row's. */
interface BankRead {
  name: string | null;
  sameAccount: boolean;
}

const usableName = (name: string | null): name is string =>
  name !== null && nameWords(name).length > 0;

/**
 * Reads the bank's account name from the partner, held in memory only. A number counts as known
 * only when it ends in four digits (a blank, or one masked past its tail, is absent); it is a
 * different account only when those four digits differ from the row's, and then its name is never
 * used. With a name, the name is checked. With no name but a full number, the bank is asked for that
 * number's name (spec §4). Everything else has nothing to check by: `empty`, a failed read, counted
 * and tried again, never a review on the spot (BC-12, R6, R13). That covers no name and no usable
 * number, and a lookup that answers nothing (the partner's name check being down). Throws when a read
 * fails.
 */
async function readBankName(
  provider: BankNameBackfillProvider,
  accountRef: string,
  row: BackfillRow,
): Promise<BankRead | 'empty'> {
  const details = await provider.payoutDestinationDetails(
    accountRef,
    row.destinationRef,
  );
  const number = details.accountNumber;
  const known = number !== null && /[0-9]{4}$/.test(number);
  if (known && number.slice(-4) !== row.last4)
    return { name: null, sameAccount: false };
  if (usableName(details.accountName))
    return { name: details.accountName, sameAccount: true };
  if (!known || !/^[0-9]+$/.test(number)) return 'empty';
  const resolved = await provider.resolveBankAccount({
    accountNumber: number,
    bankCode: row.bankCode,
  });
  if (!resolved || !usableName(resolved.accountName)) return 'empty';
  return { name: resolved.accountName, sameAccount: true };
}

/**
 * A page with no legal name stored can't be checked or approved, only refused by staff. Its review
 * is pinned on this digest, which no typed name has (the legal-name schema needs both parts).
 */
const NO_LEGAL_NAME_DIGEST = legalNameDigest({ first: '', last: '' });

/**
 * Records one bank's check under the page's row lock, the lock a bank save takes, and only while
 * the row is still current and unchecked: a re-add (or reset) while the partner was read decided
 * it already. `read` null is a failed read: one more try, and at the last a review.
 */
function recordBackfill(
  db: Database,
  input: {
    sealing: MailSealing;
    row: BackfillRow;
    read: BankRead | null;
    now: Date;
  },
): Promise<{
  result: 'matched' | 'review' | 'retry' | 'stale';
  outcome?: BackfillOutcome;
}> {
  const { row } = input;
  return guarded(() =>
    db.transaction(async (tx) => {
      const [profile] = await tx
        .select({
          userId: profiles.userId,
          displayName: profiles.displayName,
          mode: profiles.collectionMode,
          legalName: profiles.collectLegalName,
        })
        .from(profiles)
        .where(eq(profiles.id, row.profileId))
        .for('update');
      if (!profile || !onCollectPath(profile.mode, profile.legalName))
        return { result: 'stale' as const };
      const unchecked = and(
        eq(payoutDestinations.id, row.id),
        isNull(payoutDestinations.replacedAt),
        isNull(payoutDestinations.nameCheck),
      );
      const legal = parseLegalName(profile.legalName);
      let outcome: BackfillOutcome = 'unavailable';
      let sealedBankName: string | null = null;
      if (input.read === null) {
        const [tried] = await tx
          .update(payoutDestinations)
          .set({
            nameCheckTries: sql`${payoutDestinations.nameCheckTries} + 1`,
          })
          .where(unchecked)
          .returning({ tries: payoutDestinations.nameCheckTries });
        if (!tried) return { result: 'stale' as const };
        if (tried.tries < BANK_NAME_BACKFILL_MAX_TRIES)
          return { result: 'retry' as const };
      } else {
        const [current] = await tx
          .select({ id: payoutDestinations.id })
          .from(payoutDestinations)
          .where(unchecked);
        if (!current) return { result: 'stale' as const };
        const { name, sameAccount } = input.read;
        if (sameAccount && usableName(name) && legal) {
          outcome = compareBankName(legal, name);
          if (outcome !== 'match')
            sealedBankName = sealBankName(input.sealing, name);
        }
      }
      if (outcome === 'match') {
        // Every current row of the page: its other providers hold the same bank (BC-17).
        await tx
          .update(payoutDestinations)
          .set({ nameCheck: 'matched' })
          .where(
            and(
              eq(payoutDestinations.profileId, row.profileId),
              isNull(payoutDestinations.replacedAt),
              isNull(payoutDestinations.nameCheck),
            ),
          );
        return { result: 'matched' as const, outcome };
      }
      // Never refused here, whatever the outcome (spec §3.5): staff decide.
      const { reviewId } = await openBankNameReviewIn(tx, {
        profileId: row.profileId,
        destinationRef: row.destinationRef,
        source: 'backfill',
        outcome,
        legalNameDigest: legal ? legalNameDigest(legal) : NO_LEGAL_NAME_DIGEST,
        sealedBankName,
        now: input.now,
      });
      if (profile.userId)
        await tellPersonOnce(tx, {
          userId: profile.userId,
          kind: 'collect_bank_review',
          notice: COLLECT_BANK_NAME_NOTICES.review,
          reviewId,
          now: input.now,
        });
      await mailOwner(tx, input.sealing, {
        profileId: row.profileId,
        type: 'collect_bank_review',
        data: { firstName: firstNameOf(profile.displayName) },
        dedupeKey: `collect_bank_review.${reviewId}`,
        now: input.now,
      });
      return { result: 'review' as const, outcome };
    }),
  );
}

/**
 * The one-off check of You collect banks saved before TipMe checked names itself (spec §3.5, §4,
 * BC-12), run by the worker's payout-setup job while `bank_name_backfill` is on. Up to `maxReads`
 * unchecked banks, picked at random as the sweep picks, have their account name read from the
 * partner and compared with the legal name. A match is marked and nothing else changes; anything
 * else opens a staff review (never a refusal), pausing withdrawals, and tells the person. A failed
 * read, or an answer with nothing to check by, is tried again next run, and after five goes to staff
 * as `unavailable`; three such answers together end the run. A 429 says only that the key is at its
 * limit, so it never counts as a try, and three together end the run too.
 */
export async function checkExistingBankNames(
  db: Database,
  input: {
    provider: BankNameBackfillProvider;
    sealing: MailSealing;
    now: Date;
    maxReads?: number;
    log: BankNameBackfillLog;
  },
): Promise<{
  checked: number;
  matched: number;
  review: number;
  failed: number;
  left: number;
}> {
  const stored = recordedProviderName(input.provider.name);
  const environment = bachsEnvironment(input.provider.name);
  const totals = { checked: 0, matched: 0, review: 0, failed: 0 };
  const rows: BackfillRow[] = await guarded(() =>
    db
      .select({
        id: payoutDestinations.id,
        profileId: profiles.id,
        destinationRef: payoutDestinations.destinationReference,
        bankCode: payoutDestinations.bankCode,
        last4: payoutDestinations.accountLast4,
      })
      .from(payoutDestinations)
      .innerJoin(profiles, eq(profiles.id, payoutDestinations.profileId))
      .where(backfillCandidates(stored, environment))
      .orderBy(sql`random()`)
      .limit(input.maxReads ?? BANK_NAME_BACKFILL_MAX_READS),
  );
  let limitedInARow = 0;
  let emptyInARow = 0;
  for (const row of rows) {
    const accountRef = await collectAccountReference(db, {
      profileId: row.profileId,
      provider: stored,
      environment,
    });
    if (!accountRef) continue;
    totals.checked += 1;
    let read: BankRead | null = null;
    let limited = false;
    let empty = false;
    try {
      const answer = await readBankName(input.provider, accountRef, row);
      if (answer === 'empty') empty = true;
      else read = answer;
    } catch (error) {
      totals.failed += 1;
      limited = isRateLimited(error);
      input.log({
        event: 'collect_bank.name_check',
        outcome: 'read_failed',
        source: 'backfill',
        error: errorName(error),
      });
    }
    if (empty) {
      totals.failed += 1;
      input.log({
        event: 'collect_bank.name_check',
        outcome: 'read_failed',
        source: 'backfill',
        error: 'empty_answer',
      });
    }
    if (!limited) {
      const { result, outcome } = await recordBackfill(db, {
        sealing: input.sealing,
        row,
        read,
        now: input.now,
      });
      if (result === 'matched') totals.matched += 1;
      if (result === 'review') totals.review += 1;
      if (outcome)
        input.log({
          event: 'collect_bank.name_check',
          outcome,
          source: 'backfill',
        });
    }
    limitedInARow = limited ? limitedInARow + 1 : 0;
    emptyInARow = empty ? emptyInARow + 1 : 0;
    const stop =
      limitedInARow >= PAYOUT_SWEEP_MAX_RATE_LIMITED_IN_A_ROW
        ? 'rate_limited'
        : emptyInARow >= PAYOUT_SWEEP_MAX_RATE_LIMITED_IN_A_ROW
          ? 'empty_answers'
          : null;
    if (stop) {
      input.log({
        event: 'collect_bank.name_check_stopped',
        source: 'backfill',
        error: stop,
      });
      break;
    }
  }
  const [remaining] = await guarded(() =>
    db
      .select({ left: sql<number>`count(*)::int` })
      .from(payoutDestinations)
      .innerJoin(profiles, eq(profiles.id, payoutDestinations.profileId))
      .where(backfillCandidates(stored, environment)),
  );
  const result = { ...totals, left: remaining?.left ?? 0 };
  input.log({
    event: 'collect_bank.name_check_backfill',
    source: 'backfill',
    ...result,
  });
  return result;
}
