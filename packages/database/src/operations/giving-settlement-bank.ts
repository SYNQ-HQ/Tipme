import type { OrganisationBankView } from '@tipme/contracts';
import { compareOrganisationBankName } from '@tipme/domain';
import { and, desc, eq, isNotNull, isNull, ne, sql } from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import {
  collectBankNameReviews,
  givingAuditEvents,
  givingOrganisations,
  givingVerifications,
  payoutDestinations,
  profiles,
} from '../schema.js';
import { OperationError, guarded } from './errors.js';
import { givingSeatOf } from './giving-access.js';
import { collectAccountReady } from './giving-collect-account.js';
import { recordGivingAudit } from './giving-audit.js';
import {
  openOrganisationBankNameReviewIn,
  supersedeOrganisationBankNameReviewIn,
} from './giving-settlement-reviews.js';
import type { MailSealing } from './mail-queue.js';
import { withdrawalsFrozen } from './payouts.js';
import {
  savePayoutDestinationIn,
  type PayoutDestinationStatus,
} from './payout-destinations.js';

// Giving phase 2, slice 3a (spec 2026-12-09 §8): an organisation's bank, checked against its
// registered name and saved on every partner account it has at a provider. Owner only.

/**
 * A bank that replaces another waits this long from the day it was saved before withdrawals go to
 * it (spec call S4): a stolen session could otherwise move the bank and take the money.
 */
export const GIVING_BANK_CHANGE_HOLD_MS = 24 * 3_600_000;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The registered name an organisation's bank is checked against: the one TipMe approved, never a
 * draft or a submission waiting to be checked. Null when none is approved.
 */
export async function registeredNameOf(
  db: Database | Tx,
  organisationId: string,
): Promise<string | null> {
  if (!UUID.test(organisationId)) return null;
  const [row] = await db
    .select({ name: givingVerifications.registeredName })
    .from(givingVerifications)
    .where(
      and(
        eq(givingVerifications.organisationId, organisationId),
        eq(givingVerifications.state, 'approved'),
      ),
    )
    .orderBy(sql`${givingVerifications.decidedAt} DESC NULLS LAST`)
    .limit(1);
  return row?.name?.trim() ? row.name : null;
}

/**
 * The organisation's owner, for the routes and saves only an owner may make: no seat reads as an
 * unknown organisation (NOT_A_GIVING_ADMIN, as everywhere in Giving); any other seat is
 * GIVING_SETTLEMENT_NOT_ALLOWED.
 */
export async function givingSettlementOwner(
  db: Database | Tx,
  userId: string,
  organisationId: string,
): Promise<void> {
  const seat = await givingSeatOf(db, userId, organisationId);
  if (seat.role !== 'owner')
    throw new OperationError('GIVING_SETTLEMENT_NOT_ALLOWED');
}

/**
 * The seats that may see the organisation's bank (spec §8): owner, HQ admin, Finance and Viewer.
 * No seat reads as an unknown organisation (NOT_A_GIVING_ADMIN); a branch admin is
 * GIVING_SETTLEMENT_NOT_ALLOWED.
 */
export async function givingSettlementSight(
  db: Database | Tx,
  userId: string,
  organisationId: string,
): Promise<void> {
  const seat = await givingSeatOf(db, userId, organisationId);
  if (seat.role === 'branch_admin')
    throw new OperationError('GIVING_SETTLEMENT_NOT_ALLOWED');
}

/**
 * What a bank is checked against, read before the owner's code is spent: the approved registered
 * name. GIVING_REGISTERED_NAME_MISSING when none is on file (an organisation not yet verified has
 * none), GIVING_NOT_VERIFIED when it is not verified now (suspended).
 */
export async function settlementRegisteredName(
  db: Database | Tx,
  organisationId: string,
): Promise<string> {
  const registeredName = await registeredNameOf(db, organisationId);
  if (!registeredName)
    throw new OperationError('GIVING_REGISTERED_NAME_MISSING');
  const [organisation] = await db
    .select({ status: givingOrganisations.status })
    .from(givingOrganisations)
    .where(eq(givingOrganisations.id, organisationId));
  if (organisation?.status !== 'verified')
    throw new OperationError('GIVING_NOT_VERIFIED');
  return registeredName;
}

/**
 * WITHDRAWALS_PAUSED when the acting owner's own page is frozen as a suspected takeover: the save
 * refuses it too, this lets a route refuse before the code is spent or the partner is written to.
 */
