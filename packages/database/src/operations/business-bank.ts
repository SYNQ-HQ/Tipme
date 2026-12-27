import { BUSINESS_BANK_NOTICES } from '@tipme/contracts';
import { compareOrganisationBankName, nameWords } from '@tipme/domain';
import { and, eq, isNotNull, isNull, ne } from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import {
  businesses,
  collectBankNameReviews,
  notifications,
  payoutDestinations,
} from '../schema.js';
import { recordAudit } from './audit.js';
import { sealBankName } from './bank-name-reviews.js';
import { replacedBankRow } from './bank-rows.js';
import { businessManagerUsers } from './business-ops.js';
import { idFromKey } from './collect-guards.js';
import { guarded, OperationError } from './errors.js';
import { registeredNameDigest } from './giving-settlement-reviews.js';
import { newId } from './ids.js';
import { markResolved, openIssue } from './issues.js';
import type { MailSealing } from './mail-queue.js';
import {
  savePayoutDestinationIn,
  type PayoutDestinationStatus,
} from './payout-destinations.js';

// A business's bank (owner, 27 Dec 2026), protected as an organisation's is: the bank's own name for
// the account is compared with the business's name, and a bank that replaces another waits 24 hours.
// Unlike an organisation, a business gives TipMe no registered name, only the one it trades under, so
// a name with nothing in common goes to staff too: it may be its company's or its owner's.

/** A bank that replaces another waits this long from its save before withdrawals go to it. */
export const BUSINESS_BANK_CHANGE_HOLD_MS = 24 * 3_600_000;

/** The serious action that approves a business's bank-name review. */
export const BUSINESS_BANK_NAME_APPROVE_ACTION = 'business_bank_name.approve';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The business, locked: the lock a withdrawal, a bank save and a review decision all take. */
async function lockedName(tx: Tx, businessId: string): Promise<string | null> {
  const [row] = await tx
    .select({ name: businesses.name })
    .from(businesses)
    .where(eq(businesses.id, businessId))
    .for('update');
  return row?.name ?? null;
}

const openReviewOf = (businessId: string) =>
  and(
    eq(collectBankNameReviews.businessId, businessId),
    eq(collectBankNameReviews.status, 'open'),
  );

const currentBanksOf = (businessId: string) =>
  and(
    eq(payoutDestinations.businessId, businessId),
    isNull(payoutDestinations.replacedAt),
  );

/** One of the business's current banks by its reference, or null once it has been replaced. */
async function currentBank(
  tx: Tx,
  businessId: string,
  destinationReference: string,
  provider?: string,
) {
  const [row] = await tx
    .select()
    .from(payoutDestinations)
    .where(
      and(
        currentBanksOf(businessId),
        eq(payoutDestinations.destinationReference, destinationReference),
        provider ? eq(payoutDestinations.provider, provider) : undefined,
      ),
    )
    .limit(1);
  return row ?? null;
}

