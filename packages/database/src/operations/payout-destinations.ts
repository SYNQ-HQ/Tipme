import {
  PAYOUT_BANK_REJECTED_NOTICE,
  PAYOUT_DESTINATION_REJECTED_EVENT,
  recordedProviderName,
} from '@tipme/contracts';
import { and, eq, isNotNull, isNull, lt, or, sql } from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import {
  businesses,
  businessManagers,
  givingOrganisations,
  issues,
  notifications,
  paymentAccounts,
  payoutDestinations,
  profiles,
  users,
  withdrawalHolds,
} from '../schema.js';
import { mailOwner } from './account-mail.js';
import { cleanAccountName, sealAccountName } from './bank-account-names.js';
import { replacedBankRow } from './bank-rows.js';
import {
  bankNameReviewOpen,
  openBankNameReviewIn,
  sealBankName,
  supersedeBankNameReviewIn,
} from './bank-name-reviews.js';
import { idFromKey } from './collect-guards.js';
import { flagSharedBankIn, onCollectPath } from './collect-verification.js';
import { collectSignupsPaused } from './collect-reserve.js';
import {
  checkEmailCode,
  issueEmailCode,
  type IssuedEmailCode,
  type EmailCodeCheck,
} from './email-sign-in.js';
import { guarded, OperationError } from './errors.js';
import { newId } from './ids.js';
import { markResolved, openIssue } from './issues.js';
import { enqueueOutbox } from './outbox.js';
import { assertBusinessNotSuspended, managerOf } from './business-access.js';
import { givingOwnerUserId } from './giving-access.js';
import { holdsOf, withdrawalsFrozen } from './payouts.js';
import { ownerId, type MoneyOwner, type PayoutOwner } from './owner.js';
import type { MailSealing } from './mail-queue.js';
import { alertAccountProblem } from './phone-alerts.js';
import {
  bachsAccountEnvironment,
  type PaymentAccountEnvironment,
} from './payment-accounts.js';

export type PayoutDestinationStatus = 'usable' | 'pending_review' | 'rejected';

const STATUSES = new Set<string>(['usable', 'pending_review', 'rejected']);

/**
 * How long a bank can't be added or changed after the sign-in email moves. A stolen session could
 * otherwise move the address, then have the bank code and the notice sent to itself, and take the
 * balance before the owner reads anything: a payout can't be cancelled. Withdrawals to the bank
 * already on the account carry on.
 */
export const BANK_CHANGE_HOLD_MS = 72 * 60 * 60 * 1000;

/** Until when an email change at `changedAt` holds what it holds; null when it no longer does. */
export const emailChangeHeldUntil = (
  changedAt: Date | null,
  now: Date,
): Date | null => {
  if (!changedAt) return null;
  const until = new Date(changedAt.getTime() + BANK_CHANGE_HOLD_MS);
  return until > now ? until : null;
};

/** When this person can next add or change a bank; null when they can now. */
export function payoutBankChangesFrom(
  db: Database,
  input: { userId: string; now?: Date },
): Promise<Date | null> {
  return guarded(async () => {
    const [user] = await db
      .select({ changedAt: users.emailChangedAt })
      .from(users)
      .where(eq(users.id, input.userId));
    return emailChangeHeldUntil(
      user?.changedAt ?? null,
      input.now ?? new Date(),
    );
  });
}

/** The verified address a bank-account code goes to. A code proves that inbox, nothing else. */
async function codeOwner(
  db: Pick<Database, 'select'>,
  userId: string,
): Promise<{ email: string | null; changedAt: Date | null }> {
  const [user] = await db
    .select({ email: users.email, changedAt: users.emailChangedAt })
    .from(users)
    .where(
      and(
        eq(users.id, userId),
        isNotNull(users.emailVerifiedAt),
        isNull(users.deletedAt),
      ),
    );
  return {
    email: user?.email?.toLowerCase() ?? null,
    changedAt: user?.changedAt ?? null,
  };
}

/** The bank account a code is asked for: the code saves no other, and for nobody else. */
export interface BankToConfirm {
  /** Whose withdrawals it is for: the person's own page, or something they own. */
  owner: 'me' | { businessId: string } | { organisationId: string };
  bankCode: string;
  accountNumber: string;
}
// Only ever part of the code's keyed hash: the full number is never stored.
const bankApproval = ({ owner, bankCode, accountNumber }: BankToConfirm) => {
  const whose =
    owner === 'me'
      ? 'me'
      : 'businessId' in owner
        ? `business.${owner.businessId}`
        : `organisation.${owner.organisationId}`;
  return `bank:${whose}:${bankCode}:${accountNumber}`;
};

/** The business's or organisation's name, for the email; none for the person's own bank. */
async function bankOwnerName(
  tx: Tx,
  owner: BankToConfirm['owner'],
): Promise<string | undefined> {
  if (owner === 'me') return undefined;
  const [row] =
    'businessId' in owner
      ? await tx
          .select({ name: businesses.name })
          .from(businesses)
          .where(eq(businesses.id, owner.businessId))
      : await tx
          .select({ name: givingOrganisations.name })
          .from(givingOrganisations)
          .where(eq(givingOrganisations.id, owner.organisationId));
  return row?.name;
}

/**
 * Sends a code to the account's own verified address; the caller never names one. The email names the
 * bank and the account's last four digits, and the code works for that account only.
 */
export function requestPayoutDestinationCode(
  db: Database,
  sealing: MailSealing,
  input: {
    userId: string;
    secret: string;
    bank: BankToConfirm & { bankName: string };
    now?: Date;
  },
): Promise<IssuedEmailCode | { status: 'no_email' | 'held' }> {
  const now = input.now ?? new Date();
  return guarded(() =>
    db.transaction(async (tx) => {
      const { email, changedAt } = await codeOwner(tx, input.userId);
      if (!email) return { status: 'no_email' as const };
      if (emailChangeHeldUntil(changedAt, now))
        return { status: 'held' as const };
      const whose = await bankOwnerName(tx, input.bank.owner);
      return issueEmailCode(tx, sealing, {
        email,
        purpose: 'payout_destination',
        mailType: 'payout_destination_code',
        secret: input.secret,
        userId: input.userId,
        now,
        approves: bankApproval(input.bank),
        mailData: {
          bankName: input.bank.bankName,
          last4: input.bank.accountNumber.slice(-4),
          ...(whose ? { whose } : {}),
        },
      });
    }),
  );
}