export async function assertSettlementNotFrozen(
  db: Database | Tx,
  userId: string,
): Promise<void> {
  const [page] = await db
    .select({ id: profiles.id })
    .from(profiles)
    .where(eq(profiles.userId, userId));
  if (page && (await withdrawalsFrozen(db, { profileId: page.id })))
    throw new OperationError('WITHDRAWALS_PAUSED');
}

export interface SetOrganisationBankInput {
  organisationId: string;
  /** The acting owner. */
  userId: string;
  provider: string;
  /** The partner account the bank was registered on; null at an accountless (pretend) provider. */
  paymentAccountId: string | null;
  destinationRef: string;
  bankCode: string;
  bankName: string;
  last4: string;
  /** What the partner said of the bank on this account; usable unless set. A refused bank is never saved. */
  status?: Exclude<PayoutDestinationStatus, 'rejected'>;
  nameCheck: 'matched' | 'review';
  /**
   * With `nameCheck: 'review'`, what opens the staff review: the bank's own account name (sealed,
   * never logged) and the registered name it was compared with. Only the first account's save of a
   * change brings it; the other accounts' saves pass `review` alone and join the review it opened.
   */
  review?: { bankAccountName: string; registeredName: string };
  /** Every account's save of one bank change shares one id: one email, one audit row. */
  changeId: string;
  sealing: MailSealing;
  now?: Date;
}

/**
 * Saves the organisation's bank on one of its partner accounts. One call per account, all with
 * the same `changeId`; each is one transaction that takes the organisation's row lock first (the
 * lock a review decision takes too, so the two keep one order), then:
 * - the acting user must be the owner and the organisation verified with an approved registered
 *   name (GIVING_SETTLEMENT_NOT_ALLOWED, GIVING_NOT_VERIFIED, GIVING_REGISTERED_NAME_MISSING);
 * - a `review` is refused unless it is a partial match against that approved name: `none` is
 *   GIVING_BANK_NAME_MISMATCH and a different registered name is INVALID_INPUT (it changed
 *   meanwhile), both before anything is written;
 * - a new bank supersedes any open review; a `review` without details joins the one the first
 *   account's save opened (INVALID_INPUT if there is none);
 * - the row is saved (the same account sent again changes nothing but its status and check), the
 *   bank-change security email goes to the owner when a bank was replaced, and the Giving audit
 *   `giving.bank_saved` is written once per change.
 * A name check of `review` is what holds the organisation's withdrawals; the partner's status stays
 * the partner's word.
 */
export function setOrganisationBank(
  db: Database,
  input: SetOrganisationBankInput,
): Promise<{ replaced: boolean }> {
  const now = input.now ?? new Date();
  if (
    !UUID.test(input.organisationId) ||
    !UUID.test(input.changeId) ||
    (input.nameCheck !== 'matched' && input.nameCheck !== 'review') ||
    // A review's details come with a partial match only.
    (input.review !== undefined && input.nameCheck !== 'review') ||
    (input.review !== undefined &&
      (input.review.bankAccountName.trim() === '' ||
        input.review.registeredName.trim() === ''))
  )
    return Promise.reject(new OperationError('INVALID_INPUT'));
  return guarded(() =>
    db.transaction(async (tx) => {
      // The organisation's row first, before any write to its bank rows.
      const [organisation] = await tx
        .select({ status: givingOrganisations.status })
        .from(givingOrganisations)
        .where(eq(givingOrganisations.id, input.organisationId))
        .for('update');
      if (!organisation) throw new OperationError('NOT_A_GIVING_ADMIN');
      await givingSettlementOwner(tx, input.userId, input.organisationId);
      const registeredName = await registeredNameOf(tx, input.organisationId);
      if (!registeredName)
        throw new OperationError('GIVING_REGISTERED_NAME_MISSING');
      if (organisation.status !== 'verified')
        throw new OperationError('GIVING_NOT_VERIFIED');

      if (input.review) {
        // Only a partial match against the approved name goes to staff: the caller's copy of the
        // name is checked, never trusted.
        if (input.review.registeredName !== registeredName)
          throw new OperationError('INVALID_INPUT');
        const outcome = compareOrganisationBankName(
          registeredName,
          input.review.bankAccountName,
        );
        if (outcome === 'none')
          throw new OperationError('GIVING_BANK_NAME_MISMATCH');
        if (outcome !== 'partial') throw new OperationError('INVALID_INPUT');
      } else if (input.nameCheck === 'review') {
        // Joins the review the first account's save opened for this change.
        if (!(await reviewOpen(tx, input.organisationId)))
          throw new OperationError('INVALID_INPUT');
      } else
        await supersedeOrganisationBankNameReviewIn(tx, {
          organisationId: input.organisationId,
          now,
        });

      const saved = await savePayoutDestinationIn(tx, {
        organisationId: input.organisationId,
        paymentAccountId: input.paymentAccountId,
        userId: input.userId,
        provider: input.provider,
        destinationRef: input.destinationRef,
        bankCode: input.bankCode,
        bankName: input.bankName,
        last4: input.last4,
        status: input.status ?? 'usable',
        nameCheck: input.nameCheck,
        changeId: input.changeId,
        sealing: input.sealing,
        now,
      });
      if (input.review)
        await openOrganisationBankNameReviewIn(tx, {
          organisationId: input.organisationId,
          destinationRef: input.destinationRef,
          registeredName,
          bankAccountName: input.review.bankAccountName,
          sealing: input.sealing,
          now,
        });

      const [audited] = await tx
        .select({ id: givingAuditEvents.id })
        .from(givingAuditEvents)
        .where(
          and(
            eq(givingAuditEvents.organisationId, input.organisationId),
            eq(givingAuditEvents.action, 'giving.bank_saved'),
            eq(givingAuditEvents.subjectId, input.changeId),
          ),
        )
        .limit(1);
      if (!audited)
        await recordGivingAudit(tx, {
          organisationId: input.organisationId,
          actorUserId: input.userId,
          action: 'giving.bank_saved',
          subjectId: input.changeId,
          now,
        });
      return { replaced: saved.replaced };
    }),
  );
}

