import { hkdfSync } from 'node:crypto';
import { and, eq, isNull, sql } from 'drizzle-orm';
import type { Tx } from '../client.js';
import {
  collectBankNameReviews,
  issues,
  payoutDestinations,
  withdrawalHolds,
} from '../schema.js';
import { recordAudit } from './audit.js';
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
  // The database's clock, as every hold release sets it: the payout start job compares it with a
  // request's time and a staff Resume.
  await tx
    .update(withdrawalHolds)
    .set({ releasedAt: sql`clock_timestamp()` })
    .where(
      and(
        eq(withdrawalHolds.issueId, review.issueId),
        eq(withdrawalHolds.reason, 'bank_name'),
        isNull(withdrawalHolds.releasedAt),
      ),
    );
  return true;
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