/**
 * Checks and spends a code, committing before the provider is called so no transaction spans the
 * network. One code buys one attempt: a provider failure after this asks for a new code.
 */
export function spendPayoutDestinationCode(
  db: Database,
  input: {
    userId: string;
    code: string;
    secret: string;
    bank: BankToConfirm;
    now?: Date;
  },
): Promise<EmailCodeCheck | 'no_email' | 'held'> {
  const now = input.now ?? new Date();
  return guarded(() =>
    db.transaction(async (tx) => {
      const { email, changedAt } = await codeOwner(tx, input.userId);
      if (!email) return 'no_email' as const;
      if (emailChangeHeldUntil(changedAt, now)) return 'held' as const;
      return checkEmailCode(tx, {
        email,
        purpose: 'payout_destination',
        code: input.code,
        secret: input.secret,
        now,
        approves: bankApproval(input.bank),
      });
    }),
  );
}

type DestinationInput = {
  provider: string;
  destinationRef: string;
  bankCode: string;
  bankName: string;
  last4: string;
  status: PayoutDestinationStatus;
  sealing: MailSealing;
  /**
   * You collect (P13): the keyed hash of bank and number (`bankAccountHash`), never the number. A
   * `collect` recipient's bank is only ever set with it, through the bank-details route, which
   * checks the name with our payment partner and looks for the same account on another page. A
   * direct page's bank route passes it too (spec 2026-12-05 §4.5), for the same look. A business's
   * bank never has one (refused).
   */
  accountHash?: string;
  /**
   * You collect (fix C1): the digest of the legal name our payment partner checked this bank
   * against (`legalNameDigest`). Kept from the first save of a destination: a replayed answer for
   * the same destination never moves it to another name.
   */
  nameDigest?: string;
  /**
   * One bank change saved at several providers (spec §6) is one change to the person: every save
   * of it passes the same id, and only the first that replaces a bank sends the security email.
   */
  changeId?: string;
  /**
   * Account reset (spec §4.6): the partner account the bank was added on. A person's save is
   * refused (`ACCOUNT_CHANGED`) unless it is still one of theirs at `provider`, read under the
   * profile lock a reset's confirm also takes: a confirm that archived it while the add was in
   * flight wins, and the bank is added again on the new account. Left out by accountless (pretend)
   * providers, and not checked on a business's save.
   */
  accountReference?: string;
  /**
   * TipMe's own bank-name check (spec 2026-12-09), You collect pages only: `matched`, or `review`
   * when the bank's account name only partly matched the legal name. A review row is saved as
   * `pending_review` whatever `status` says, and its withdrawals wait for staff.
   */
  nameCheck?: 'matched' | 'review';
  /**
   * With `nameCheck: 'review'`, what opens the staff review: the bank's account name (sealed, never
   * logged) and the legal name's digest. Only the active provider's save of an add brings it; the
   * other providers' saves of the same add pass `review` alone and join the review it opened.
   */
  nameReview?: {
    outcome: 'partial';
    legalNameDigest: string;
    bankAccountName: string;
  };
  /**
   * The bank account holder's name as the bank resolved it for this save (owner, 13 Dec 2026), kept
   * sealed for the person's own screens. A person's bank only. Left out, a new bank has none and
   * the same bank sent again keeps the one it has.
   */
  accountName?: string;
  now?: Date;
};

const NAME_CHECKS = new Set<string>(['matched', 'review']);

/**
 * Makes this the account withdrawals go to. The profile lock serialises this with another change
 * and with `requestWithdrawal` (including a first add, when no destination row exists to lock), so
 * only one can be current and a payout never records an account replaced under it. The account
 * number never reaches here. Payouts keep the row they recorded, so old rows stay.
 *
 * A person's bank only: a business's is saved through `setBusinessBank`, and an organisation's through
 * `setOrganisationBank`, which check the name on it.
 */
export function setPayoutDestination(
  db: Database,
  input: DestinationInput & { profileId: string },
): Promise<{
  replaced: boolean;
  /**
   * The account is another page's too (P13; spec 2026-12-05 §4.5, D10): this page, the one saving
   * it, is now held. The other pages are untouched.
   */
  sharedBank: boolean;
}> {
  return guarded(() =>
    db.transaction((tx) => savePayoutDestinationIn(tx, input)),
  );
}

/**
 * `setPayoutDestination`'s work, in the caller's transaction. A business's own bank (R2-B) is set by
 * one of its owners (`userId`): the business row is the lock its withdrawals take, the owner must
 * still be one under it, a takeover freeze on any owner refuses, and the 72 hours after the acting
 * owner's email moved hold it. Every owner is told of a change. @internal: a business's bank is saved
 * only through `setBusinessBank` (business-bank.ts), which checks its name. An organisation's bank is
 * saved only through `setOrganisationBank` (giving-settlement-bank.ts), which takes the
 * organisation's row lock first, checks the seat and runs the bank-name review around this. For an
 * organisation `paymentAccountId` is the partner account the bank was registered on (null at an
 * accountless provider), one current row per account; `userId` is the acting owner, whose email
 * change holds a bank change as a business owner's does.
 */