async function reviewOpen(tx: Tx, organisationId: string): Promise<boolean> {
  const [row] = await tx
    .select({ id: collectBankNameReviews.id })
    .from(collectBankNameReviews)
    .where(
      and(
        eq(collectBankNameReviews.organisationId, organisationId),
        eq(collectBankNameReviews.status, 'open'),
      ),
    )
    .limit(1);
  return Boolean(row);
}

/**
 * The organisation's current bank at one provider, as its owner sees it. Its accounts share one
 * bank, so the newest row stands for them. A row with no check reads as under review: nothing
 * claims a check that did not happen. `heldUntil` is the 24 hours (GIVING_BANK_CHANGE_HOLD_MS) from
 * when it was saved, only if it replaced a bank that was not refused; the first bank is never held.
 * `settingUp` is true when its name is checked but You collect still can't pay out to it
 * (`collectAccountReady`): the partner hasn't accepted the bank, or the receive-only account in
 * `environment` isn't ready. A bank whose name is under review reads as that, not as setting up.
 */
export async function organisationBankView(
  db: Database | Tx,
  input: {
    organisationId: string;
    provider: string;
    now: Date;
    /** The environment this copy's partner accounts are in; none on the pretend provider. */
    environment?: 'sandbox' | 'live' | undefined;
  },
): Promise<OrganisationBankView | null> {
  const [row] = await db
    .select({
      bankName: payoutDestinations.bankName,
      last4: payoutDestinations.accountLast4,
      nameCheck: payoutDestinations.nameCheck,
      createdAt: payoutDestinations.createdAt,
    })
    .from(payoutDestinations)
    .where(
      and(
        eq(payoutDestinations.organisationId, input.organisationId),
        eq(payoutDestinations.provider, input.provider),
        isNull(payoutDestinations.replacedAt),
      ),
    )
    .orderBy(desc(payoutDestinations.createdAt))
    .limit(1);
  if (!row) return null;
  const [replaced] = await db
    .select({ id: payoutDestinations.id })
    .from(payoutDestinations)
    .where(
      and(
        eq(payoutDestinations.organisationId, input.organisationId),
        eq(payoutDestinations.provider, input.provider),
        isNotNull(payoutDestinations.replacedAt),
        ne(payoutDestinations.status, 'rejected'),
      ),
    )
    .limit(1);
  const until = new Date(row.createdAt.getTime() + GIVING_BANK_CHANGE_HOLD_MS);
  const nameCheck =
    row.nameCheck === 'matched' || row.nameCheck === 'approved'
      ? row.nameCheck
      : 'review';
  return {
    bankName: row.bankName,
    last4: row.last4,
    nameCheck,
    heldUntil: replaced && until > input.now ? until.toISOString() : null,
    settingUp:
      nameCheck !== 'review' &&
      !(await collectAccountReady(db, {
        organisationId: input.organisationId,
        provider: input.provider,
        environment: input.environment,
      })),
  };
}
