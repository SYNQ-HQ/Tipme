import { hkdfSync } from 'node:crypto';
import {
  COLLECT_BANK_NAME_NOTICES,
  type OpsCollectBankName,
} from '@tipme/contracts';
import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import {
  collectBankNameReviews,
  issues,
  notifications,
  payoutDestinations,
  profiles,
  withdrawalHolds,
} from '../schema.js';
import { mailOwner } from './account-mail.js';
import { recordAudit } from './audit.js';
import { idFromKey } from './collect-guards.js';
import { legalNameDigest, parseLegalName } from './collect-verification.js';
import { guarded, OperationError } from './errors.js';
import { newId } from './ids.js';
import { markResolved, openIssue } from './issues.js';
import type { MailSealing } from './mail-queue.js';
import { holdWithdrawals } from './payouts.js';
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
 */
export async function supersedeBankNameReviewIn(
  tx: Tx,
  input: { profileId: string; now: Date },
): Promise<boolean> {
  const [review] = await tx
    .update(collectBankNameReviews)
    .set({ status: 'superseded', bankNameSealed: null, decidedAt: input.now })
    .where(openReviewOf(input.profileId))
    .returning({ issueId: collectBankNameReviews.issueId });
  if (!review) return false;
  await markResolved(tx, {
    issueId: review.issueId,
    resolvedBy: 'system',
    staffUserId: null,
    reason: 'A newer bank save replaced the bank this review was about.',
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
  return profile && review ? { profile, review } : null;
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

/** The person's in-app notice of a decision, once per review. */
async function tellDecision(
  tx: Tx,
  input: {
    userId: string;
    kind: 'collect_bank_approved' | 'collect_bank_refused';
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
}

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
    await tellDecision(tx, {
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
        .set({ status: 'rejected', replacedAt: input.now })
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
        await tellDecision(tx, {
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
          data: {
            firstName:
              profile.displayName.split(/\s+/)[0] ||
              profile.displayName ||
              'there',
          },
          dedupeKey: `collect_bank_refused.${review.id}`,
          now: input.now,
        });
      // Ids only: never a name, a number or the staff member's words (those are on the issue).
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

/**
 * The open reviews for staff, oldest first (spec §3.3): the bank's account name beside the typed legal
 * name, which is why this list exists. The sealed name is opened here and goes nowhere else. A review
 * whose bank is gone (an account reset) is skipped: nothing is left to decide.
 */
export function bankNameReviewsForStaff(
  db: Database,
  input: { sealing: MailSealing },
): Promise<OpsCollectBankName[]> {
  return guarded(async () => {
    const rows = await db
      .select({
        reviewId: collectBankNameReviews.id,
        profileId: collectBankNameReviews.profileId,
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
      );
    return rows.map((row) => ({
      reviewId: row.reviewId,
      profileId: row.profileId,
      handle: row.handle,
      legalName: parseLegalName(row.legalName),
      bankAccountName: row.sealed
        ? openBankName(input.sealing, row.sealed)
        : null,
      bankName: row.bankName,
      last4: row.last4,
      source: row.source as 'add' | 'backfill',
      outcome: row.outcome as 'partial' | 'none' | 'unavailable',
      openedAt: row.openedAt.toISOString(),
      withdrawalsHeld: row.withdrawalsHeld,
    }));
  });
}