export async function savePayoutDestinationIn(
  tx: Tx,
  input: DestinationInput &
    (
      | { profileId: string }
      | { businessId: string; userId: string }
      | {
          organisationId: string;
          paymentAccountId: string | null;
          userId: string;
        }
    ),
): Promise<{ replaced: boolean; sharedBank: boolean }> {
  const now = input.now ?? new Date();
  if (
    input.destinationRef.trim() === '' ||
    input.bankName.trim() === '' ||
    !/^\d{4}$/.test(input.last4) ||
    !STATUSES.has(input.status) ||
    // A business's or an organisation's bank never has a hash (You collect's, for a person's).
    (input.accountHash !== undefined &&
      (!/^[0-9a-f]{64}$/.test(input.accountHash) ||
        'businessId' in input ||
        'organisationId' in input)) ||
    // The name check is You collect's, and an organisation's (a business's bank never has one). A
    // partner refusal stands (spec §2 item 6): a review never turns a rejected bank into one
    // waiting for staff.
    (input.nameCheck !== undefined &&
      (!NAME_CHECKS.has(input.nameCheck) ||
        'businessId' in input ||
        (input.nameCheck === 'review' && input.status === 'rejected'))) ||
    // The holder name is a person's own, and never blank or overlong.
    (input.accountName !== undefined &&
      (cleanAccountName(input.accountName) === null ||
        'businessId' in input ||
        'organisationId' in input)) ||
    // An organisation's review is opened by `setOrganisationBank`, never by this save.
    (input.nameReview !== undefined &&
      ('organisationId' in input ||
        input.nameCheck !== 'review' ||
        input.nameReview.outcome !== 'partial' ||
        !/^[0-9a-f]{64}$/.test(input.nameReview.legalNameDigest) ||
        input.nameReview.bankAccountName.trim() === ''))
  )
    throw new OperationError('INVALID_INPUT');
  const owner: SaveOwner =
    'organisationId' in input
      ? {
          organisationId: input.organisationId,
          paymentAccountId: input.paymentAccountId,
        }
      : 'businessId' in input
        ? { businessId: input.businessId }
        : { profileId: input.profileId };
  let actingUserId: string | null;
  if ('organisationId' in input) {
    // The organisation's row lock is the caller's (setOrganisationBank takes it first). As for a
    // business, an owner whose own account is frozen as a suspected takeover may not move the bank.
    if (await withdrawalsFrozen(tx, { userId: input.userId }))
      throw new OperationError('WITHDRAWALS_PAUSED');
    actingUserId = input.userId;
  } else if ('businessId' in input) {
    const [business] = await tx
      .select({ id: businesses.id })
      .from(businesses)
      .where(eq(businesses.id, input.businessId))
      .for('update');
    if (!business) throw new OperationError('NOT_A_MANAGER');
    await managerOf(tx, input.userId, input.businessId, { owner: true });
    await assertBusinessNotSuspended(tx, input.businessId);
    const [frozen] = await tx
      .select({ id: withdrawalHolds.id })
      .from(withdrawalHolds)
      .where(
        and(
          holdsOf({ businessId: input.businessId }),
          isNull(withdrawalHolds.releasedAt),
        ),
      )
      .limit(1);
    if (frozen) throw new OperationError('WITHDRAWALS_PAUSED');
    actingUserId = input.userId;
  } else {
    const [profile] = await tx
      .select({
        userId: profiles.userId,
        mode: profiles.collectionMode,
        legalName: profiles.collectLegalName,
      })
      .from(profiles)
      .where(eq(profiles.id, input.profileId))
      .for('update');
    if (!profile) throw new OperationError('NO_PAGE');
    // A checked bank is You collect's: on collect, or undecided while the sign-ups pause holds it
    // back (owner, 18 Dec 2026), or once its You collect name is kept; never direct, and never an
    // undecided page otherwise. Only the You collect route sends a name check.
    if (
      input.nameCheck !== undefined &&
      profile.mode !== 'collect' &&
      !(
        profile.mode === null &&
        (profile.legalName !== null || (await collectSignupsPaused(tx)))
      )
    )
      throw new OperationError('INVALID_INPUT');
    if (input.accountReference !== undefined) {
      const [account] = await tx
        .select({ id: paymentAccounts.id })
        .from(paymentAccounts)
        .where(
          and(
            eq(paymentAccounts.profileId, input.profileId),
            eq(paymentAccounts.provider, input.provider),
            eq(
              paymentAccounts.providerAccountReference,
              input.accountReference,
            ),
          ),
        )
        .limit(1);
      if (!account) throw new OperationError('ACCOUNT_CHANGED');
    }
    // The name lock (Task 13): a collect recipient's bank goes only through the route that has
    // our payment partner check it against their locked name.
    if (
      onCollectPath(profile.mode, profile.legalName) &&
      input.accountHash === undefined
    )
      throw new OperationError('NAME_LOCKED');
    // Whoever is signed in may be the thief. Checked under the same lock the freeze takes.
    if (await withdrawalsFrozen(tx, { profileId: input.profileId }))
      throw new OperationError('WITHDRAWALS_PAUSED');
    actingUserId = profile.userId;
  }
  // Shared: an email change in progress finishes first, and is seen here.
  if (actingUserId) {
    const [acting] = await tx
      .select({ changedAt: users.emailChangedAt })
      .from(users)
      .where(eq(users.id, actingUserId))
      .for('share');
    if (emailChangeHeldUntil(acting?.changedAt ?? null, now))
      throw new OperationError('BANK_CHANGE_HELD');
  }
  // C1b (You collect): an answer for a destination saved under another name proves nothing.
  if (input.nameDigest !== undefined) {
    const [other] = await tx
      .select({ id: payoutDestinations.id })
      .from(payoutDestinations)
      .where(
        and(
          destinationOf(owner),
          eq(payoutDestinations.provider, input.provider),
          eq(payoutDestinations.destinationReference, input.destinationRef),
          sql`${payoutDestinations.nameDigest} IS DISTINCT FROM ${input.nameDigest}`,
        ),
      )
      .limit(1);
    if (other) throw new OperationError('BANK_RECHECK_LATER');
  }
  const [current] = await tx
    .select()
    .from(payoutDestinations)
    .where(
      and(
        destinationOf(owner),
        eq(payoutDestinations.provider, input.provider),
        isNull(payoutDestinations.replacedAt),
      ),
    )
    .for('update');
  const sameAccount = current?.destinationReference === input.destinationRef;
  // The bank-name review (spec 2026-12-09 §3.3, BC-14, BC-17), before anything is written:
  // - `review` without its details is a later provider's save of the add that opened the
  //   profile's review, and joins it; with no open review there is nothing to join.
  // - Every other save supersedes an open review (a new add brings its own check), except the
  //   same account sent again with no check: it says nothing new about the name, so the review
  //   stands and the row stays under it (below).
  if ('profileId' in owner) {
    if (input.nameCheck === 'review' && input.nameReview === undefined) {
      if (!(await bankNameReviewOpen(tx, owner.profileId)))
        throw new OperationError('INVALID_INPUT');
    } else if (!(sameAccount && input.nameCheck === undefined))
      await supersedeBankNameReviewIn(tx, {
        profileId: owner.profileId,
        now,
      });
  }
  // A row under a name review waits for staff whatever the partner says. A save with no check
  // keeps the row's own check, so it can't lift a review either.
  const nameCheck = input.nameCheck ?? (sameAccount ? current.nameCheck : null);
  // An organisation's row keeps the partner's word: `name_check` is what holds its withdrawals.
  const status: PayoutDestinationStatus =
    nameCheck === 'review' && !('organisationId' in owner)
      ? 'pending_review'
      : input.status;
  const openReview = async () => {
    if (!input.nameReview || !('profileId' in owner)) return;
    await openBankNameReviewIn(tx, {
      profileId: owner.profileId,
      destinationRef: input.destinationRef,
      source: 'add',
      outcome: input.nameReview.outcome,
      legalNameDigest: input.nameReview.legalNameDigest,
      sealedBankName: sealBankName(
        input.sealing,
        input.nameReview.bankAccountName,
      ),
      now,
    });
  };
  // The same account sent again by a page saved before bank saves were hashed: its existing row
  // gets the hash first, so the check below counts that row as this page's first use of the
  // account, and a page that copied it meanwhile is the later one (spec 2026-12-05 §4.5).
  if (
    sameAccount &&
    current.status !== 'rejected' &&
    current.accountHash === null &&
    input.accountHash !== undefined
  )
    await tx
      .update(payoutDestinations)
      .set({ accountHash: input.accountHash })
      .where(eq(payoutDestinations.id, current.id));
  // Final review M5: a bank shared with another page holds this page, the one saving it, in this
  // transaction (a collect page's waiting shares, a direct page's withdrawals), before the bank
  // is saved as usable, so no release between the two can send anything first. Undone with
  // everything else if the save is refused.
  const sharedBank =
    'profileId' in owner && input.accountHash !== undefined
      ? await flagSharedBankIn(tx, {
          profileId: owner.profileId,
          accountHash: input.accountHash,
          now,
        })
      : false;
  // `now` was read before the account lock the check took (and still holds). A new hashed row
  // is stamped no earlier than every row of the account committed meanwhile, so the order of
  // first uses is the order the saves really happened in.
  const createdAt =
    input.accountHash === undefined
      ? now
      : sql`GREATEST(${now.toISOString()}::timestamptz,
                (SELECT max(d.created_at) + interval '1 microsecond' FROM payout_destinations d
                  WHERE d.account_hash = ${input.accountHash}))`;
  // Checked above: a given name is never blank here.
  const accountName =
    input.accountName === undefined
      ? null
      : cleanAccountName(input.accountName);
  const accountNameSealed = accountName
    ? sealAccountName(input.sealing, accountName)
    : undefined;
  // The same account sent again: the provider's newest word on it, and nothing has changed.
  // Rejected is permanent (provider docs), so nothing raises a rejected row.
  if (sameAccount) {
    if (current.status !== 'rejected') {
      await tx
        .update(payoutDestinations)
        .set({
          status,
          ...(input.nameCheck !== undefined
            ? { nameCheck: input.nameCheck }
            : {}),
          ...(input.accountHash ? { accountHash: input.accountHash } : {}),
          ...(accountNameSealed ? { accountNameSealed } : {}),
        })
        .where(eq(payoutDestinations.id, current.id));
      await openReview();
    }
    return { replaced: false, sharedBank };
  }
  // A refused number must not strand an account that works.
  if (input.status === 'rejected' && current?.status === 'usable')
    throw new OperationError('PAYOUT_DESTINATION_REFUSED');
  // A replaced bank keeps no holder name (CHECK payout_destinations_account_name_current).
  if (current)
    await tx
      .update(payoutDestinations)
      .set(replacedBankRow(now))
      .where(eq(payoutDestinations.id, current.id));
  const id = newId();
  await tx.insert(payoutDestinations).values({
    id,
    ...('organisationId' in owner
      ? {
          profileId: null,
          businessId: null,
          organisationId: owner.organisationId,
          paymentAccountId: owner.paymentAccountId,
        }
      : 'businessId' in owner
        ? { profileId: null, businessId: owner.businessId }
        : { profileId: owner.profileId, businessId: null }),
    provider: input.provider,
    destinationReference: input.destinationRef,
    bankCode: input.bankCode,
    bankName: input.bankName,
    accountLast4: input.last4,
    status,
    accountHash: input.accountHash ?? null,
    nameDigest: input.nameDigest ?? null,
    nameCheck,
    accountNameSealed: accountNameSealed ?? null,
    createdAt,
  });
  await openReview();
  if (current) {
    const data = {
      bankName: input.bankName,
      last4: input.last4,
      previousBankName: current.bankName,
      previousLast4: current.accountLast4,
    };
    if ('businessId' in owner) {
      const owners = await tx
        .select({ userId: businessManagers.userId, name: businesses.name })
        .from(businessManagers)
        .innerJoin(businesses, eq(businesses.id, businessManagers.businessId))
        .where(
          and(
            eq(businessManagers.businessId, owner.businessId),
            eq(businessManagers.role, 'owner'),
            isNull(businessManagers.removedAt),
          ),
        );
      for (const each of owners)
        await mailOwner(tx, input.sealing, {
          userId: each.userId,
          type: 'payout_destination_changed',
          data: { ...data, businessName: each.name },
          dedupeKey: `payout_destination_changed.${input.changeId ?? id}.${each.userId}`,
          now,
        });
    } else if ('organisationId' in owner) {
      // The organisation's owner, told once per change whatever number of accounts it reached.
      const [organisation] = await tx
        .select({ name: givingOrganisations.name })
        .from(givingOrganisations)
        .where(eq(givingOrganisations.id, owner.organisationId));
      const ownerUserId = await givingOwnerUserId(tx, owner.organisationId);
      if (organisation && ownerUserId)
        await mailOwner(tx, input.sealing, {
          userId: ownerUserId,
          type: 'payout_destination_changed',
          data: { ...data, organisationName: organisation.name.slice(0, 80) },
          dedupeKey: `payout_destination_changed.${input.changeId ?? id}.${ownerUserId}`,
          now,
        });
    } else
      await mailOwner(tx, input.sealing, {
        profileId: owner.profileId,
        type: 'payout_destination_changed',
        data,
        dedupeKey: `payout_destination_changed.${input.changeId ?? id}`,
        now,
      });
  }
  return { replaced: Boolean(current), sharedBank };
}