/** Closes the open review, if any, because a newer bank save made it moot. Its sealed name is wiped. */
async function supersedeReview(
  tx: Tx,
  input: { businessId: string; now: Date },
): Promise<void> {
  const [review] = await tx
    .update(collectBankNameReviews)
    .set({ status: 'superseded', bankNameSealed: null, decidedAt: input.now })
    .where(openReviewOf(input.businessId))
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

export interface SetBusinessBankInput {
  businessId: string;
  /** The acting owner. */
  userId: string;
  provider: string;
  destinationRef: string;
  bankCode: string;
  bankName: string;
  last4: string;
  /** What the partner said of the bank. */
  status: PayoutDestinationStatus;
  /** The bank's own name for the account, read by TipMe: never what the browser sent. */
  bankAccountName: string;
  /** Every provider's save of one bank change shares one id: one email. */
  changeId?: string;
  sealing: MailSealing;
  now?: Date;
}

/**
 * Saves a business's bank at one provider: the only way one is saved. In one transaction, under the
 * business's row lock: `savePayoutDestinationIn` makes the owner, freeze and 72-hour checks and tells
 * every owner of a change, then the bank's name is compared with the business's name. A match can be
 * withdrawn to at once; anything else opens one staff review and withdrawals wait for it. The same
 * bank sent again keeps staff's approval, and a change saved at several providers opens one review.
 */
export function setBusinessBank(
  db: Database,
  input: SetBusinessBankInput,
): Promise<{ replaced: boolean; nameCheck: 'matched' | 'review' | null }> {
  const { bankAccountName, ...bank } = input;
  const now = input.now ?? new Date();
  if (nameWords(bankAccountName).length === 0)
    return Promise.reject(new OperationError('INVALID_INPUT'));
  return guarded(() =>
    db.transaction(async (tx) => {
      const name = await lockedName(tx, input.businessId);
      if (name === null) throw new OperationError('NOT_A_MANAGER');
      const { replaced } = await savePayoutDestinationIn(tx, { ...bank, now });
      const digest = registeredNameDigest(name);
      const saved = await currentBank(
        tx,
        input.businessId,
        bank.destinationRef,
        bank.provider,
      );
      // A bank the partner refused can't be paid to, whatever its name: nothing for staff to decide.
      if (!saved || saved.status === 'rejected') {
        await supersedeReview(tx, { businessId: input.businessId, now });
        return { replaced, nameCheck: null };
      }
      const mark = (nameCheck: 'matched' | 'review') =>
        tx
          .update(payoutDestinations)
          .set({ nameCheck, nameDigest: digest })
          .where(eq(payoutDestinations.id, saved.id));
      const outcome = compareOrganisationBankName(name, bankAccountName);
      if (
        outcome === 'match' ||
        (saved.nameCheck === 'approved' && saved.nameDigest === digest)
      ) {
        await supersedeReview(tx, { businessId: input.businessId, now });
        if (saved.nameCheck !== 'approved' || saved.nameDigest !== digest)
          await mark('matched');
        return { replaced, nameCheck: 'matched' };
      }
      await mark('review');
      const [open] = await tx
        .select()
        .from(collectBankNameReviews)
        .where(openReviewOf(input.businessId));
      // The same change at another provider, or the same bank sent again: its review stands.
      const about =
        open && open.legalNameDigest === digest
          ? await currentBank(tx, input.businessId, open.destinationReference)
          : null;
      if (
        about?.bankCode === input.bankCode &&
        about.accountLast4 === input.last4
      )
        return { replaced, nameCheck: 'review' };
      await supersedeReview(tx, { businessId: input.businessId, now });
      const reviewId = newId();
      const issue = await openIssue(tx, {
        kind: 'business_bank_name',
        subject: { businessId: input.businessId },
        dedupeKey: `business_bank_name.${input.businessId}.${reviewId}`,
        note: `Bank account name and business name need a staff decision (${outcome}).`,
        now,
      });
      await tx.insert(collectBankNameReviews).values({
        id: reviewId,
        businessId: input.businessId,
        issueId: issue.id,
        destinationReference: input.destinationRef,
        source: 'add',
        outcome,
        legalNameDigest: digest,
        bankNameSealed: sealBankName(input.sealing, bankAccountName),
        createdAt: now,
      });
      return { replaced, nameCheck: 'review' };
    }),
  );
}

/** Why a business's bank can't be paid to yet, beyond what the partner says of it. */
export type BusinessBankBlock = {
  state: 'destination_pending';
  reason?: 'name_check' | 'name_changed' | 'new_bank';
  /** With `new_bank`: when withdrawals to it start. */
  until?: string;
};

/**
 * Whether withdrawals to the business's current bank at `provider` must wait: its name is with staff,
 * the business was renamed since the check, or it replaced another bank less than 24 hours ago. Null
 * when nothing here holds it. A bank saved before the check existed has none (`name_check` null) and
 * keeps working; the next save checks it. The first bank is never held, nor one that replaced a bank
 * refused by our partner or by staff.
 */
export async function businessBankBlock(
  db: Database | Tx,
  input: { businessId: string; provider: string; now: Date },
): Promise<BusinessBankBlock | null> {
  const [bank] = await db
    .select({
      nameCheck: payoutDestinations.nameCheck,
      nameDigest: payoutDestinations.nameDigest,
      createdAt: payoutDestinations.createdAt,
      name: businesses.name,
    })
    .from(payoutDestinations)
    .innerJoin(businesses, eq(businesses.id, payoutDestinations.businessId))
    .where(
      and(
        currentBanksOf(input.businessId),
        eq(payoutDestinations.provider, input.provider),
      ),
    )
    .limit(1);
  if (!bank) return null;
  if (bank.nameCheck === 'review')
    return { state: 'destination_pending', reason: 'name_check' };
  if (
    bank.nameCheck !== null &&
    bank.nameDigest !== registeredNameDigest(bank.name)
  )
    return { state: 'destination_pending', reason: 'name_changed' };
  const until = new Date(
    bank.createdAt.getTime() + BUSINESS_BANK_CHANGE_HOLD_MS,
  );
  if (until <= input.now) return null;
  const [before] = await db
    .select({ id: payoutDestinations.id })
    .from(payoutDestinations)
    .where(
      and(
        eq(payoutDestinations.businessId, input.businessId),
        eq(payoutDestinations.provider, input.provider),
        isNotNull(payoutDestinations.replacedAt),
        ne(payoutDestinations.status, 'rejected'),
      ),
    )
    .limit(1);
  return before
    ? {
        state: 'destination_pending',
        reason: 'new_bank',
        until: until.toISOString(),
      }
    : null;
}

const REFUSED = (reason: string) =>
  new OperationError('COLLECT_ACTION_REFUSED', reason);

/** The business a review is about; null when it is not a business's review. */
export async function businessBankNameReviewBusiness(
  db: Database | Tx,
  reviewId: string,
): Promise<string | null> {
  if (!UUID.test(reviewId)) return null;
  const [row] = await db
    .select({ businessId: collectBankNameReviews.businessId })
    .from(collectBankNameReviews)
    .where(eq(collectBankNameReviews.id, reviewId));
  return row?.businessId ?? null;
}

/** What an approval is pinned on: the review's state and the bank it is about. */
export async function businessBankNameReviewStamp(
  db: Database | Tx,
  reviewId: string,
): Promise<{ status: string; destinationRef: string } | null> {
  if (!UUID.test(reviewId)) return null;
  const [row] = await db
    .select({
      status: collectBankNameReviews.status,
      destinationRef: collectBankNameReviews.destinationReference,
    })
    .from(collectBankNameReviews)
    .where(
      and(
        eq(collectBankNameReviews.id, reviewId),
        isNotNull(collectBankNameReviews.businessId),
      ),
    );
  return row ?? null;
}

/** An open review with its business locked and its bank still current, or a refusal saying which isn't. */
async function reviewToDecide(tx: Tx, reviewId: string) {
  const businessId = await businessBankNameReviewBusiness(tx, reviewId);
  if (!businessId) throw REFUSED('no_review');
  const name = await lockedName(tx, businessId);
  if (name === null) throw REFUSED('no_review');
  const [review] = await tx
    .select()
    .from(collectBankNameReviews)
    .where(eq(collectBankNameReviews.id, reviewId));
  if (review?.status !== 'open') throw REFUSED('not_open');
  const bank = await currentBank(tx, businessId, review.destinationReference);
  if (!bank) throw REFUSED('bank_changed');
  return {
    review,
    businessId,
    name,
    /** The bank wherever it was saved: the same account at each provider. */
    banks: and(
      currentBanksOf(businessId),
      eq(payoutDestinations.nameCheck, 'review'),
      eq(payoutDestinations.bankCode, bank.bankCode),
      eq(payoutDestinations.accountLast4, bank.accountLast4),
    ),
  };
}

type Decision = {
  reviewId: string;
  staffUserId: string;
  reason: string;
  now: Date;
};

/** Closes the review as decided, wipes its sealed name, resolves its issue and tells each owner once. */
async function decide(
  tx: Tx,
  input: Decision & {
    issueId: string;
    businessId: string;
    name: string;
    status: 'approved' | 'refused';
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
    .where(eq(collectBankNameReviews.id, input.reviewId));
  await markResolved(tx, {
    issueId: input.issueId,
    resolvedBy: input.staffUserId,
    staffUserId: input.staffUserId,
    reason: input.reason,
    now: input.now,
  });
  const kind = `business_bank_${input.status}`;
  const words = BUSINESS_BANK_NOTICES[input.status](input.name);
  for (const userId of await businessManagerUsers(tx, input.businessId, {
    owners: true,
  }))
    await tx
      .insert(notifications)
      .values({
        id: idFromKey(`${kind}.${input.reviewId}.${userId}`),
        userId,
        kind,
        businessId: input.businessId,
        ...words,
        createdAt: input.now,
      })
      .onConflictDoNothing();
}

/**
 * Staff approve a bank whose name didn't match the business's, as the serious action
 * `business_bank_name.approve` runs it, in its transaction. COLLECT_ACTION_REFUSED unless the review
 * is a business's and open, its bank is still current and the business still has the name it was
 * checked against. The 24 hours after a change still apply.
 */
export async function approveBusinessBankNameReview(
  tx: Tx,
  input: Decision,
): Promise<void> {
  const { review, businessId, name, banks } = await reviewToDecide(
    tx,
    input.reviewId,
  );
  if (registeredNameDigest(name) !== review.legalNameDigest)
    throw REFUSED('name_changed');
  await tx
    .update(payoutDestinations)
    .set({ nameCheck: 'approved' })
    .where(banks);
  await decide(tx, {
    ...input,
    issueId: review.issueId,
    businessId,
    name,
    status: 'approved',
  });
}

/**
 * Staff refuse the bank (one person, with a reason: it only stops money). It is removed at every
 * provider, so an owner adds another, and each owner is told once.
 */
export function refuseBusinessBankNameReview(
  db: Database,
  input: Omit<Decision, 'now'> & { now?: Date },
): Promise<void> {
  const now = input.now ?? new Date();
  return guarded(() =>
    db.transaction(async (tx) => {
      const { review, businessId, name, banks } = await reviewToDecide(
        tx,
        input.reviewId,
      );
      await tx
        .update(payoutDestinations)
        .set({ status: 'rejected', ...replacedBankRow(now) })
        .where(banks);
      await decide(tx, {
        ...input,
        now,
        issueId: review.issueId,
        businessId,
        name,
        status: 'refused',
      });
      // Ids only: never a name, a number or the staff member's words.
      await recordAudit(tx, {
        staffUserId: input.staffUserId,
        action: 'business_bank_name.refused',
        permission: 'bank_names.review',
        subjectType: 'business',
        subjectId: businessId,
        reason: JSON.stringify({ reviewId: input.reviewId, businessId }),
        now,
      });
    }),
  );
}