/**
 * Whose money a save is for: a person or a business, or one partner account of an organisation (a
 * row each; null at an accountless provider, where the organisation's own id stands in).
 */
type SaveOwner =
  MoneyOwner | { organisationId: string; paymentAccountId: string | null };

const destinationOf = (owner: SaveOwner) =>
  'organisationId' in owner
    ? and(
        eq(payoutDestinations.organisationId, owner.organisationId),
        owner.paymentAccountId === null
          ? isNull(payoutDestinations.paymentAccountId)
          : eq(payoutDestinations.paymentAccountId, owner.paymentAccountId),
      )
    : 'businessId' in owner
      ? eq(payoutDestinations.businessId, owner.businessId)
      : eq(payoutDestinations.profileId, owner.profileId);

export function getPayoutDestination(
  db: Database,
  input: { provider: string } & MoneyOwner,
): Promise<{
  id: string;
  destinationRef: string;
  status: PayoutDestinationStatus;
  bankName: string;
  last4: string;
  /** The legal name's digest this bank was checked against (You collect), or null. */
  nameDigest: string | null;
  /** TipMe's own bank-name check (You collect): matched, under review, approved by staff, or not run. */
  nameCheck: 'matched' | 'review' | 'approved' | null;
} | null> {
  return guarded(async () => {
    const [row] = await db
      .select({
        id: payoutDestinations.id,
        destinationRef: payoutDestinations.destinationReference,
        status: payoutDestinations.status,
        bankName: payoutDestinations.bankName,
        last4: payoutDestinations.accountLast4,
        nameDigest: payoutDestinations.nameDigest,
        nameCheck: payoutDestinations.nameCheck,
      })
      .from(payoutDestinations)
      .where(
        and(
          destinationOf(input),
          eq(payoutDestinations.provider, input.provider),
          isNull(payoutDestinations.replacedAt),
        ),
      );
    return row
      ? {
          ...row,
          status: row.status as PayoutDestinationStatus,
          nameCheck: row.nameCheck as 'matched' | 'review' | 'approved' | null,
        }
      : null;
  });
}

/**
 * Records the end of a review. Only a pending, current row moves: a read revives nothing. A
 * person's row under TipMe's own name review stays put: the partner's read says nothing about the
 * name. An organisation's row moves even then: its name check (`name_check`) is its hold, read apart
 * from the status, which is the partner's word alone (giving-settlement-bank.ts).
 *
 * A person's bank that moves to rejected is told to them here (spec 2026-12-11), in the same
 * transaction: every path that settles a bank (the sweep, a Settings read, an event) comes through
 * this, and only the call whose update moved the row writes, so a repeat or a race tells nobody twice.
 */
export function settlePendingPayoutDestination(
  db: Database,
  input: { id: string; status: PayoutDestinationStatus },
): Promise<boolean> {
  if (!STATUSES.has(input.status))
    return Promise.reject(new OperationError('INVALID_INPUT'));
  if (input.status === 'pending_review') return Promise.resolve(false);
  return guarded(() =>
    db.transaction(async (tx) => {
      const [moved] = await tx
        .update(payoutDestinations)
        .set({ status: input.status })
        .where(
          and(
            eq(payoutDestinations.id, input.id),
            eq(payoutDestinations.status, 'pending_review'),
            or(
              sql`${payoutDestinations.nameCheck} IS DISTINCT FROM 'review'`,
              isNotNull(payoutDestinations.organisationId),
            ),
            isNull(payoutDestinations.replacedAt),
          ),
        )
        .returning({
          id: payoutDestinations.id,
          profileId: payoutDestinations.profileId,
        });
      if (!moved) return false;
      // A business's bank (R2-B) has no person's page to tell.
      if (input.status === 'rejected' && moved.profileId !== null)
        await tellBankRejected(tx, {
          destinationId: moved.id,
          profileId: moved.profileId,
        });
      return true;
    }),
  );
}

/**
 * The in-app notice now, and the email through the outbox (the dispute-hold pattern). Both are keyed
 * by the bank's row, so this bank is told once. Ids only: never the bank, its number or the partner's
 * reason.
 */
async function tellBankRejected(
  tx: Tx,
  input: { destinationId: string; profileId: string },
): Promise<void> {
  const [owner] = await tx
    .select({ userId: profiles.userId })
    .from(profiles)
    .where(eq(profiles.id, input.profileId));
  if (owner?.userId) {
    const key = `payout_bank_rejected.${input.destinationId}`;
    await tx
      .insert(notifications)
      .values({
        id: idFromKey(key),
        userId: owner.userId,
        kind: 'payout_bank_rejected',
        title: PAYOUT_BANK_REJECTED_NOTICE.title,
        body: PAYOUT_BANK_REJECTED_NOTICE.body,
      })
      .onConflictDoNothing();
    await alertAccountProblem(tx, {
      userId: owner.userId,
      key,
      notice: PAYOUT_BANK_REJECTED_NOTICE,
      href: '/dashboard/settings#get-paid',
    });
  }
  await enqueueOutbox(tx, {
    eventType: PAYOUT_DESTINATION_REJECTED_EVENT,
    aggregateId: input.destinationId,
    payload: {
      profileId: input.profileId,
      destinationId: input.destinationId,
    },
  });
}

/**
 * A bank the provider holds in another currency and would not correct: nothing was saved, and the
 * person was told. One issue per owner and day, however often they try, so a later spell is told
 * again after staff close the first. Ids only: never the bank or its number.
 */
export async function reportBankNotInNaira(
  db: Database,
  owner: PayoutOwner,
  now = new Date(),
): Promise<void> {
  await guarded(() =>
    openIssue(db, {
      dedupeKey: `bank_not_in_naira.${ownerId(owner)}.${now.toISOString().slice(0, 10)}`,
      kind: 'bank_not_in_naira',
      subject: { ...owner },
      now,
    }),
  );
}

/** What setting up an account for payouts asks of the provider; structural, as in ADR-0004. */
export interface PayoutSetupProvider {
  name: string;
  environment: PaymentAccountEnvironment;
  setManualPayouts(accountRef: string): Promise<void>;
  payoutCapability(accountRef: string): Promise<{ status: string }>;
  requestPayoutCapabilities(accountRef: string): Promise<void>;
  payoutDestinationStatus(
    accountRef: string,
    destinationRef: string,
  ): Promise<PayoutDestinationStatus>;
}

/** Told which step failed and the error's type. Never carries account data. */
export type PayoutSetupLog = (entry: {
  event: string;
  provider: 'bachs';
  error: string;
}) => void;

/** The provider adapter's HTTP status, read by shape (ADR-0004: its types stay in its package). */
export const isRateLimited = (error: unknown) =>
  (error as { statusCode?: unknown } | null)?.statusCode === 429;

/** An error's type, the only thing about it a log may carry. */
export const errorName = (error: unknown) =>
  error instanceof Error ? error.name : typeof error;

type SetupRow = Pick<
  typeof paymentAccounts.$inferSelect,
  | 'id'
  | 'profileId'
  | 'providerAccountReference'
  | 'manualPayoutsAt'
  | 'payoutCapabilitiesRequestedAt'
>;

/**
 * Each step stands alone, so one failing never holds up the other, and each is marked only once the
 * provider has answered: a failure leaves it null, for the next refresh or sweep to try again.
 * Withdrawals stay blocked until manual payouts are marked (`routeBlock`). Both calls are safe to
 * repeat. Capabilities go first because the provider may need them before it accepts a schedule.
 */
async function applyPayoutSetup(
  db: Database,
  provider: PayoutSetupProvider,
  account: SetupRow,
  log?: PayoutSetupLog,
): Promise<{
  failed: number;
  manualFailed: boolean;
  manualTried: boolean;
  rateLimited: boolean;
}> {
  const reference = account.providerAccountReference;
  if (!reference)
    return {
      failed: 0,
      manualFailed: false,
      manualTried: false,
      rateLimited: false,
    };
  await guarded(() =>
    db
      .update(paymentAccounts)
      .set({ payoutSetupAttemptedAt: new Date() })
      .where(eq(paymentAccounts.id, account.id)),
  );
  let failed = 0;
  let manualFailed = false;
  let rateLimited = false;
  const failure = (event: string, error: unknown) => {
    failed += 1;
    rateLimited ||= isRateLimited(error);
    log?.({ event, provider: 'bachs', error: errorName(error) });
  };
  if (!account.payoutCapabilitiesRequestedAt) {
    try {
      const { status } = await provider.payoutCapability(reference);
      if (status === 'missing')
        await provider.requestPayoutCapabilities(reference);
      await guarded(() =>
        db
          .update(paymentAccounts)
          .set({ payoutCapabilitiesRequestedAt: new Date() })
          .where(eq(paymentAccounts.id, account.id)),
      );
    } catch (error) {
      failure('payment_account.capabilities_failed', error);
    }
  }
  if (!account.manualPayoutsAt) {
    try {
      await provider.setManualPayouts(reference);
      await markManualPayoutsSet(db, account.id);
    } catch (error) {
      manualFailed = true;
      failure('payment_account.manual_payouts_failed', error);
      await tellStaffSetupFailed(db, account, log);
    }
  }
  return {
    failed,
    manualFailed,
    manualTried: !account.manualPayoutsAt,
    rateLimited,
  };
}

const setupIssueKey = (accountId: string) =>
  `payment_account_setup.${accountId}`;

/** Stamped with its issue closed, so staff never see "not set" about an account that is. */
function markManualPayoutsSet(db: Database, accountId: string): Promise<void> {
  const now = new Date();
  return guarded(() =>
    db.transaction(async (tx) => {
      await tx
        .update(paymentAccounts)
        .set({ manualPayoutsAt: now })
        .where(eq(paymentAccounts.id, accountId));
      const [open] = await tx
        .select({ id: issues.id })
        .from(issues)
        .where(
          and(
            eq(issues.dedupeKey, setupIssueKey(accountId)),
            eq(issues.status, 'open'),
          ),
        );
      if (open)
        await markResolved(tx, {
          issueId: open.id,
          resolvedBy: 'system',
          staffUserId: null,
          reason: 'Manual payouts are now set on the account.',
          now,
        });
    }),
  );
}

/** One issue per account however often it fails. Failing to raise it must not stop the caller. */
async function tellStaffSetupFailed(
  db: Database,
  account: SetupRow,
  log?: PayoutSetupLog,
): Promise<void> {
  try {
    await guarded(() =>
      openIssue(db, {
        dedupeKey: setupIssueKey(account.id),
        kind: 'payment_account_setup_failed',
        subject: { profileId: account.profileId ?? undefined },
        now: new Date(),
      }),
    );
  } catch (error) {
    log?.({
      event: 'payment_account.setup_issue_failed',
      provider: 'bachs',
      error: errorName(error),
    });
  }
}

/** The account's refresh path: finishes its setup, and picks up a bank review that has ended. */
export async function ensurePayoutSetup(
  db: Database,
  input: {
    profileId: string;
    provider: PayoutSetupProvider;
    log?: PayoutSetupLog;
  },
): Promise<{ manualPayouts: boolean }> {
  const environment = bachsAccountEnvironment(input.provider.environment);
  const [account] = await guarded(() =>
    db
      .select()
      .from(paymentAccounts)
      .where(
        and(
          eq(paymentAccounts.profileId, input.profileId),
          eq(
            paymentAccounts.provider,
            recordedProviderName(input.provider.name),
          ),
          eq(paymentAccounts.environment, environment),
        ),
      ),
  );
  if (!account) return { manualPayouts: false };
  await applyPayoutSetup(db, input.provider, account, input.log);
  await refreshPendingDestination(db, input.provider, {
    profileId: input.profileId,
    accountReference: account.providerAccountReference,
    log: input.log,
  });
  const [after] = await guarded(() =>
    db
      .select({ at: paymentAccounts.manualPayoutsAt })
      .from(paymentAccounts)
      .where(eq(paymentAccounts.id, account.id)),
  );
  return { manualPayouts: Boolean(after?.at) };
}

/** Asks where a pending destination's review stands. A failed read changes nothing. */
export async function refreshPendingDestination(
  db: Database,
  provider: Pick<PayoutSetupProvider, 'name' | 'payoutDestinationStatus'>,
  input: {
    profileId: string;
    accountReference: string | null;
    log?: PayoutSetupLog | undefined;
    /** Told when the provider read fails, for a caller pacing many reads. */
    onReadFailure?: ((error: unknown) => void) | undefined;
  },
): Promise<boolean> {
  if (!input.accountReference) return false;
  const current = await getPayoutDestination(db, {
    profileId: input.profileId,
    provider: recordedProviderName(provider.name),
  });
  if (current?.status !== 'pending_review') return false;
  try {
    const status = await provider.payoutDestinationStatus(
      input.accountReference,
      current.destinationRef,
    );
    return await settlePendingPayoutDestination(db, {
      id: current.id,
      status,
    });
  } catch (error) {
    input.log?.({
      event: 'payout_destination.read_failed',
      provider: 'bachs',
      error: errorName(error),
    });
    input.onReadFailure?.(error);
    return false;
  }
}

/** An organisation's bank still pending at the partner, with the account it was added on. */
interface PendingOrganisationBank {
  id: string;
  organisationId: string;
  destinationRef: string;
  accountReference: string | null;
}

/**
 * An organisation's banks (Giving slice 3a) still pending at the partner, at most `limit`, in no
 * set order. Each is read on the account it was added on (`payment_account_id`), in `environment`;
 * with `environment: null` (the pretend provider, which has no accounts) the organisation's own id
 * stands in for the account, as it did when the bank was added. Rows under a name review count:
 * for an organisation the status is the partner's word alone.
 */
async function pendingOrganisationBanks(
  db: Database,
  input: {
    provider: string;
    environment: PaymentAccountEnvironment | null;
    organisationId?: string | undefined;
    limit: number;
  },
): Promise<PendingOrganisationBank[]> {
  if (input.limit <= 0) return [];
  const rows = await guarded(() =>
    db
      .select({
        id: payoutDestinations.id,
        organisationId: payoutDestinations.organisationId,
        destinationRef: payoutDestinations.destinationReference,
        accountReference: paymentAccounts.providerAccountReference,
      })
      .from(payoutDestinations)
      .leftJoin(
        paymentAccounts,
        eq(paymentAccounts.id, payoutDestinations.paymentAccountId),
      )
      .where(
        and(
          eq(payoutDestinations.provider, input.provider),
          eq(payoutDestinations.status, 'pending_review'),
          isNull(payoutDestinations.replacedAt),
          isNotNull(payoutDestinations.organisationId),
          input.organisationId
            ? eq(payoutDestinations.organisationId, input.organisationId)
            : undefined,
          input.environment === null
            ? isNull(payoutDestinations.paymentAccountId)
            : eq(paymentAccounts.environment, input.environment),
        ),
      )
      .orderBy(sql`random()`)
      .limit(input.limit),
  );
  return rows.map((row) => ({
    id: row.id,
    organisationId: row.organisationId!,
    destinationRef: row.destinationRef,
    accountReference:
      input.environment === null ? row.organisationId : row.accountReference,
  }));
}

/** Reads one organisation bank at the partner and settles it; a failed read is logged, never thrown. */
async function refreshOrganisationBank(
  db: Database,
  provider: Pick<PayoutSetupProvider, 'payoutDestinationStatus'>,
  row: PendingOrganisationBank,
  input: {
    log?: PayoutSetupLog | undefined;
    onReadFailure?: ((error: unknown) => void) | undefined;
  },
): Promise<boolean> {
  if (!row.accountReference) return false;
  try {
    const status = await provider.payoutDestinationStatus(
      row.accountReference,
      row.destinationRef,
    );
    return await settlePendingPayoutDestination(db, { id: row.id, status });
  } catch (error) {
    input.log?.({
      event: 'payout_destination.read_failed',
      provider: 'bachs',
      error: errorName(error),
    });
    input.onReadFailure?.(error);
    return false;
  }
}

/**
 * Re-reads one organisation's banks still pending at the partner (a read right after the add can lag
 * at the partner and save `pending_review`), at most `limit`, and settles each the partner has
 * decided. Safe to repeat: a settled row is not pending any more. A failed read is logged and left
 * for the next read or sweep, never thrown. Returns how many moved.
 */
export async function refreshPendingOrganisationBanks(
  db: Database,
  provider: Pick<PayoutSetupProvider, 'name' | 'payoutDestinationStatus'>,
  input: {
    organisationId: string;
    /** Null on the pretend provider, which has no accounts. */
    environment: PaymentAccountEnvironment | null;
    limit: number;
    log?: PayoutSetupLog | undefined;
  },
): Promise<number> {
  const rows = await pendingOrganisationBanks(db, {
    provider: recordedProviderName(provider.name),
    environment: input.environment,
    organisationId: input.organisationId,
    limit: input.limit,
  });
  let settled = 0;
  for (const row of rows)
    if (await refreshOrganisationBank(db, provider, row, { log: input.log }))
      settled += 1;
  return settled;
}

const SWEEP_PAGE = 100;

/**
 * Pending banks read per run. These reads use the same provider key as real payouts, so a backlog
 * must never spend that key's limit. The sweep runs every 15 minutes, and a bank not reached waits
 * for a later run: each run picks at random, so no bank waits behind others for good.
 */
export const PAYOUT_SWEEP_MAX_DESTINATION_READS = 100;
/**
 * Accounts set up per run, and so about three provider calls each. The rest wait for a later run,
 * least recently tried first, and a backlog can't outlast the sweep's lock.
 */
export const PAYOUT_SWEEP_MAX_ACCOUNTS = 100;
/** This many 429s together: the provider key is at its limit, so that phase ends for this run. */
export const PAYOUT_SWEEP_MAX_RATE_LIMITED_IN_A_ROW = 3;

/**
 * This many manual-payouts failures together look like the provider being down, so the account
 * phase ends there. Reading banks under review always runs after it: failures alone don't stop
 * those reads, which could leave a good bank behind unreadable ones on every run. Only the
 * provider key's own limit does (below).
 */
export const PAYOUT_SWEEP_MAX_FAILURES_IN_A_ROW = 5;

/**
 * The worker's sweep: every account in this environment still missing a step of its setup, which
 * reaches accounts made before this and ones that never receive an event, and every bank under
 * review. Least recently tried first, so accounts that keep failing go to the back and can't crowd
 * out the rest, even when a run ends early.
 */
export async function sweepPayoutSetup(
  db: Database,
  input: {
    provider: PayoutSetupProvider;
    log?: PayoutSetupLog;
    maxFailuresInARow?: number;
    maxDestinationReads?: number;
    maxAccounts?: number;
  },
): Promise<{
  checked: number;
  failed: number;
  destinationsSettled: number;
  destinationReadsFailed: number;
  destinationReadsStopped: boolean;
  accountsCapped: boolean;
  stoppedEarly: boolean;
  /**
   * Pages whose recorded setup changed (manual payouts set, or a bank under review settled), for
   * live updates' payments.changed. Ids, so never log this field.
   */
  changedProfileIds: string[];
}> {
  const environment = bachsAccountEnvironment(input.provider.environment);
  const stored = recordedProviderName(input.provider.name);
  const limit = input.maxFailuresInARow ?? PAYOUT_SWEEP_MAX_FAILURES_IN_A_ROW;
  const totals = {
    checked: 0,
    failed: 0,
    destinationsSettled: 0,
    destinationReadsFailed: 0,
    destinationReadsStopped: false,
    accountsCapped: false,
    stoppedEarly: false,
  };
  const changed = new Set<string>();
  const stop = (error: 'rate_limited' | 'repeated_failures') => {
    totals.stoppedEarly = true;
    input.log?.({
      event: 'payout_setup.sweep_stopped',
      provider: 'bachs',
      error,
    });
  };
  const runStart = new Date();
  let inARow = 0;
  const maxAccounts = input.maxAccounts ?? PAYOUT_SWEEP_MAX_ACCOUNTS;
  let accountsLimitedInARow = 0;
  accounts: for (;;) {
    // Each account tried is stamped past runStart, so this drains and ends.
    const page: SetupRow[] = await guarded(() =>
      db
        .select({
          id: paymentAccounts.id,
          profileId: paymentAccounts.profileId,
          providerAccountReference: paymentAccounts.providerAccountReference,
          manualPayoutsAt: paymentAccounts.manualPayoutsAt,
          payoutCapabilitiesRequestedAt:
            paymentAccounts.payoutCapabilitiesRequestedAt,
        })
        .from(paymentAccounts)
        // Not filtered by owner on purpose: organisation accounts lacking manual payouts get the same
        // setup as people's and businesses' (slices 2 and 3 rely on it; see the slices split).
        .where(
          and(
            eq(paymentAccounts.provider, stored),
            eq(paymentAccounts.environment, environment),
            isNotNull(paymentAccounts.providerAccountReference),
            or(
              isNull(paymentAccounts.manualPayoutsAt),
              isNull(paymentAccounts.payoutCapabilitiesRequestedAt),
            ),
            or(
              isNull(paymentAccounts.payoutSetupAttemptedAt),
              lt(paymentAccounts.payoutSetupAttemptedAt, runStart),
            ),
          ),
        )
        .orderBy(sql`${paymentAccounts.payoutSetupAttemptedAt} ASC NULLS FIRST`)
        .limit(SWEEP_PAGE),
    );
    for (const account of page) {
      if (totals.checked >= maxAccounts) {
        totals.accountsCapped = true;
        break accounts;
      }
      totals.checked += 1;
      const { failed, manualFailed, manualTried, rateLimited } =
        await applyPayoutSetup(db, input.provider, account, input.log);
      // A business's account (release 2) has no person's page to refresh.
      if (manualTried && !manualFailed && account.profileId !== null)
        changed.add(account.profileId);
      totals.failed += failed;
      if (manualFailed) inARow += 1;
      else if (manualTried) inARow = 0;
      accountsLimitedInARow = rateLimited ? accountsLimitedInARow + 1 : 0;
      if (accountsLimitedInARow >= PAYOUT_SWEEP_MAX_RATE_LIMITED_IN_A_ROW) {
        stop('rate_limited');
        break accounts;
      }
      if (inARow >= limit) {
        stop('repeated_failures');
        break accounts;
      }
    }
    if (page.length < SWEEP_PAGE) break;
  }

  const maxReads =
    input.maxDestinationReads ?? PAYOUT_SWEEP_MAX_DESTINATION_READS;
  const pending: {
    id: string;
    profileId: string | null;
    accountReference: string | null;
  }[] = await guarded(() =>
    db
      .select({
        id: payoutDestinations.id,
        profileId: payoutDestinations.profileId,
        accountReference: paymentAccounts.providerAccountReference,
      })
      .from(payoutDestinations)
      .innerJoin(
        paymentAccounts,
        and(
          eq(paymentAccounts.profileId, payoutDestinations.profileId),
          eq(paymentAccounts.provider, payoutDestinations.provider),
          eq(paymentAccounts.environment, environment),
        ),
      )
      .where(
        and(
          eq(payoutDestinations.provider, stored),
          eq(payoutDestinations.status, 'pending_review'),
          isNull(payoutDestinations.replacedAt),
          // A bank under TipMe's own name review can't settle on the partner's word (staff
          // decide), so it must not take one of the limited reads.
          sql`${payoutDestinations.nameCheck} IS DISTINCT FROM 'review'`,
        ),
      )
      .orderBy(sql`random()`)
      .limit(maxReads),
  );
  // An organisation's banks (Giving slice 3a) are read on their own accounts. Both kinds share the
  // run's reads: each is drawn at random up to the whole budget, then the two are shuffled together
  // and cut to it, so neither crowds the other out for good.
  const organisationRows = await pendingOrganisationBanks(db, {
    provider: stored,
    environment,
    limit: maxReads,
  });
  const reads = [
    ...pending.map((row) => ({ kind: 'page' as const, row })),
    ...organisationRows.map((row) => ({
      kind: 'organisation' as const,
      row,
    })),
  ]
    .map((read) => ({ read, order: Math.random() }))
    .sort((a, b) => a.order - b.order)
    .map(({ read }) => read)
    .slice(0, maxReads);
  let limitedInARow = 0;
  for (const read of reads) {
    let limited = false;
    const onReadFailure = (error: unknown) => {
      totals.destinationReadsFailed += 1;
      limited = isRateLimited(error);
    };
    if (read.kind === 'organisation') {
      if (
        await refreshOrganisationBank(db, input.provider, read.row, {
          log: input.log,
          onReadFailure,
        })
      )
        totals.destinationsSettled += 1;
    } else {
      const row = read.row;
      // A business's destination (R2-B) is not this sweep's: skip it, never stop the sweep.
      if (row.profileId === null) continue;
      if (
        await refreshPendingDestination(db, input.provider, {
          profileId: row.profileId,
          accountReference: row.accountReference,
          log: input.log,
          onReadFailure,
        })
      ) {
        totals.destinationsSettled += 1;
        changed.add(row.profileId);
      }
    }
    limitedInARow = limited ? limitedInARow + 1 : 0;
    if (limitedInARow >= PAYOUT_SWEEP_MAX_RATE_LIMITED_IN_A_ROW) {
      totals.destinationReadsStopped = true;
      input.log?.({
        event: 'payout_setup.destination_reads_stopped',
        provider: 'bachs',
        error: 'rate_limited',
      });
      break;
    }
  }
  return { ...totals, changedProfileIds: [...changed] };
}
