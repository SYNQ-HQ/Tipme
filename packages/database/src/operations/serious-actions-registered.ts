import {
  FEATURE_SWITCH_CATALOGUE,
  isFeatureSwitch,
  OPS_CATALOGUE,
  OPS_ISSUE_OUTCOME_WORDS,
  type OpsIssueOutcome,
  type OpsPermission,
} from '@tipme/contracts';
import type { MailProviderName } from '@tipme/mail';
import { and, eq, isNull, sql } from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import {
  businesses,
  businessManagers,
  disputes,
  givingAdmins,
  givingOrganisations,
  issues,
  oauthApps,
  payouts,
  profiles,
  providerSettings,
  roles,
  staff,
  tipBusinessShares,
  tips,
  users,
} from '../schema.js';
import {
  maskEmail,
  normaliseEmail,
  normaliseStaffEmail,
} from './email-address.js';
import {
  approveBusinessBankNameReview,
  BUSINESS_BANK_NAME_APPROVE_ACTION,
  businessBankNameReviewBusiness,
  businessBankNameReviewStamp,
} from './business-bank.js';
import {
  BUSINESS_DAILY_LIMIT_ACTION,
  businessDailyLimitOf,
  checkedDailyLimit,
  setBusinessDailyLimit,
} from './business-daily-limit.js';
import {
  approveBusinessName,
  BUSINESS_RENAME_ACTION,
  businessNameFacts,
} from './business-name.js';
import {
  businessManagerUsers,
  businessOwnerSeatFacts,
  businessVerifyFacts,
  describeOwnerRemoval,
  removeBusinessOwner,
  verifyBusiness,
} from './business-ops.js';
import {
  COLLECT_MOVE_ACTION,
  collectMoveFacts,
  offerCollectMove,
} from './collect-moves.js';
import { dollarsText } from './dollar-charge.js';
import { startStaffRecovery } from './email-recovery.js';
import {
  describeGivingVerify,
  givingOrganisationPeople,
  givingVerifyFacts,
  verifyGivingOrganisation,
} from './giving-ops.js';
import { givingOwnerUserId } from './giving-access.js';
import { guarded, OperationError } from './errors.js';
import { grantFeeFreeTips, setAccountFee } from './fees.js';
import { addIssueNote, resolveIssue } from './issues.js';
import { openPayoutConflict } from './payout-start.js';
import {
  applyAfterRead,
  markFailedAfterRead,
  payoutCaseFacts,
  readPayoutForAction,
  refuseToApply,
  refuseToMarkFailed,
  withCurrentCase,
  type PreparedPayoutRead,
} from './payout-staff.js';
import { hasConfirmedMailTest, switchMailProvider } from './provider-admin.js';
import { readFeatureSwitch, setFeatureSwitch } from './feature-switches.js';
import { takeBackAction } from './username-take-backs.js';
import {
  checkedFeeWaiverPayload,
  FEE_WAIVER_SET_ACTION,
  feeWaiverKeyOf,
  feeWaiverNeedsCostConfirm,
  feeWaiverTarget,
  latestRowOfKey,
  requireFeeWaiverConfirm,
  requireFeeWaiverEstimateCurrent,
  scheduledWaiversEndedBy,
  setFeeWaiver,
  type FeeWaiverSetPayload,
} from './fee-waivers.js';
import {
  excludeReferral,
  reassignReferral,
  referralFacts,
  referralLabel,
} from './referral-admin.js';
import { findLiveCode } from './referrals.js';
import { alreadyReversed, reversalsOf, reverseTip } from './reversals.js';
import { changelogPublishAction } from './changelog-admin.js';
import { announcementSendAction } from './announcements.js';
import { askProRefund, proRefundFacts } from './pro-refunds.js';
import {
  askTipRefund,
  recordUnbookedRefund,
  recoveredOnTip,
  returnHeldRefundMoney,
  tipRefundFacts,
  type TipRefundFacts,
} from './tip-refunds.js';
import {
  BUSINESS_DAILY_LIMIT_MINOR,
  fromWordsWithYear,
  untilWordsWithYear,
} from '@tipme/domain';
import {
  checkedOldPrice,
  checkedProPrice,
  currentProPrice,
  nairaOf,
  setProPrice,
  type ProPriceRow,
} from './pro-price.js';
import {
  checkedPlanFeeRates,
  requirePlanFeeConfirm,
  percentOf,
  PLAN_FEES_CHANGE_ACTION,
  planFeeRatesInForce,
  setPlanFeeRates,
} from './plan-fee-rates.js';
import {
  CARD_COSTS_CHANGE_ACTION,
  cardCostRecord,
  cardCostInForce,
  cardCostAt,
  cardCostWords,
  checkedCardCostPayload,
  setCardCosts,
} from './card-cost-settings.js';
import {
  approveBankNameReview,
  bankNameReviewProfile,
  bankNameReviewStamp,
} from './bank-name-reviews.js';
import {
  checkedCollectSettings,
  COLLECT_SETTINGS_CHANGE_ACTION,
  COLLECT_TRANSFERS_PAUSE_ACTION,
  COLLECT_TRANSFERS_RESUME_ACTION,
  collectSettingsInForce,
  collectSettingsPayload,
  describeCollectSettingsChange,
  setCollectSettings,
  setCollectTransfersPaused,
} from './collect-settings.js';
import {
  changeCollectLegalName,
  collectNameStamp,
} from './collect-verification.js';
import {
  askDisputeEvidence,
  clearSameBankHold,
  collectTransferStamp,
  disputeEvidenceStamp,
  releaseDisputeHold,
  retryTransferInReview,
  sameBankStamp,
} from './collect-ops.js';
import {
  collectTransferForStaff,
  recordReviewTransferPaid,
} from './collect-transfers.js';
import { queueBusinessProPriceNotices } from './business-pro-renew.js';
import { acting, servicesOf } from './serious-actions-acting.js';
import { registerGivingRouteActions } from './serious-actions-giving-route.js';
import { registerAppFeeActions } from './serious-actions-app-fees.js';
import { registerDollarTipsActions } from './serious-actions-dollar-tips.js';
import { registerDeveloperLimitActions } from './serious-actions-developer-limits.js';
import { registerGivingSettlementActions } from './serious-actions-giving-settlement.js';
import {
  qualifiedApprovers,
  registerSeriousAction,
  requestSeriousAction,
  type SeriousActionCheck,
  type SeriousActionOutcome,
  type SeriousActionServices,
} from './serious-actions.js';
import {
  addStaff,
  changeRole,
  resetAuthenticator,
  setPersonalAccess,
  updateRole,
} from './staff-admin.js';
import {
  composeAccess,
  lockStaffAdmin,
  mailboxesOf,
  readOverrides,
  readRolePermissions,
  readStaffAccess,
  readMailboxes,
  sharesMailbox,
  whileHoldingStaffAdmin,
} from './staff.js';

/*
 * The real serious actions. Each action's work is one function, `act`, used for the check at asking
 * and for the run. It only waits on the transaction it is given (ruling N1): queued mail is a row in
 * it, and a provider's answer comes from `prepare`, before the transaction. Loaded by the API and the
 * worker, as a pending request's mail depends on who may decide. Nothing runs at import.
 */

const isSensitive = (permission: string): boolean =>
  OPS_CATALOGUE[permission as OpsPermission]?.sensitive === true;

const pageOwner = async (db: Database | Tx, profileId: string) => {
  const [page] = await db
    .select({ userId: profiles.userId })
    .from(profiles)
    .where(eq(profiles.id, profileId));
  return page?.userId ? [page.userId] : [];
};

/**
 * Who a withdrawal's money belongs to, as people: the page's owner, (R2-B) everyone who runs the
 * business, past managers included, or (Giving slice 3b) everyone who has sat on the organisation's
 * admin seats, past ones included. None of them may decide their own withdrawal's case.
 */
const payoutOwners = async (
  db: Database | Tx,
  owner:
    { profileId: string } | { businessId: string } | { organisationId: string },
) => {
  if ('profileId' in owner) return pageOwner(db, owner.profileId);
  if ('organisationId' in owner) {
    const admins = await db
      .select({ userId: givingAdmins.userId })
      .from(givingAdmins)
      .where(eq(givingAdmins.organisationId, owner.organisationId));
    return [...new Set(admins.map(({ userId }) => userId))];
  }
  const managers = await db
    .select({ userId: businessManagers.userId })
    .from(businessManagers)
    .where(eq(businessManagers.businessId, owner.businessId));
  return managers.map(({ userId }) => userId);
};

/** Everyone who runs or ran the business that shared in this tip, if one did. */
const sharingBusiness = async (db: Database | Tx, tipId: string) => {
  const [share] = await db
    .select({ businessId: tipBusinessShares.businessId })
    .from(tipBusinessShares)
    .where(eq(tipBusinessShares.tipId, tipId));
  return share ? payoutOwners(db, { businessId: share.businessId }) : [];
};

/** A business's open owners (Business Pro, ruling R22: a refund's subjects). */
const openBusinessOwners = async (db: Database | Tx, businessId: string) => {
  const owners = await db
    .select({ userId: businessManagers.userId })
    .from(businessManagers)
    .where(
      and(
        eq(businessManagers.businessId, businessId),
        eq(businessManagers.role, 'owner'),
        isNull(businessManagers.removedAt),
      ),
    );
  return owners.map(({ userId }) => userId);
};

const handleOf = async (db: Database | Tx, profileId: string) => {
  const [page] = await db
    .select({ handle: profiles.handle })
    .from(profiles)
    .where(eq(profiles.id, profileId));
  if (!page) throw new OperationError('PROFILE_NOT_FOUND');
  return page.handle;
};

const personHint = async (db: Database | Tx, userId: string) => {
  const [person] = await db
    .select({ email: users.email })
    .from(users)
    .where(eq(users.id, userId));
  return person?.email ? maskEmail(person.email) : 'a staff member';
};

/** Who an address already belongs to: they are who a grant by address would benefit. */
const accountOfEmail = async (db: Database | Tx, email: string) => {
  const [person] = await db
    .select({ id: users.id })
    .from(users)
    .where(sql`lower(${users.email}) = ${email.toLowerCase()}`);
  return person ? [person.id] : [];
};

const isOwner = (approver: { access: { roleId: string } }) =>
  approver.access.roleId === 'owner';

const roleStamp = async (db: Database | Tx, roleId: string) => {
  const [role] = await db
    .select({ at: sql<string>`${roles.updatedAt}::text` })
    .from(roles)
    .where(eq(roles.id, roleId));
  if (!role) throw new OperationError('ROLE_NOT_FOUND');
  return role.at;
};

const roleName = async (db: Database | Tx, roleId: string) => {
  const [role] = await db
    .select({ name: roles.name })
    .from(roles)
    .where(eq(roles.id, roleId));
  if (!role) throw new OperationError('ROLE_NOT_FOUND');
  return role.name;
};

/* Email recovery */

const reachesStaffMailbox = async (db: Database | Tx, address: string) => {
  const box = normaliseStaffEmail(address);
  const everyone = await db
    .select({
      email: users.email,
      recoveryEmail: users.recoveryEmail,
      recoveryVerifiedAt: users.recoveryEmailVerifiedAt,
    })
    .from(staff)
    .innerJoin(users, eq(users.id, staff.userId))
    .where(isNull(staff.revokedAt));
  return everyone.some((person) => mailboxesOf(person).has(box));
};

interface RecoveryPayload {
  userId: string;
  newEmail: string;
  checks: string;
}

const emailRecovery = acting<RecoveryPayload>({
  name: 'email_recovery.start',
  permission: 'recoveries.manage',
  subjects: ({ userId }) => [userId],
  mailboxes: ({ newEmail }) => [newEmail],
  afterClose: (payload) => ({
    ...payload,
    newEmail: maskEmail(payload.newEmail),
  }),
  target: ({ userId }) => userId,
  // The address stays masked (the owner's ruling), with whether it matches anyone on staff.
  describe: async (tx, { userId, newEmail, checks }) =>
    `Move ${await personHint(tx, userId)} to the email address ${maskEmail(newEmail)}, which ${
      (await reachesStaffMailbox(tx, newEmail))
        ? 'MATCHES a staff mailbox'
        : 'matches no staff mailbox'
    }. Identity checks: ${checks}`,
  act: async (tx, payload, context) => {
    // Anyone's, not just the people deciding: someone refused as an approver stops counting, and
    // the action would then run alone, to the mailbox of the person who could have stopped it.
    if (await reachesStaffMailbox(tx, payload.newEmail))
      throw new OperationError('APPROVAL_SUBJECT');
    const outcome = await startStaffRecovery(tx, servicesOf(context).sealing, {
      staffUserId: context.actorId,
      userId: payload.userId,
      newEmail: payload.newEmail,
      checks: payload.checks,
      reason: context.reason,
      secret: servicesOf(context).authCodeSecret,
      now: context.now,
    });
    if (outcome === 'not_found') throw new OperationError('APPROVAL_NOT_FOUND');
    if (outcome === 'staff_account')
      throw new OperationError('RECOVERY_STAFF_ACCOUNT');
    if (outcome === 'invalid') throw new OperationError('INVALID_INPUT');
    return { outcome };
  },
});

/* Money */

type SettlePayload =
  | { issueId: string; how: 'apply'; reported: 'paid' | 'failed' }
  | { issueId: string; how: 'mark_failed' };

const settleInput = (
  payload: SettlePayload,
  context: SeriousActionCheck,
  provider: NonNullable<SeriousActionServices['payoutReader']>,
) => ({
  issueId: payload.issueId,
  staffUserId: context.actorId,
  provider,
  reason: context.reason,
  now: context.now,
});

const noReads = () => {
  // The answer was read in `prepare`. Reading from here would wait on a provider inside the lock.
  throw new OperationError('INVALID_INPUT');
};

const payoutSettle = acting<SettlePayload>({
  name: 'payout.settle',
  permission: 'payouts.resolve',
  prepare: async (db, payload, { actorId, services }) => {
    const provider = servicesOf({ services }).payoutReader;
    if (!provider) throw new OperationError('INVALID_INPUT');
    const read = await readPayoutForAction(db, {
      issueId: payload.issueId,
      staffUserId: actorId,
      provider,
      ...(services?.payoutLog ? { log: services.payoutLog } : {}),
    });
    const { answer, kase, now } = read;
    // We don't know yet: not a reason to close anything, so nothing has happened and it can wait.
    if (answer.state === 'uncertain' || answer.state === 'ambiguous')
      throw new OperationError('PROVIDER_STATUS_UNKNOWN');
    // Out here it stays, whatever happens to the request: someone must look at a mismatch.
    if (
      payload.how === 'apply' &&
      answer.state === payload.reported &&
      'found' in answer &&
      answer.differing.length > 0 &&
      ['REQUESTED', 'PROCESSING'].includes(kase.payout.status)
    )
      await openPayoutConflict(db, {
        payoutId: kase.payout.id,
        why: 'mismatch',
        fields: answer.differing,
        now,
      });
    return read;
  },
  subjects: async ({ issueId }, db) => {
    const facts = await payoutCaseFacts(db, issueId);
    return facts ? payoutOwners(db, facts.owner) : [];
  },
  target: ({ issueId }) => issueId,
  current: async (tx, { issueId }) =>
    (await payoutCaseFacts(tx, issueId))?.status ?? null,
  describe: async (tx, payload) => {
    const facts = await payoutCaseFacts(tx, payload.issueId);
    if (!facts) throw new OperationError('ISSUE_NOT_FOUND');
    const end = facts.payoutId.slice(-6);
    return payload.how === 'apply'
      ? `Record withdrawal ending ${end} as ${payload.reported}, as the payment provider reports`
      : `Mark withdrawal ending ${end} failed: the payment provider has no such payout, so its money is released`;
  },
  act: async (tx, payload, context) => {
    const input = settleInput(payload, context, noReads);
    const prepared = await withCurrentCase(
      tx,
      input,
      context.facts as PreparedPayoutRead,
    );
    const refusal =
      payload.how === 'apply'
        ? await refuseToApply(
            tx,
            { ...input, reported: payload.reported },
            prepared,
          )
        : await refuseToMarkFailed(tx, input, prepared);
    // Nothing settled, so nothing may read as approved or as having run alone. The throw undoes
    // this run's writes; the request, if any, closes as stale.
    const settled =
      refusal ??
      (payload.how === 'apply'
        ? await applyAfterRead(
            tx,
            { ...input, reported: payload.reported },
            prepared,
          )
        : await markFailedAfterRead(tx, input, prepared));
    if (settled.outcome !== 'applied' && settled.outcome !== 'marked_failed')
      throw new OperationError('PAYOUT_CHANGED', `payout_${settled.outcome}`);
    return settled;
  },
  // The run's own conflict went with its rollback, and someone must look at this.
  afterRefusal: async (db, _payload, { detail }, check) => {
    if (detail !== 'payout_mismatch') return;
    const { answer, kase, now } = check.facts as PreparedPayoutRead;
    if (!('found' in answer)) return;
    const [current] = await db
      .select({ reference: payouts.providerReference })
      .from(payouts)
      .where(eq(payouts.id, kase.payout.id));
    const two =
      current?.reference &&
      current.reference !== answer.found.providerReference;
    await openPayoutConflict(db, {
      payoutId: kase.payout.id,
      why: two ? 'two_references' : 'mismatch',
      fields: answer.differing,
      now,
    });
  },
});

/**
 * Any hand close of a money issue: closing one can lift a hold, whichever outcome is named. The
 * outcome is in the payload and the words, so the approver agrees to that one.
 */
/**
 * Someone releasing the freeze on their own page or account. A second person who could do it means they can't;
 * with nobody else it goes the alone way, so the log and alert say so (the owner's ruling).
 */
export async function freezeReleaseBySubject(
  db: Database,
  input: { issueId: string; actorId: string },
): Promise<'not_subject' | 'refused' | 'alone'> {
  return guarded(async () => {
    const [issue] = await db
      .select({ subject: issues.subject })
      .from(issues)
      .where(eq(issues.id, input.issueId));
    const { profileId, userId } = issue?.subject ?? {};
    const owners = [
      ...(profileId ? await pageOwner(db, profileId) : []),
      // Reported for an account with no page.
      ...(userId ? [userId] : []),
    ];
    const mine = await readMailboxes(db, input.actorId);
    let subject = false;
    for (const owner of owners)
      if (
        owner === input.actorId ||
        sharesMailbox(mine, await readMailboxes(db, owner))
      )
        subject = true;
    if (!subject) return 'not_subject';
    const others = await qualifiedApprovers(db, {
      permission: 'payouts.resolve',
      requesterId: input.actorId,
      action: 'money_issue.close',
      payload: { issueId: input.issueId, outcome: 'account_secured' },
    });
    return others.length > 0 ? 'refused' : 'alone';
  });
}

const moneyIssueClose = acting<{
  issueId: string;
  outcome: OpsIssueOutcome | null;
  bankAndSignInChecked?: boolean;
}>({
  name: 'money_issue.close',
  permission: 'payouts.resolve',
  // The route asks for this too: closing an issue takes it.
  mayDecide: async (_db, _payload, approver) =>
    approver.access.permissions.has('issues.resolve'),
  // The runbook's rule: on your own page the route refuses while someone else could, and alone you
  // may, with the alert. So a subject may ask here.
  subjectMayAsk: true,
  subjects: async ({ issueId }, db) => {
    const [issue] = await db
      .select({ subject: issues.subject })
      .from(issues)
      .where(eq(issues.id, issueId));
    const { profileId, userId } = issue?.subject ?? {};
    const payout = await payoutCaseFacts(db, issueId);
    return [
      ...(userId ? [userId] : []),
      ...(profileId ? await pageOwner(db, profileId) : []),
      ...(payout ? await payoutOwners(db, payout.owner) : []),
    ];
  },
  target: ({ issueId }) => issueId,
  describe: async (tx, { issueId, outcome, bankAndSignInChecked }) => {
    const [issue] = await tx
      .select({ kind: issues.kind })
      .from(issues)
      .where(eq(issues.id, issueId));
    if (!issue) throw new OperationError('ISSUE_NOT_FOUND');
    return `Close the money issue ending ${issueId.slice(-6)} (${issue.kind.replaceAll('_', ' ')}) as: ${
      outcome ? OPS_ISSUE_OUTCOME_WORDS[outcome] : 'no outcome given'
    }${bankAndSignInChecked ? '. Bank and sign-in checked with the real owner' : ''}`;
  },
  act: async (tx, { issueId, outcome, bankAndSignInChecked }, context) => {
    const access = await readStaffAccess(tx, context.actorId);
    if (!access?.permissions.has('issues.resolve'))
      throw new OperationError('PERMISSION_NOT_HELD');
    const [issue] = await tx
      .select({ status: issues.status })
      .from(issues)
      .where(eq(issues.id, issueId));
    if (issue?.status !== 'open') throw new OperationError('ISSUE_RESOLVED');
    const closed = await resolveIssue(tx, {
      issueId,
      staffUserId: context.actorId,
      reason: context.reason,
      ...(outcome ? { outcome } : {}),
      ...(bankAndSignInChecked === undefined ? {} : { bankAndSignInChecked }),
      now: context.now,
    });
    return { resolved: true, ...closed };
  },
});

const feeChange = acting<{ profileId: string; feeBps: number | null }>({
  name: 'fee.change',
  permission: 'fees.manage',
  subjects: ({ profileId }, db) => pageOwner(db, profileId),
  target: ({ profileId }) => profileId,
  current: async (tx, { profileId }) => {
    const [page] = await tx
      .select({ feeBps: profiles.customFeeBps })
      .from(profiles)
      .where(eq(profiles.id, profileId));
    return page?.feeBps ?? null;
  },
  describe: async (tx, { profileId, feeBps }) =>
    `Set @${await handleOf(tx, profileId)}'s fee to ${
      feeBps === null ? 'the plan’s rate' : `${feeBps / 100}%`
    }`,
  act: (tx, { profileId, feeBps }, context) =>
    setAccountFee(tx, {
      staffUserId: context.actorId,
      profileId,
      feeBps,
      reason: context.reason,
    }).then(({ handle }) => ({ revalidateHandle: handle.toLowerCase() })),
});

const feeFree = acting<{ profileId: string; count: number }>({
  name: 'fee.free',
  permission: 'fees.manage',
  subjects: ({ profileId }, db) => pageOwner(db, profileId),
  target: ({ profileId }) => profileId,
  describe: async (tx, { profileId, count }) =>
    `Give @${await handleOf(tx, profileId)} ${count} fee-free tips`,
  act: (tx, { profileId, count }, context) =>
    grantFeeFreeTips(tx, {
      staffUserId: context.actorId,
      profileId,
      count,
      reason: context.reason,
    }),
});

/*
 * Paid Pro (ADR-0015): the monthly price. Pinned on the current price, so a change made while this
 * waited makes it stale. Nobody is its subject: it applies to every new month.
 */
/**
 * A price change in words, with its old price (owner, 13 Dec 2026): shown struck through, or no
 * longer shown. Without either the words are as before.
 */
function priceChangeWords(
  title: string,
  from: ProPriceRow | null,
  to: bigint,
  old: bigint | null,
): string {
  const oldWords =
    old !== null
      ? `, with ${nairaOf(old)} shown struck through`
      : from?.oldAmountMinor != null
        ? ', with no old price shown'
        : '';
  if (from?.amountMinor === to)
    return old !== null
      ? `Show ${nairaOf(old)} struck through next to the ${title} price of ${nairaOf(to)} a month, for new months only`
      : `Stop showing an old price next to the ${title} price of ${nairaOf(to)} a month, for new months only`;
  return `Change the ${title} price ${from ? `from ${nairaOf(from.amountMinor)} ` : ''}to ${nairaOf(to)} a month${oldWords}, for new months only`;
}

const proPriceChange = acting<{
  amountMinor: string;
  oldAmountMinor?: string | null;
}>({
  name: 'pro_price.change',
  permission: 'pro.price',
  target: () => 'pro_price',
  current: async (tx) => {
    const price = await currentProPrice(tx);
    return price
      ? { id: price.id, amountMinor: String(price.amountMinor) }
      : null;
  },
  describe: async (tx, { amountMinor, oldAmountMinor }) => {
    const to = checkedProPrice(amountMinor);
    const old = checkedOldPrice(oldAmountMinor, to);
    return priceChangeWords('Pro', await currentProPrice(tx), to, old);
  },
  act: (tx, { amountMinor, oldAmountMinor }, context) =>
    setProPrice(tx, {
      amountMinor: checkedProPrice(amountMinor),
      oldAmountMinor: checkedOldPrice(
        oldAmountMinor,
        checkedProPrice(amountMinor),
      ),
      staffUserId: context.actorId,
      approvedBy: context.approverId ?? null,
      reason: context.reason,
      now: context.now,
    }).then((set) => ({
      id: set.id,
      amountMinor: String(set.amountMinor),
    })),
});

/*
 * TipMe's share per plan (owner, 18 Nov 2026): the Free and Pro rates, for new quotes only. A money
 * change, so a second person decides. Pinned on the rates in force, so a change made while this
 * waited makes it stale. Nobody is its subject: it applies to every new quote.
 */
const planFeesChange = acting<{
  freeBps: string;
  proBps: string;
  confirmLargeChange?: boolean;
}>({
  name: PLAN_FEES_CHANGE_ACTION,
  permission: 'fees.manage',
  target: () => 'plan_fees',
  current: async (tx) => {
    const rates = await planFeeRatesInForce(tx);
    return {
      id: rates.row?.id ?? null,
      freeBps: String(rates.freeBps),
      proBps: String(rates.proBps),
    };
  },
  describe: async (tx, payload) => {
    const to = checkedPlanFeeRates(payload);
    const from = await planFeeRatesInForce(tx);
    // Asked at request time too, so a big move without the confirm never opens a request.
    requirePlanFeeConfirm(from, to, payload.confirmLargeChange);
    return `Change TipMe’s fee from Free ${percentOf(from.freeBps)} and Pro ${percentOf(from.proBps)} to Free ${percentOf(to.freeBps)} and Pro ${percentOf(to.proBps)}, for new tips only`;
  },
  act: (tx, payload, context) => {
    const to = checkedPlanFeeRates(payload);
    return setPlanFeeRates(tx, {
      ...to,
      staffUserId: context.actorId,
      approvedBy: context.approverId ?? null,
      reason: context.reason,
      now: context.now,
      confirmedLargeChange: payload.confirmLargeChange === true,
    }).then((set) => ({
      id: set.id,
      freeBps: String(set.freeBps),
      proBps: String(set.proBps),
    }));
  },
});

/* Fee waivers (spec 2026-11-23 §6) */

const FEE_WORDS = { tip: 'tip fee', withdrawal: 'withdrawal fee' } as const;
const KIND_WORDS = {
  individual: 'all individuals',
  business: 'all businesses',
  giving: 'all Giving accounts',
} as const;

/** Who the rule is for, in the words staff read: "@ada", "The Yellow Chilli", "all businesses". */
async function feeWaiverWho(tx: Tx, payload: FeeWaiverSetPayload) {
  if (payload.profileId !== undefined)
    return `@${await handleOf(tx, payload.profileId)}`;
  if (payload.businessId !== undefined)
    return (await opsBusinessName(tx, payload.businessId)).name;
  if (payload.organisationId !== undefined) {
    const [organisation] = await tx
      .select({ name: givingOrganisations.name })
      .from(givingOrganisations)
      .where(eq(givingOrganisations.id, payload.organisationId));
    if (!organisation)
      throw new OperationError('GIVING_ORGANISATION_NOT_FOUND');
    return organisation.name;
  }
  return KIND_WORDS[payload.kind];
}

/**
 * The approver's words (W11). They are stored when asked and compared on approval, so they read no
 * clock and no live figure: dates always carry the year, the start is the one requested (it begins
 * on approval if that is later, W3), and the cost is the estimate the asker confirmed. The "until"
 * date is the last Lagos day covered (R5).
 */
async function describeFeeWaiver(
  tx: Tx,
  payload: FeeWaiverSetPayload,
): Promise<string> {
  const who = await feeWaiverWho(tx, payload);
  const fee = FEE_WORDS[payload.fee];
  const when = [
    payload.startsAt !== undefined
      ? ` ${fromWordsWithYear(new Date(payload.startsAt))} (or on approval, if later)`
      : '',
    payload.endsAt !== undefined
      ? ` ${untilWordsWithYear(new Date(payload.endsAt))}`
      : payload.payer === 'tipme'
        ? ', with no end date'
        : '',
  ].join('');
  if (payload.payer === 'tipme') {
    const cost =
      payload.costEstimateMinor !== undefined &&
      feeWaiverNeedsCostConfirm(payload)
        ? ` (about ${nairaOf(BigInt(payload.costEstimateMinor))} a month, last 30 days)`
        : '';
    return `TipMe pays the ${fee} for ${who}${when}${cost}`;
  }
  const ends =
    payload.payer === 'inherit'
      ? `The ${fee} for ${who} follows the rule for ${KIND_WORDS[payload.kind]}${when}`
      : payload.scope === 'kind'
        ? `${KIND_WORDS[payload.kind].replace(/^all /, 'All ')} pay the ${fee} as normal${when}`
        : `${who} pays the ${fee} as normal, whatever the rule for ${KIND_WORDS[payload.kind]}${when}`;
  return `${ends}${await cancelledWords(tx, payload)}`;
}

/**
 * ", and the waiver set to start on 6 Dec 2026 is cancelled": the TipMe-pays rows an ending change
 * cancels (I4). The one clock read in these words: if such a waiver starts while the request waits,
 * the words change and the request must be asked again, since what it described has changed.
 */
async function cancelledWords(
  tx: Tx,
  payload: FeeWaiverSetPayload,
): Promise<string> {
  const now = new Date();
  const asked =
    payload.startsAt === undefined ? now : new Date(payload.startsAt);
  const scheduled = await scheduledWaiversEndedBy(
    tx,
    payload,
    asked.getTime() > now.getTime() ? asked : now,
  );
  if (scheduled.length === 0) return '';
  const days = scheduled.map((row) =>
    fromWordsWithYear(row.startsAt).replace(/^from /, ''),
  );
  const list =
    days.length === 1
      ? days[0]
      : `${days.slice(0, -1).join(', ')} and ${days.at(-1)}`;
  return days.length === 1
    ? `, and the waiver set to start on ${list} is cancelled`
    : `, and the waivers set to start on ${list} are cancelled`;
}

/** The payload if it is well formed, else null: subjects and target run before validation. */
const feeWaiverPayloadOrNull = (payload: unknown) => {
  try {
    return checkedFeeWaiverPayload(payload);
  } catch {
    return null;
  }
};

/*
 * Who pays the tip or withdrawal fee, by kind or for one account (spec 2026-11-23 §6): a money
 * change, so a second person decides, or a lone admin acts alone with the alert. Pinned on the
 * key's latest row, upcoming included (W10), so any change to the key makes a waiting request
 * stale. A page's owner, or anyone who runs or ran the business (R12), is its subject.
 */
const feeWaiverSet = acting<FeeWaiverSetPayload>({
  name: FEE_WAIVER_SET_ACTION,
  permission: 'fees.manage',
  subjects: async (raw, db) => {
    const payload = feeWaiverPayloadOrNull(raw);
    if (payload?.profileId !== undefined)
      return pageOwner(db, payload.profileId);
    if (payload?.businessId !== undefined)
      return payoutOwners(db, { businessId: payload.businessId });
    // The organisation's own owner can't approve a waiver for it (as for pages and businesses).
    if (payload?.organisationId !== undefined) {
      const ownerId = await givingOwnerUserId(db, payload.organisationId);
      return ownerId === null ? [] : [ownerId];
    }
    return [];
  },
  // Nor can anyone else who gives it access.
  interested: (raw, db) => {
    const organisationId = feeWaiverPayloadOrNull(raw)?.organisationId;
    return organisationId === undefined
      ? []
      : payoutOwners(db, { organisationId });
  },
  target: (raw) => {
    const payload = feeWaiverPayloadOrNull(raw);
    return payload ? feeWaiverTarget(payload) : 'fee_waiver:invalid';
  },
  current: async (tx, raw) => {
    const row = await latestRowOfKey(
      tx,
      feeWaiverKeyOf(checkedFeeWaiverPayload(raw)),
    );
    return row?.id ?? null;
  },
  describe: async (tx, raw) => {
    const payload = checkedFeeWaiverPayload(raw);
    // Asked at request time too, so a kind-wide waiver without the confirm never opens a request.
    requireFeeWaiverConfirm(payload);
    return describeFeeWaiver(tx, payload);
  },
  act: async (tx, raw, context) => {
    const payload = checkedFeeWaiverPayload(raw);
    // When asked, or acting alone: the figure confirmed is the live one. On approval the approver
    // confirms the figure they read, so a tip since then doesn't undo the approval.
    if (context.requestId == null)
      await requireFeeWaiverEstimateCurrent(tx, payload, context.now);
    const set = await setFeeWaiver(tx, {
      ...payload,
      staffUserId: context.actorId,
      approvedBy: context.approverId ?? null,
      reason: context.reason,
      now: context.now,
    });
    return {
      id: set.id,
      startsAt: set.startsAt.toISOString(),
      endsAt: set.endsAt?.toISOString() ?? null,
    };
  },
});

/*
 * Referral links (spec 2026-12-08 §8): taking a referral out of every count, and changing who it is
 * credited to, move commission numbers, so a second person decides. Neither the referred account
 * nor its referrer (nor, when moving it, the account it would go to) may decide. Pinned on the
 * referral's own row, so a change made while this waited makes it stale. The destination code is
 * `toCodeText`, not `toCode`: a payload key ending in "code" is refused as a possible secret.
 */
const referralStamp = async (tx: Tx, raw: { attributionId?: unknown }) => {
  const facts = await referralFacts(tx, raw.attributionId);
  return {
    codeId: facts.codeId,
    referrerUserId: facts.referrerUserId,
    excludedAt: facts.excludedAt,
  };
};

const referralTarget = (raw: { attributionId?: unknown }) =>
  typeof raw?.attributionId === 'string'
    ? `referral:${raw.attributionId}`
    : 'referral:invalid';

const referralExclude = acting<{ attributionId: string; reason: string }>({
  name: 'referral.exclude',
  permission: 'referrals.manage',
  subjects: async (raw, db) => {
    const facts = await referralFacts(db, raw?.attributionId).catch(() => null);
    return facts ? [facts.userId, facts.referrerUserId] : [];
  },
  target: referralTarget,
  current: (tx, raw) => referralStamp(tx, raw),
  describe: async (tx, raw) => {
    const facts = await referralFacts(tx, raw.attributionId);
    return `Exclude the referral of ${await referralLabel(tx, facts.id)} from every count. Stages already reached are kept but no longer counted, and its open flags are closed.`;
  },
  act: (tx, raw, context) =>
    excludeReferral(tx, {
      attributionId: raw.attributionId,
      reason: raw.reason,
      actorId: context.actorId,
      approverId: context.approverId ?? null,
      now: context.now,
    }),
});

const referralReassign = acting<{ attributionId: string; toCodeText: string }>({
  name: 'referral.reassign',
  permission: 'referrals.manage',
  subjects: async (raw, db) => {
    const facts = await referralFacts(db, raw?.attributionId).catch(() => null);
    if (!facts) return [];
    const target =
      typeof raw.toCodeText === 'string'
        ? await findLiveCode(db, raw.toCodeText)
        : null;
    return [
      facts.userId,
      facts.referrerUserId,
      ...(target ? [target.userId] : []),
    ];
  },
  target: referralTarget,
  current: (tx, raw) => referralStamp(tx, raw),
  describe: async (tx, raw) => {
    const facts = await referralFacts(tx, raw.attributionId);
    const code =
      typeof raw.toCodeText === 'string'
        ? raw.toCodeText.trim().toUpperCase()
        : '';
    return `Credit the referral of ${await referralLabel(tx, facts.id)} to code ${code} instead. The way it was recognised stays as it was.`;
  },
  act: (tx, raw, context) =>
    reassignReferral(tx, {
      attributionId: raw.attributionId,
      toCode: raw.toCodeText,
      // The reason the requester gave to the approval; the audit row carries it.
      reason: context.reason,
      actorId: context.actorId,
      approverId: context.approverId ?? null,
      now: context.now,
    }),
});

/*
 * What a card payment costs TipMe (owner, 26 Nov 2026), as the plan fee rates: a money change (it
 * decides where card is offered), so a second person decides, or a lone admin acts alone with the
 * alert. Pinned on the cost in force, so a change made while this waited makes it stale. Nobody is
 * its subject: it applies to every new checkout.
 */
const cardCostsChange = acting<{
  rateBps: number;
  fixedMinor: string;
  marginMinor: string;
}>({
  name: CARD_COSTS_CHANGE_ACTION,
  permission: 'fees.manage',
  target: () => 'card_costs',
  current: async (tx) => {
    const { cost, row } = await cardCostInForce(tx, new Date());
    return { id: row?.id ?? null, ...cardCostRecord(cost) };
  },
  describe: async (tx, payload) => {
    const to = checkedCardCostPayload(payload);
    const from = await cardCostAt(tx, new Date());
    return `Change the card cost from ${cardCostWords(from)} to ${cardCostWords(to)}, for new checkouts only`;
  },
  act: (tx, payload, context) =>
    setCardCosts(tx, {
      cost: checkedCardCostPayload(payload),
      actorId: context.actorId,
      approvedBy: context.approverId ?? null,
      reason: context.reason,
    }).then(() => cardCostRecord(checkedCardCostPayload(payload))),
});

/*
 * You collect's settings (plan Task 12, spec §9), as the plan fee rates: a money change, so a second
 * person decides (or a lone admin acts alone, with the alert). Pinned on the settings in force, so a
 * change made while this waited makes it stale. Nobody is its subject: it applies to everyone on
 * You collect from now.
 */
const collectSettingsChange = acting<Record<string, unknown>>({
  name: COLLECT_SETTINGS_CHANGE_ACTION,
  permission: 'fees.manage',
  target: () => 'collect_settings',
  current: async (tx) => {
    const settings = await collectSettingsInForce(tx);
    return { id: settings.rowId, ...collectSettingsPayload(settings) };
  },
  describe: async (tx, payload) =>
    describeCollectSettingsChange(
      await collectSettingsInForce(tx),
      checkedCollectSettings(payload),
    ),
  act: (tx, payload, context) =>
    setCollectSettings(tx, {
      values: checkedCollectSettings(payload),
      staffUserId: context.actorId,
      approvedBy: context.approverId ?? null,
      reason: context.reason,
      now: context.now,
    }),
});

/*
 * Staff's emergency pause of every collect transfer, and its resume (R11, spec §12.5): a new settings
 * row with `paused`, which the transfer machine reads before each row. Pinned on the pause as it
 * stands, so a request the pause has since moved past goes stale.
 */
const collectTransfersPaused = (paused: boolean) =>
  acting<Record<string, never>>({
    name: paused
      ? COLLECT_TRANSFERS_PAUSE_ACTION
      : COLLECT_TRANSFERS_RESUME_ACTION,
    permission: 'payments.repair',
    target: () => 'collect_transfers',
    current: async (tx) => {
      const settings = await collectSettingsInForce(tx);
      return { id: settings.rowId, paused: settings.paused };
    },
    describe: async () =>
      paused
        ? 'Pause every You collect transfer: held tips stay with TipMe until resumed'
        : 'Resume You collect transfers: held tips move to recipients again',
    act: (tx, _payload, context) =>
      setCollectTransfersPaused(tx, {
        paused,
        staffUserId: context.actorId,
        approvedBy: context.approverId ?? null,
        reason: context.reason,
        now: context.now,
      }),
  });

/*
 * You collect (plan Task 13, spec §2.1 "Name lock", §8): a recipient's verified legal name, changed
 * by support after checking it, with a second person. Pinned on the name in force, so a request the
 * name has moved past goes stale. The new name is in the payload only while it waits: the summary
 * names no one, and the decided request keeps the page alone.
 */
const collectNameChange = acting<{
  profileId: string;
  first?: string;
  last?: string;
}>({
  name: 'collect_name.change',
  permission: 'recoveries.manage',
  subjects: ({ profileId }, db) => pageOwner(db, profileId),
  target: ({ profileId }) => profileId,
  current: (tx, { profileId }) => collectNameStamp(tx, profileId),
  describe: async (tx, { profileId }) =>
    `Change @${await handleOf(tx, profileId)}’s verified name, as support checked it`,
  afterClose: ({ profileId }) => ({ profileId }),
  act: (tx, { profileId, first, last }, context) =>
    changeCollectLegalName(tx, {
      profileId,
      legalName: { first: first ?? '', last: last ?? '' },
      staffUserId: context.actorId,
      reason: context.reason,
      now: context.now,
      sealing: context.services?.sealing,
    }),
});

/*
 * Business Pro (plan Task A5): the business monthly price, exactly like `pro_price.change` but on
 * plan 'business'. Pinned on the current business price only, so a personal change never makes it
 * stale (and the other way round).
 */
const businessProPriceChange = acting<{
  amountMinor: string;
  oldAmountMinor?: string | null;
}>({
  name: 'business_pro_price.change',
  permission: 'pro.price',
  target: () => 'business_pro_price',
  current: async (tx) => {
    const price = await currentProPrice(tx, new Date(), 'business');
    return price
      ? { id: price.id, amountMinor: String(price.amountMinor) }
      : null;
  },
  describe: async (tx, { amountMinor, oldAmountMinor }) => {
    const to = checkedProPrice(amountMinor);
    const old = checkedOldPrice(oldAmountMinor, to);
    return priceChangeWords(
      'Business Pro',
      await currentProPrice(tx, new Date(), 'business'),
      to,
      old,
    );
  },
  act: async (tx, { amountMinor, oldAmountMinor }, context) => {
    const set = await setProPrice(tx, {
      amountMinor: checkedProPrice(amountMinor),
      oldAmountMinor: checkedOldPrice(
        oldAmountMinor,
        checkedProPrice(amountMinor),
      ),
      plan: 'business',
      staffUserId: context.actorId,
      approvedBy: context.approverId ?? null,
      reason: context.reason,
      now: context.now,
    });
    // Businesses that renew by themselves hear of it before the new price is charged (Task B2). The
    // old price shown beside it may change alone: that charges nobody differently.
    if (set.previousMinor !== null && set.previousMinor !== set.amountMinor)
      await queueBusinessProPriceNotices(tx, context.services?.sealing, {
        priceId: set.id,
        fromMinor: set.previousMinor,
        toMinor: set.amountMinor,
        now: context.now,
      });
    return { id: set.id, amountMinor: String(set.amountMinor) };
  },
});

/*
 * TipMe Giving (Task 13): the Giving Pro monthly price, exactly like `business_pro_price.change`
 * on plan 'giving'. There is no launch price (O3), so the first one reads "Set". Pinned on the
 * current giving price only, so a personal or business change never makes it stale.
 */
const givingProPriceChange = acting<{
  amountMinor: string;
  oldAmountMinor?: unknown;
}>({
  name: 'giving_pro_price.change',
  permission: 'pro.price',
  target: () => 'giving_pro_price',
  current: async (tx) => {
    const price = await currentProPrice(tx, new Date(), 'giving');
    return price
      ? { id: price.id, amountMinor: String(price.amountMinor) }
      : null;
  },
  describe: async (tx, { amountMinor, oldAmountMinor }) => {
    const to = checkedProPrice(amountMinor);
    // Giving Pro takes no old price (owner, 13 Dec 2026: personal and Business Pro only).
    if (oldAmountMinor !== undefined) throw new OperationError('INVALID_INPUT');
    const from = await currentProPrice(tx, new Date(), 'giving');
    return `${from ? `Change the Giving Pro price from ${nairaOf(from.amountMinor)}` : 'Set the Giving Pro price'} to ${nairaOf(to)} a month, for new months only`;
  },
  act: (tx, { amountMinor }, context) =>
    setProPrice(tx, {
      amountMinor: checkedProPrice(amountMinor),
      plan: 'giving',
      staffUserId: context.actorId,
      approvedBy: context.approverId ?? null,
      reason: context.reason,
      now: context.now,
    }).then((set) => ({
      id: set.id,
      amountMinor: String(set.amountMinor),
    })),
});

/**
 * Paid Pro, plan Task 9 (ruling 6): refund a card-paid Pro month, on the member's request, within
 * 14 days. A second person decides; neither the page's owner nor anyone behind its mailbox can.
 * Pinned on the payment's refund state, so a refund already asked or paid makes it stale. The run
 * only records the refund: the worker sends it, and only the partner's refund.paid ends Pro.
 */
const proRefund = acting<{ purchaseId: string }>({
  name: 'pro.refund',
  permission: 'payments.repair',
  subjects: async ({ purchaseId }, db) => {
    const facts = await proRefundFacts(db, purchaseId, new Date());
    // Whoever paid too, an owner still or not: the money goes back to their card.
    if (facts.businessId)
      return [
        ...new Set([
          ...(await openBusinessOwners(db, facts.businessId)),
          ...(facts.boughtBy ? [facts.boughtBy] : []),
        ]),
      ];
    return facts.profileId ? pageOwner(db, facts.profileId) : [];
  },
  target: ({ purchaseId }) => purchaseId,
  current: async (tx, { purchaseId }) => {
    const facts = await proRefundFacts(tx, purchaseId, new Date());
    return { refund: facts.refund?.status ?? null };
  },
  describe: async (tx, { purchaseId }) => {
    const facts = await proRefundFacts(tx, purchaseId, new Date());
    const paidOn = facts.paidAt
      ? facts.paidAt.toISOString().slice(0, 10)
      : 'an unknown day';
    return `Refund ${naira(facts.amountMinor ?? 0n)} of the ${facts.businessId ? 'Business Pro' : 'Pro'} card payment ending ${purchaseId.slice(-6)} (paid ${paidOn}) on the member's request. Their Pro month ends when the payment partner confirms the refund; the card fee isn't returned.`;
  },
  act: (tx, { purchaseId }, context) =>
    askProRefund(tx, {
      purchaseId,
      staffUserId: context.actorId,
      approvedBy: context.approverId ?? null,
      reason: context.reason,
      now: context.now,
    }),
});

/** "₦9,500 of a ₦10,000 tip", or in the dollars it was charged in: what goes back to the supporter. */
const refundWords = (facts: TipRefundFacts) =>
  facts.dollars
    ? `${dollarsText(facts.dollars.refundMinor)} of a ${dollarsText(facts.dollars.tipMinor)} tip from abroad (${naira(facts.grossMinor)})`
    : `${naira(facts.refundMinor)} of a ${naira(facts.grossMinor)} tip`;

/**
 * Staff "Refund tip" (owner, 14 Nov 2026): the supporter gets back the tip minus TipMe's fee, and
 * TipMe keeps its fee. A second person decides; neither the page's owner nor anyone behind its
 * mailbox can. Pinned on the tip's refund state, so a refund already asked, paid or taken back makes
 * it stale. The run only records the refund: the worker sends it, and only refund.paid books it.
 */
const tipRefund = acting<{ tipId: string }>({
  name: 'tip.refund',
  permission: 'payments.repair',
  subjects: async ({ tipId }, db) => {
    const facts = await tipRefundFacts(db, tipId);
    return facts.profileId ? pageOwner(db, facts.profileId) : [];
  },
  interested: ({ tipId }, db) => sharingBusiness(db, tipId),
  target: ({ tipId }) => tipId,
  current: async (tx, { tipId }) => {
    const facts = await tipRefundFacts(tx, tipId);
    return {
      refund: facts.refund?.status ?? null,
      refusal: facts.refusal,
      // You collect (Task 10): a plan that changed since asking makes it stale. Direct: unchanged.
      ...(facts.collect ? { plan: facts.collect.plan } : {}),
    };
  },
  describe: async (tx, { tipId }) => {
    const facts = await tipRefundFacts(tx, tipId);
    const page = facts.handle ? `@${facts.handle}` : 'a page';
    const sides = facts.businessName
      ? ` ${page} gives back ${naira(facts.personMinor)} and ${facts.businessName} ${naira(facts.businessMinor)}.`
      : '';
    return `Refund ${refundWords(facts)} to ${page} (tip ending ${tipId.slice(-6)}): the tip minus TipMe's fee.${facts.dollars ? ` ${page} gives back ${naira(facts.personMinor)}.` : sides} TipMe keeps its ${naira(facts.feeMinor)} fee. Sent once a second person approves; booked when the payment partner confirms it.`;
  },
  act: async (tx, { tipId }, context) => {
    // A money switch: approved after it was turned off, nothing is recorded (as tip.reverse).
    if (!(await readFeatureSwitch(tx, 'tip_refunds')))
      throw new OperationError('TIP_REFUND_REFUSED', 'switched_off');
    return askTipRefund(tx, {
      tipId,
      staffUserId: context.actorId,
      approvedBy: context.approverId ?? null,
      reason: context.reason,
      now: context.now,
    });
  },
});

/**
 * You collect (plan Task 10, spec §6.1 case 3): a collect tip whose recipient (or business) no longer
 * has all of their part to give back. Going ahead is this serious action: a second person decides
 * that TipMe absorbs up to the gap from its own balance. Pinned on the plan and the gap, so money
 * that moved since asking makes it stale. What can still be taken back is, first.
 */
const tipRefundAbsorbGap = acting<{ tipId: string }>({
  name: 'tip_refund.absorb_gap',
  permission: 'payments.repair',
  subjects: async ({ tipId }, db) => {
    const facts = await tipRefundFacts(db, tipId);
    return facts.profileId ? pageOwner(db, facts.profileId) : [];
  },
  interested: ({ tipId }, db) => sharingBusiness(db, tipId),
  target: ({ tipId }) => tipId,
  current: async (tx, { tipId }) => {
    const facts = await tipRefundFacts(tx, tipId);
    return {
      refund: facts.refund?.status ?? null,
      refusal: facts.refusal,
      plan: facts.collect?.plan ?? null,
      gap: facts.collect ? String(facts.collect.gapMinor) : null,
    };
  },
  describe: async (tx, { tipId }) => {
    const facts = await tipRefundFacts(tx, tipId);
    const page = facts.handle ? `@${facts.handle}` : 'a page';
    const gap = facts.collect?.gapMinor ?? 0n;
    return `Refund ${refundWords(facts)} to ${page} (tip ending ${tipId.slice(-6)}) from TipMe's own balance, although up to ${naira(gap)} of it can't be taken back from the recipients first: TipMe absorbs that as a loss. What can still be taken back is, before the refund is sent. TipMe keeps its ${naira(facts.feeMinor)} fee.`;
  },
  act: async (tx, { tipId }, context) => {
    if (!(await readFeatureSwitch(tx, 'tip_refunds')))
      throw new OperationError('TIP_REFUND_REFUSED', 'switched_off');
    return askTipRefund(tx, {
      tipId,
      staffUserId: context.actorId,
      approvedBy: context.approverId ?? null,
      reason: context.reason,
      now: context.now,
      absorbGap: true,
    });
  },
});

/**
 * You collect (plan Task 10, fix round 2, RI1): money a failed refund of a collect tip took back from
 * the recipient goes back to them (a `return` transfer from TipMe's balance to their account). A
 * second person decides. Pinned on what is held, so a change since asking makes it stale.
 */
const tipRefundReturn = acting<{ tipId: string }>({
  name: 'tip_refund.return',
  permission: 'payments.repair',
  subjects: async ({ tipId }, db) => {
    const facts = await tipRefundFacts(db, tipId);
    return facts.profileId ? pageOwner(db, facts.profileId) : [];
  },
  interested: ({ tipId }, db) => sharingBusiness(db, tipId),
  target: ({ tipId }) => tipId,
  current: async (tx, { tipId }) => {
    const facts = await tipRefundFacts(tx, tipId);
    return {
      refund: facts.refund?.status ?? null,
      refusal: facts.refusal,
      held: String(facts.heldMinor),
      businessHeld: String(facts.businessHeldMinor),
    };
  },
  describe: async (tx, { tipId }) => {
    const facts = await tipRefundFacts(tx, tipId);
    const page = facts.handle ? `@${facts.handle}` : 'the page';
    const tip = `a tip to ${page} (tip ending ${tipId.slice(-6)})`;
    const person =
      facts.heldMinor > 0n
        ? `Return ${naira(facts.heldMinor)} that a failed refund of ${tip} took back: TipMe sends it from its own balance to their account with our payment partner (Bachs), and it is theirs to withdraw again.`
        : '';
    const business =
      facts.businessHeldMinor > 0n
        ? `Return ${naira(facts.businessHeldMinor)} that a failed refund of ${tip} pulled back from ${facts.businessName ?? 'the business'}: TipMe sends it from its own balance to the business's account with our payment partner (Bachs).`
        : '';
    return `${[person, business].filter(Boolean).join(' ')} No refund is made.`;
  },
  act: async (tx, { tipId }, context) => {
    if (!(await readFeatureSwitch(tx, 'tip_refunds')))
      throw new OperationError('TIP_REFUND_REFUSED', 'switched_off');
    return returnHeldRefundMoney(tx, { tipId, now: context.now });
  },
});

/*
 * You collect staff screens (plan Task 15, spec §9): each money action waits for a second person
 * holding `collect.manage`, pinned on the row as it stood when asked, and refused at the run if the
 * money has moved on since (COLLECT_ACTION_REFUSED). The recipient can't decide one about their own
 * page.
 */

const transferOwner = async (db: Database | Tx, transferId: string) => {
  const row = await collectTransferForStaff(db, transferId);
  if (!row) return [];
  // A gift's transfer is its organisation's: its own admins can't decide it either. An app's fee
  // is its owner's (step 9): they can't decide it.
  if (row.oauthAppId !== null) return appOwner(db, row.oauthAppId);
  return row.giftId === null
    ? pageOwner(db, row.profileId)
    : givingOrganisationPeople(db, row.organisationId);
};

const appOwner = async (db: Database | Tx, oauthAppId: string) => {
  const [app] = await db
    .select({ userId: oauthApps.ownerUserId })
    .from(oauthApps)
    .where(eq(oauthApps.id, oauthAppId));
  return app ? [app.userId] : [];
};

const appNameOf = async (db: Database | Tx, oauthAppId: string) => {
  const [app] = await db
    .select({ name: oauthApps.name })
    .from(oauthApps)
    .where(eq(oauthApps.id, oauthAppId));
  return app?.name ?? 'an app';
};

const organisationNameOf = async (
  db: Database | Tx,
  organisationId: string,
) => {
  const [organisation] = await db
    .select({ name: givingOrganisations.name })
    .from(givingOrganisations)
    .where(eq(givingOrganisations.id, organisationId));
  return organisation?.name ?? 'an organisation';
};

const TRANSFER_WORDS: Record<string, string> = {
  share: 'transfer to',
  back: 'transfer back to',
  return: 'return to',
  sweep: 'transfer from the old account of',
  moved: 'old balance sent on to',
};

const transferWords = async (db: Database | Tx, transferId: string) => {
  const row = await collectTransferForStaff(db, transferId);
  if (!row) return 'a transfer that no longer exists';
  const who =
    row.oauthAppId !== null
      ? `the app ${await appNameOf(db, row.oauthAppId)}`
      : row.giftId === null
        ? `@${await handleOf(db, row.profileId)}`
        : await organisationNameOf(db, row.organisationId);
  return `the ${naira(row.amountMinor)} ${TRANSFER_WORDS[row.kind] ?? 'transfer to'} ${who} (group ${row.idempotencyKey})`;
};

const disputeOwner = async (db: Database | Tx, disputeId: string) => {
  const [row] = await db
    .select({ profileId: tips.profileId })
    .from(disputes)
    .innerJoin(tips, eq(tips.id, disputes.tipId))
    .where(eq(disputes.id, disputeId));
  return row?.profileId ? pageOwner(db, row.profileId) : [];
};

const disputeWords = async (db: Database | Tx, disputeId: string) => {
  const [row] = await db
    .select({
      amountMinor: disputes.amountMinor,
      dollarMinor: disputes.dollarMinor,
      partnerDisputeId: disputes.partnerDisputeId,
      respondBy: disputes.respondBy,
      profileId: tips.profileId,
    })
    .from(disputes)
    .innerJoin(tips, eq(tips.id, disputes.tipId))
    .where(eq(disputes.id, disputeId));
  if (!row) return { what: 'a dispute that no longer exists', respondBy: null };
  return {
    what: `the ${row.dollarMinor ? dollarsText(row.dollarMinor) : naira(row.amountMinor)} dispute ${row.partnerDisputeId} on a tip to @${row.profileId ? await handleOf(db, row.profileId) : 'a page'}`,
    respondBy: row.respondBy,
  };
};

const collectTransferRetry = acting<{ transferId: string }>({
  name: 'collect_transfer.retry',
  permission: 'collect.manage',
  subjects: ({ transferId }, db) => transferOwner(db, transferId),
  target: ({ transferId }) => transferId,
  current: (tx, { transferId }) => collectTransferStamp(tx, transferId),
  describe: async (tx, { transferId }) =>
    `Retry ${await transferWords(tx, transferId)}: it leaves review and is sent again with the same key, after the partner dashboard was checked for its group`,
  act: (tx, { transferId }, context) =>
    retryTransferInReview(tx, { transferId, now: context.now }),
});

/** What `prepare` found at the partner for a record-as-paid: the transfer that paid. */
type ReadBack = { transferRef: string };

const collectTransferRecordPaid = acting<{ transferId: string }>({
  name: 'collect_transfer.record_paid',
  permission: 'collect.manage',
  subjects: ({ transferId }, db) => transferOwner(db, transferId),
  target: ({ transferId }) => transferId,
  current: (tx, { transferId }) => collectTransferStamp(tx, transferId),
  // P24–P27: only the partner's read-back by the transfer's group proves it moved. Read before the
  // transaction, each time (asking and approving alike): one transfer in the group, paid, for this
  // amount and currency, or nothing is recorded.
  prepare: async (db, { transferId }, input): Promise<ReadBack> => {
    const row = await collectTransferForStaff(db, transferId);
    if (
      !row ||
      row.status !== 'review' ||
      row.reviewReason !== 'provider' ||
      !row.accountReference
    )
      throw new OperationError('COLLECT_ACTION_REFUSED', 'not_in_review');
    const reader = servicesOf(input).collectReader?.(row.provider);
    if (!reader) throw new OperationError('COLLECT_READ_BACK_UNCONFIRMED');
    let listed: Awaited<ReturnType<typeof reader.listAccountTransfers>>;
    try {
      listed = await reader.listAccountTransfers(row.accountReference);
    } catch {
      throw new OperationError('COLLECT_READ_BACK_UNCONFIRMED');
    }
    const ours = listed.filter((t) => t.group === row.idempotencyKey);
    const [found] = ours;
    if (
      ours.length !== 1 ||
      !found ||
      found.status !== 'paid' ||
      found.amountMinor !== row.amountMinor ||
      found.currency !== row.currency
    )
      throw new OperationError('COLLECT_READ_BACK_UNCONFIRMED');
    return { transferRef: found.transferRef };
  },
  describe: async (tx, { transferId }) =>
    `Record ${await transferWords(tx, transferId)} as paid: the partner shows it paid in its group for this amount, so it is booked as moved, once`,
  act: (tx, { transferId }, context) => {
    const facts = context.facts as ReadBack | undefined;
    if (!facts?.transferRef)
      throw new OperationError('COLLECT_READ_BACK_UNCONFIRMED');
    return recordReviewTransferPaid(tx, {
      transferId,
      transferRef: facts.transferRef,
      now: context.now,
      staffUserId: context.actorId,
      reason: context.reason,
    });
  },
});

const collectDisputeReleaseHold = acting<{ disputeId: string }>({
  name: 'collect_dispute.release_hold',
  permission: 'collect.manage',
  subjects: ({ disputeId }, db) => disputeOwner(db, disputeId),
  target: ({ disputeId }) => disputeId,
  current: async (tx, { disputeId }) => {
    const [row] = await tx
      .select({
        status: disputes.status,
        settledAt: disputes.settledAt,
        heldMinor: disputes.heldMinor,
        shareStep: disputes.shareStep,
      })
      .from(disputes)
      .where(eq(disputes.id, disputeId));
    return row
      ? {
          status: row.status,
          settled: row.settledAt !== null,
          held: String(row.heldMinor),
          shareStep: row.shareStep,
        }
      : null;
  },
  describe: async (tx, { disputeId }) =>
    `Release the hold on ${(await disputeWords(tx, disputeId)).what}, closed without a ruling, before its 14 days end: no refund of the tip is in progress or used it, and the money goes on to the recipient`,
  act: (tx, { disputeId }, context) =>
    releaseDisputeHold(tx, { disputeId, now: context.now }),
});

const collectDisputeEvidence = acting<{ disputeId: string; text?: string }>({
  name: 'collect_dispute.evidence',
  permission: 'collect.manage',
  subjects: ({ disputeId }, db) => disputeOwner(db, disputeId),
  target: ({ disputeId }) => disputeId,
  current: (tx, { disputeId }) => disputeEvidenceStamp(tx, disputeId),
  describe: async (tx, { disputeId }) => {
    const { what, respondBy } = await disputeWords(tx, disputeId);
    const stamp = await disputeEvidenceStamp(tx, disputeId);
    return `Submit evidence for ${what} to our payment partner (Bachs), with ${stamp?.files ?? 0} file(s)${respondBy ? `, before ${respondBy.toISOString().slice(0, 16).replace('T', ' ')} UTC` : ''}. It is submitted once and can't be changed after.`;
  },
  afterClose: ({ disputeId }) => ({ disputeId }),
  act: (tx, { disputeId, text }, context) =>
    askDisputeEvidence(tx, { disputeId, text: text ?? '', now: context.now }),
});

const collectSameBankClear = acting<{ profileId: string }>({
  name: 'collect_same_bank.clear',
  permission: 'collect.manage',
  subjects: ({ profileId }, db) => pageOwner(db, profileId),
  target: ({ profileId }) => profileId,
  current: (tx, { profileId }) => sameBankStamp(tx, profileId),
  describe: async (tx, { profileId }) =>
    `Clear the shared bank account hold on @${await handleOf(tx, profileId)}: staff checked the account, its issues are resolved, its held transfers go back to the queue and a hold on its withdrawals for the shared account is lifted (any other hold stays)`,
  act: (tx, { profileId }, context) =>
    clearSameBankHold(tx, {
      profileId,
      staffUserId: context.actorId,
      reason: context.reason,
      sealing: context.services?.sealing,
      now: context.now,
    }),
});

/** The page a bank-name review is about, or a refusal when there is no such review. */
async function bankNameReviewPage(db: Database | Tx, reviewId: string) {
  const profileId = await bankNameReviewProfile(db, reviewId);
  if (!profileId)
    throw new OperationError('COLLECT_ACTION_REFUSED', 'no_review');
  return profileId;
}

/**
 * Spec 2026-12-09 §3.4, BC-7: approving a bank-name review lifts its hold, which can let money leave
 * (other holds and the partner's own check still apply), so a second person decides. Pinned on the
 * review's state and its bank: a re-add (which supersedes it) or another decision after asking makes
 * the approval stale.
 */
const collectBankNameApprove = acting<{ reviewId: string }>({
  name: 'collect_bank_name.approve',
  permission: 'bank_names.review',
  subjects: async ({ reviewId }, db) => {
    const profileId = await bankNameReviewProfile(db, reviewId);
    return profileId ? pageOwner(db, profileId) : [];
  },
  target: ({ reviewId }) => reviewId,
  current: (tx, { reviewId }) => bankNameReviewStamp(tx, reviewId),
  describe: async (tx, { reviewId }) =>
    `Approve the bank account on @${await handleOf(tx, await bankNameReviewPage(tx, reviewId))} for its bank-name check: its bank-name hold is lifted`,
  act: (tx, { reviewId }, context) =>
    approveBankNameReview(tx, {
      reviewId,
      staffUserId: context.actorId,
      reason: context.reason,
      now: context.now,
    }),
});

const tipRefundRecordPaid = acting<{ tipId: string }>({
  name: 'tip_refund.record_paid',
  permission: 'collect.manage',
  subjects: async ({ tipId }, db) => {
    const facts = await tipRefundFacts(db, tipId);
    return facts.profileId ? pageOwner(db, facts.profileId) : [];
  },
  interested: ({ tipId }, db) => sharingBusiness(db, tipId),
  target: ({ tipId }) => tipId,
  current: async (tx, { tipId }) => {
    const facts = await tipRefundFacts(tx, tipId);
    return {
      refusal: facts.refusal,
      unbooked: String(facts.unbookedMinor),
      // I2: a return to the recipient starting or finishing since asking makes it stale.
      returning: (await recoveredOnTip(tx, tipId)).returning,
    };
  },
  describe: async (tx, { tipId }) => {
    const facts = await tipRefundFacts(tx, tipId);
    const page = facts.handle ? `@${facts.handle}` : 'a page';
    return `Book the ${facts.unbookedDollarMinor ? dollarsText(facts.unbookedDollarMinor) : naira(facts.unbookedMinor)} refund our payment partner (Bachs) paid on a tip to ${page} (tip ending ${tipId.slice(-6)}) that TipMe didn't book: from what TipMe still holds for the tip, and TipMe absorbs the rest. Booked once.`;
  },
  act: (tx, { tipId }, context) =>
    recordUnbookedRefund(tx, {
      tipId,
      staffUserId: context.actorId,
      reason: context.reason,
      now: context.now,
    }),
});

/* TipMe for businesses */

/**
 * Verifying makes a business's printed codes live (PR B2). Pinned on its status and slug: a slug
 * corrected, or the business suspended, after asking makes the approval stale. The business's own
 * managers can't decide it, even when they are staff.
 */
const businessVerify = acting<{ businessId: string }>({
  name: 'business.verify',
  permission: 'businesses.manage',
  subjects: ({ businessId }, db) => businessManagerUsers(db, businessId),
  target: ({ businessId }) => businessId,
  current: (tx, { businessId }) => businessVerifyFacts(tx, businessId),
  describe: async (tx, { businessId }) => {
    const facts = await opsBusinessName(tx, businessId);
    return `Verify ${facts.name} (usetipme.xyz/b/${facts.slug}) so its codes go live.`;
  },
  act: (tx, { businessId }, context) =>
    verifyBusiness(tx, {
      businessId,
      staffUserId: context.actorId,
      reason: context.reason,
      now: context.now,
    }).then(({ slug }) => ({ revalidateBusiness: slug })),
});

/*
 * Approving a business's bank whose name didn't match the business's lets its money leave, so a second
 * person decides, as for a page and an organisation. Pinned on the review's state and its bank: a bank
 * added again, or another decision, after asking makes the approval stale. The business's own managers
 * can't ask for or decide it, even when they are staff.
 */
const businessBankNameApprove = acting<{ reviewId: string }>({
  name: BUSINESS_BANK_NAME_APPROVE_ACTION,
  permission: 'bank_names.review',
  subjects: async ({ reviewId }, db) => {
    const businessId = await businessBankNameReviewBusiness(db, reviewId);
    return businessId ? businessManagerUsers(db, businessId) : [];
  },
  target: ({ reviewId }) => reviewId,
  current: (tx, { reviewId }) => businessBankNameReviewStamp(tx, reviewId),
  describe: async (tx, { reviewId }) => {
    const businessId = await businessBankNameReviewBusiness(tx, reviewId);
    if (!businessId)
      throw new OperationError('COLLECT_ACTION_REFUSED', 'no_review');
    const { name } = await opsBusinessName(tx, businessId);
    return `Approve the bank account of ${name} for its bank-name check: withdrawals to it are allowed`;
  },
  act: (tx, { reviewId }, context) =>
    approveBusinessBankNameReview(tx, {
      reviewId,
      staffUserId: context.actorId,
      reason: context.reason,
      now: context.now,
    }),
});

/**
 * Owner, 28 Dec 2026: one business may withdraw more in a day than the rest, or goes back to the usual
 * limit. More money can leave at once, so a second person decides. Pinned on the limit in force, so
 * a change made while this waited makes it stale. The business's own managers can't ask for or
 * decide it, even when they are staff.
 */
const businessDailyLimit = acting<{
  businessId: string;
  dailyLimitMinor: string | null;
}>({
  name: BUSINESS_DAILY_LIMIT_ACTION,
  permission: 'businesses.manage',
  subjects: ({ businessId }, db) => businessManagerUsers(db, businessId),
  target: ({ businessId }) => businessId,
  current: async (tx, { businessId }) => {
    const { limitMinor, own } = await businessDailyLimitOf(tx, businessId);
    return { limit: String(limitMinor), own };
  },
  describe: async (tx, { businessId, dailyLimitMinor }) => {
    const { name } = await opsBusinessName(tx, businessId);
    const from = await businessDailyLimitOf(tx, businessId);
    const to = checkedDailyLimit(dailyLimitMinor);
    return to === null
      ? `Put ${name} back on the usual daily withdrawal limit, ${naira(BUSINESS_DAILY_LIMIT_MINOR)} (now ${naira(from.limitMinor)})`
      : `Let ${name} withdraw up to ${naira(to)} a day (now ${naira(from.limitMinor)})`;
  },
  act: (tx, { businessId, dailyLimitMinor }, context) =>
    setBusinessDailyLimit(tx, {
      businessId,
      dailyLimitMinor: checkedDailyLimit(dailyLimitMinor),
      staffUserId: context.actorId,
      approvedBy: context.approverId ?? null,
      reason: context.reason,
      now: context.now,
    }),
});

/**
 * Owner, 1 Jan 2027 (ADR-0030): a verified business's new name. Its badge says TipMe checked it, so a
 * second person decides, as for verifying it. Pinned on both names and where the change stands: one taken
 * back, or another name since, makes it stale. The business's own managers can't ask for or decide it.
 */
const businessRename = acting<{ businessId: string; changeId: string }>({
  name: BUSINESS_RENAME_ACTION,
  permission: 'businesses.manage',
  subjects: ({ businessId }, db) => businessManagerUsers(db, businessId),
  target: ({ changeId }) => changeId,
  current: (tx, payload) => businessNameFacts(tx, payload),
  describe: async (tx, payload) => {
    const facts = await businessNameFacts(tx, payload);
    if (!facts) throw new OperationError('INVALID_INPUT');
    return `Give ${facts.from} its new name, ${facts.to}. Customers see it straight away.`;
  },
  act: (tx, { businessId, changeId }, context) => {
    if (!context.services) throw new OperationError('INVALID_INPUT');
    return approveBusinessName(tx, {
      businessId,
      changeId,
      staffUserId: context.actorId,
      reason: context.reason,
      now: context.now,
      sealing: context.services.sealing,
    }).then(({ slug }) => ({ revalidateBusiness: slug }));
  },
});

/**
 * Owner, 1 Jan 2027 (ADR-0016's amendment): offering someone on an older account a move to You collect.
 * Approving it only makes the offer: they decide. Pinned on the mode, the account and the last offer.
 */
const collectMoveOffer = acting<{
  profileId: string;
  provider: string;
  environment: 'sandbox' | 'live';
}>({
  name: COLLECT_MOVE_ACTION,
  permission: 'collect.manage',
  subjects: async ({ profileId }, db) => {
    const [page] = await db
      .select({ userId: profiles.userId })
      .from(profiles)
      .where(eq(profiles.id, profileId));
    return page?.userId ? [page.userId] : [];
  },
  target: ({ profileId }) => profileId,
  current: (tx, { profileId }) => collectMoveFacts(tx, { profileId }),
  describe: async (tx, { profileId }) =>
    `Offer @${await handleOf(tx, profileId)} a move to You collect. They decide, and nothing changes until they accept.`,
  act: (tx, { profileId, provider, environment }, context) =>
    offerCollectMove(tx, {
      profileId,
      provider,
      environment,
      staffUserId: context.actorId,
      approverId: context.approverId ?? null,
      requestId: context.requestId ?? null,
      reason: context.reason,
      now: context.now,
      sealing: servicesOf(context).sealing,
    }),
});

/**
 * Owner-change lock (owner, 14 Nov 2026): an owner never removes another owner; TipMe does, with
 * a written reason and a second person, until the removal procedure (plan #204, Phase E) ships.
 * Pinned on the seat, so an owner stepping down after asking makes it stale. Never the last owner.
 * Nobody who runs the business can ask or decide it, even when they are staff.
 */
const businessOwnerRemove = acting<{ businessId: string; managerId: string }>({
  name: 'business.owner_remove',
  permission: 'businesses.manage',
  subjects: ({ businessId }, db) => businessManagerUsers(db, businessId),
  target: ({ managerId }) => managerId,
  current: (tx, { businessId, managerId }) =>
    businessOwnerSeatFacts(tx, businessId, managerId),
  describe: (tx, { businessId, managerId }) =>
    describeOwnerRemoval(tx, businessId, managerId),
  act: (tx, { businessId, managerId }, context) => {
    if (!context.services) throw new OperationError('INVALID_INPUT');
    return removeBusinessOwner(tx, {
      businessId,
      managerId,
      staffUserId: context.actorId,
      reason: context.reason,
      now: context.now,
      sealing: context.services.sealing,
    });
  },
});

/* TipMe Giving */

/**
 * Verifying lets an organisation take gifts (plan 2026-11-26, Task 5). Pinned on its status and
 * slug, as `business.verify` is, and on the name and type TipMe checks (ruling G-R27) and the
 * submission being decided: a change to any after asking makes the approval stale. The
 * organisation's own admins can't ask for or decide it, even when they are staff.
 */
const givingVerify = acting<{ organisationId: string }>({
  name: 'giving.verify',
  permission: 'giving.manage',
  subjects: ({ organisationId }, db) =>
    givingOrganisationPeople(db, organisationId),
  target: ({ organisationId }) => organisationId,
  current: (tx, { organisationId }) => givingVerifyFacts(tx, organisationId),
  describe: (tx, { organisationId }) =>
    describeGivingVerify(tx, organisationId),
  act: (tx, { organisationId }, context) =>
    verifyGivingOrganisation(tx, {
      organisationId,
      staffUserId: context.actorId,
      reason: context.reason,
      now: context.now,
      sealing: servicesOf(context).sealing,
    }).then(({ slug }) => ({ slug, revalidateGiving: slug })),
});

const opsBusinessName = async (db: Database | Tx, businessId: string) => {
  const [row] = await db
    .select({ name: businesses.name, slug: businesses.slug })
    .from(businesses)
    .where(eq(businesses.id, businessId));
  if (!row) throw new OperationError('BUSINESS_NOT_FOUND');
  return row;
};
/* Business release 2: reversals (Q7, Q8) */

export interface TipReversePayload {
  /** The open `payment_reversed` issue the partner's refund or chargeback raised. */
  issueId: string;
  tipId: string;
  /** The partner's refund or dispute (`refund.<id>`), as the issue names it: one reversal each. */
  partnerReversalId: string;
  /** Minor units, as a decimal string (JSON has no bigint). */
  refundedMinor: string;
}

const naira = (minor: bigint) =>
  `NGN ${(minor / 100n).toLocaleString('en-NG')}.${(minor % 100n).toString().padStart(2, '0')}`;

/** Why a reversal was refused, in words for the issue's notes (never a balance or a name). */
const REVERSAL_REFUSALS: Record<string, string> = {
  already_reversed_this:
    'Reversal refused: this refund or dispute was already reversed. Nothing was posted. A separate refund or dispute from the partner opens its own issue.',
  not_paid_yet:
    'Reversal refused: the partner has not reported this refund as paid. Nothing was posted. Wait for it to be paid.',
  amount_differs:
    'Reversal refused: the amount entered differs from what the partner reports this refund gave back. Nothing was posted. Check the partner’s dashboard.',
  flags_off:
    'Reversal refused: business shares are switched off, so TipMe books no reversal. Nothing was posted.',
  already_reversed:
    'Reversal refused: everything this tip paid was already taken back by an earlier refund or chargeback. Nothing was posted.',
  more_than_left:
    'Reversal refused: the amount is more than what is left of this tip after earlier refunds or chargebacks. Nothing was posted. Check the partner’s dashboard for what this event took back.',
  not_paid:
    'Reversal refused: this tip has no payment in the ledger. Nothing was posted.',
};

/**
 * Staff take back a refunded or charged-back tip, every line of it: the person's part and any
 * business's part (Q7). Never automatic: only from the partner's own `payment_reversed` issue, after
 * checking the partner's dashboard, because the event doesn't say whether a refund is partial. It
 * posts even after the money was withdrawn (Q8). It moves no money at the partner: TipMe records it.
 */
const tipReverse = acting<TipReversePayload>({
  name: 'tip.reverse',
  permission: 'payments.repair',
  // Neither the person tipped nor anyone running the business can decide their own reversal.
  subjects: async ({ tipId }, db) => {
    const [tip] = await db
      .select({
        profileId: tips.profileId,
        businessId: tipBusinessShares.businessId,
      })
      .from(tips)
      .leftJoin(tipBusinessShares, eq(tipBusinessShares.tipId, tips.id))
      .where(eq(tips.id, tipId));
    const managers = tip?.businessId
      ? await db
          .select({ userId: businessManagers.userId })
          .from(businessManagers)
          .where(eq(businessManagers.businessId, tip.businessId))
      : [];
    return [
      ...(tip?.profileId ? await pageOwner(db, tip.profileId) : []),
      ...managers.map(({ userId }) => userId),
    ];
  },
  target: ({ tipId }) => tipId,
  // Pinned to the tip's status and to how much of it was already taken back.
  current: async (tx, { tipId }) => {
    const [tip] = await tx
      .select({ status: tips.status })
      .from(tips)
      .where(eq(tips.id, tipId));
    return {
      status: tip?.status ?? null,
      reversedMinor: (await reversalsOf(tx, tipId)).reversedMinor.toString(),
    };
  },
  // The approver sees what earlier refunds or disputes already took back (R2-A review finding 1).
  describe: async (tx, { tipId, refundedMinor }) => {
    const { count, reversedMinor } = await reversalsOf(tx, tipId);
    const earlier =
      count === 0
        ? 'Nothing was taken back from this tip before'
        : `Already taken back from this tip: ${naira(reversedMinor)} in ${count} reversal${count === 1 ? '' : 's'}`;
    return `Reverse ${naira(BigInt(refundedMinor))} of the tip ending ${tipId.slice(-6)}, as the payment partner refunded or charged it back: the person's part and any business's part, in proportion. ${earlier}`;
  },
  act: async (tx, payload, context) => {
    const [issue] = await tx
      .select({
        kind: issues.kind,
        status: issues.status,
        subject: issues.subject,
      })
      .from(issues)
      .where(eq(issues.id, payload.issueId));
    if (!issue) throw new OperationError('ISSUE_NOT_FOUND');
    if (issue.status !== 'open') throw new OperationError('ISSUE_RESOLVED');
    if (
      issue.kind !== 'payment_reversed' ||
      issue.subject.tipId !== payload.tipId
    )
      throw new OperationError('INVALID_INPUT');
    // Every refunded or charged-back tip is reversed, whatever the release 2 flags (owner, 12 Nov
    // 2026: money never moves without its posting). The shares flag gates only what is about a
    // share: the worker moves a business's share back only while it is on.
    // Each partner refund or dispute is reversed once; a second request for it is refused.
    if (await alreadyReversed(tx, payload.partnerReversalId))
      throw new OperationError('TIP_NOT_REVERSIBLE', 'already_reversed_this');
    // A paid refund is reversed for exactly what the partner says it gave back, with its own fee;
    // staff enter the amount from the partner's dashboard, and it must match.
    const { refundState, refundedMinor, refundFeeMinor } = issue.subject;
    if (
      issue.subject.partnerReversalId !== payload.partnerReversalId ||
      (payload.partnerReversalId.startsWith('refund.') &&
        (refundState !== 'paid' || !refundedMinor))
    )
      throw new OperationError('TIP_NOT_REVERSIBLE', 'not_paid_yet');
    if (refundedMinor && refundedMinor !== payload.refundedMinor)
      throw new OperationError('TIP_NOT_REVERSIBLE', 'amount_differs');
    const result = await reverseTip(tx, {
      tipId: payload.tipId,
      partnerReversalId: payload.partnerReversalId,
      refundFeeMinor: BigInt(refundFeeMinor ?? '0'),
      refundedMinor: BigInt(payload.refundedMinor),
      now: context.now,
    });
    return {
      reversed: true as const,
      posted: result.created,
      belowZero: result.belowZero.length > 0,
    };
  },
  // A refusal says why on the issue, so the next person sees it was tried (and nothing posted).
  afterRefusal: async (db, { issueId }, { detail }, check) => {
    const text = detail ? REVERSAL_REFUSALS[detail] : undefined;
    if (!text) return;
    await addIssueNote(db, { issueId, staffUserId: check.actorId, text });
  },
});
/* Staff access */

export type GrantPayload =
  | { kind: 'add'; email: string; roleId: string }
  | { kind: 'role'; userId: string; roleId: string }
  | {
      kind: 'access';
      userId: string;
      additions: string[];
      removals: string[];
    };

const grantSubjects = (payload: GrantPayload, db: Database | Tx) =>
  payload.kind === 'add'
    ? accountOfEmail(db, payload.email)
    : Promise.resolve([payload.userId]);

const grantAfterClose = (payload: GrantPayload): GrantPayload =>
  payload.kind === 'add'
    ? { ...payload, email: maskEmail(payload.email) }
    : payload;

const grantTarget = (payload: GrantPayload) =>
  payload.kind === 'add' ? `email:${payload.email}` : `user:${payload.userId}`;

const sorted = (names: Iterable<string>) => [...names].sort();

interface AccessEffect {
  gains: string[];
  losses: string[];
}

const effectOf = (
  before: ReadonlySet<string>,
  after: ReadonlySet<string>,
): AccessEffect => ({
  gains: sorted([...after].filter((p) => !before.has(p))),
  losses: sorted([...before].filter((p) => !after.has(p))),
});

/** What replacing a person's adjustments with these would change. */
async function accessEffect(
  db: Database | Tx,
  userId: string,
  additions: readonly string[],
  removals: readonly string[],
): Promise<AccessEffect> {
  const before = await readStaffAccess(db, userId);
  if (!before) return { gains: [], losses: [] };
  const after = new Set([
    ...(await readRolePermissions(db, before.roleId)),
    ...additions,
  ]);
  for (const permission of removals) after.delete(permission);
  return effectOf(before.permissions, after);
}

/** What moving a person to this role would change: adjustments stay, except moving to owner. */
async function roleMoveEffect(
  db: Database | Tx,
  userId: string,
  roleId: string,
): Promise<AccessEffect> {
  const before = await readStaffAccess(db, userId);
  if (!before) return { gains: [], losses: [] };
  const next = await readRolePermissions(db, roleId);
  const after = composeAccess(
    roleId,
    next,
    roleId === 'owner' ? [] : await readOverrides(db, userId),
  );
  return effectOf(before.permissions, after.permissions);
}

/** Sorted: the words are compared at approval, and a table's row order isn't fixed. */
const effectWords = ({ gains, losses }: AccessEffect) => {
  const parts = [
    ...(gains.length ? [`gains ${gains.join(', ')}`] : []),
    ...(losses.length ? [`loses ${losses.join(', ')}`] : []),
  ];
  return parts.length ? parts.join('; ') : 'what they hold stays the same';
};

// The change itself, by comparing before and after: re-ticking a removed permission sends no
// adjustments at all, and hands the permission back.
const grantDescribe = async (tx: Tx, payload: GrantPayload) => {
  if (payload.kind === 'add') {
    const holds = sorted(await readRolePermissions(tx, payload.roleId));
    return `Add ${maskEmail(payload.email)} as staff with the role ${await roleName(tx, payload.roleId)}, which holds ${holds.join(', ') || 'nothing'}`;
  }
  const who = await personHint(tx, payload.userId);
  if (payload.kind === 'role')
    return `Move ${who} to the role ${await roleName(tx, payload.roleId)}: ${effectWords(await roleMoveEffect(tx, payload.userId, payload.roleId))}`;
  return `Change ${who}'s personal access: ${effectWords(await accessEffect(tx, payload.userId, payload.additions, payload.removals))}`;
};

/** The role a grant hands out moved, or the person's access did: the request stops. */
const grantCurrent = async (tx: Tx, payload: GrantPayload) => {
  if (payload.kind === 'add')
    return { role: await roleStamp(tx, payload.roleId) };
  const access = await readStaffAccess(tx, payload.userId);
  if (payload.kind === 'role')
    return {
      role: await roleStamp(tx, payload.roleId),
      from: access?.roleId ?? null,
    };
  const overrides = await readOverrides(tx, payload.userId);
  return {
    role: access ? await roleStamp(tx, access.roleId) : null,
    from: access?.roleId ?? null,
    overrides: overrides.map((row) => `${row.effect}:${row.permission}`).sort(),
  };
};

function grantAct(tx: Tx, payload: GrantPayload, context: SeriousActionCheck) {
  const { actorId, reason } = context;
  if (payload.kind === 'add')
    return addStaff(tx, {
      actorId,
      email: payload.email,
      roleId: payload.roleId,
      reason,
      sealing: servicesOf(context).sealing,
      now: context.now,
    });
  if (payload.kind === 'role')
    return changeRole(tx, {
      actorId,
      userId: payload.userId,
      roleId: payload.roleId,
      reason,
    });
  return setPersonalAccess(tx, {
    actorId,
    userId: payload.userId,
    additions: payload.additions,
    removals: payload.removals,
    reason,
  });
}

const grantOwnerAction = acting<GrantPayload>({
  name: 'staff.grant_owner',
  permission: 'staff.manage',
  mayDecide: async (_db, _payload, approver) => isOwner(approver),
  subjects: grantSubjects,
  afterClose: grantAfterClose,
  target: grantTarget,
  current: grantCurrent,
  describe: grantDescribe,
  act: grantAct,
});

/** What personal adjustments would leave them holding that they don't hold now. */
const accessGains = async (
  db: Database | Tx,
  userId: string,
  additions: readonly string[],
  removals: readonly string[],
) => (await accessEffect(db, userId, additions, removals)).gains;

/** What the person would be given: someone who doesn't hold it all can't decide it. */
const permissionsGranted = async (db: Database | Tx, payload: GrantPayload) =>
  payload.kind === 'access'
    ? accessGains(db, payload.userId, payload.additions, payload.removals)
    : readRolePermissions(db, payload.roleId);

const grantSensitive = acting<GrantPayload>({
  name: 'staff.grant_sensitive',
  permission: 'staff.manage',
  mayDecide: async (db, payload, approver) =>
    (await permissionsGranted(db, payload)).every((permission) =>
      approver.access.permissions.has(permission),
    ),
  subjects: grantSubjects,
  afterClose: grantAfterClose,
  target: grantTarget,
  current: grantCurrent,
  describe: grantDescribe,
  act: grantAct,
});

export interface RoleEditPayload {
  roleId: string;
  name?: string;
  description?: string;
  permissions: string[];
}

const addedBy = async (db: Database | Tx, payload: RoleEditPayload) => {
  const stored = new Set(await readRolePermissions(db, payload.roleId));
  return payload.permissions.filter((permission) => !stored.has(permission));
};

const roleAddSensitive = acting<RoleEditPayload>({
  name: 'role.add_sensitive',
  permission: 'staff.manage',
  mayDecide: async (db, payload, approver) =>
    (await addedBy(db, payload)).every((permission) =>
      approver.access.permissions.has(permission),
    ),
  // Everyone on the role gains it.
  subjects: async ({ roleId }, db) => {
    const people = await db
      .select({ userId: staff.userId })
      .from(staff)
      .where(and(eq(staff.roleId, roleId), isNull(staff.revokedAt)));
    return people.map((person) => person.userId);
  },
  target: ({ roleId }) => roleId,
  current: (tx, { roleId }) => roleStamp(tx, roleId),
  // The run replaces the whole list, so the words name what goes as well as what comes, and the
  // run also writes any new name and description.
  describe: async (tx, payload) => {
    const stored = await readRolePermissions(tx, payload.roleId);
    const removed = stored.filter((p) => !payload.permissions.includes(p));
    const changes = [
      `add ${sorted(await addedBy(tx, payload)).join(', ') || 'nothing'}`,
      ...(removed.length ? [`remove ${sorted(removed).join(', ')}`] : []),
      ...(payload.name === undefined ? [] : [`rename it to "${payload.name}"`]),
      ...(payload.description === undefined
        ? []
        : [`describe it as "${payload.description}"`]),
    ];
    return `In the role ${await roleName(tx, payload.roleId)}: ${changes.join('; ')}`;
  },
  act: (tx, payload, context) =>
    updateRole(tx, {
      actorId: context.actorId,
      roleId: payload.roleId,
      reason: context.reason,
      permissions: payload.permissions,
      ...(payload.name === undefined ? {} : { name: payload.name }),
      ...(payload.description === undefined
        ? {}
        : { description: payload.description }),
    }),
});

const staffResetAuthenticator = acting<{ userId: string }>({
  name: 'staff.reset_authenticator',
  permission: 'staff.manage',
  mayDecide: async (_db, _payload, approver) => isOwner(approver),
  subjects: ({ userId }) => [userId],
  target: ({ userId }) => userId,
  describe: async (tx, { userId }) =>
    `Reset the authenticator of ${await personHint(tx, userId)} and email them a new link`,
  act: (tx, { userId }, context) =>
    resetAuthenticator(tx, {
      actorId: context.actorId,
      userId,
      reason: context.reason,
      sealing: servicesOf(context).sealing,
      now: context.now,
    }),
});

/* Mail provider */

const mailProviderSwitch = acting<{ provider: MailProviderName }>({
  name: 'mail_provider.switch',
  permission: 'providers.manage',
  prepare: async (_db, { provider }, { services }) => {
    const mail = servicesOf({ services }).mail;
    if (!mail) throw new OperationError('INVALID_INPUT');
    const status = await mail.status(provider);
    // In production a provider whose status can't be read is not switched to blind.
    if (mail.production && !status)
      throw new OperationError('PROVIDER_STATUS_UNKNOWN');
    return { sandbox: status?.sandbox ?? null };
  },
  current: async (tx) => {
    const [row] = await tx
      .select({ provider: providerSettings.activeProvider })
      .from(providerSettings)
      .where(eq(providerSettings.kind, 'mail'));
    return row?.provider ?? null;
  },
  describe: async (_tx, { provider }) =>
    `Make ${provider} the active email provider`,
  act: async (tx, { provider }, context) => {
    const mail = servicesOf(context).mail;
    if (!mail) throw new OperationError('INVALID_INPUT');
    const { sandbox } = context.facts as { sandbox: boolean | null };
    if (!(await hasConfirmedMailTest(tx, provider, context.now)))
      throw new OperationError('NO_CONFIRMED_TEST');
    const outcome = await switchMailProvider(tx, {
      staffUserId: context.actorId,
      provider,
      reason: context.reason,
      production: mail.production,
      sandbox,
      configured: mail.configured,
      fallback: mail.fallback,
      now: context.now,
    });
    if (outcome === 'no_confirmed_test')
      throw new OperationError('NO_CONFIRMED_TEST');
    if (outcome !== 'switched')
      throw new OperationError('PROVIDER_NOT_ALLOWED');
    return { provider };
  },
});

/* Feature switches (owner, 14 Nov 2026) */

/**
 * A money switch on or off, or turning on one everybody sees at once (public_redesign):
 * featureSwitchNeedsSecondPerson, docs/runbooks/settings-and-switches.md. Other changes go through the
 * route alone, with a reason and a fresh code. Pinned on the switch's value when asked, so a request
 * the switch has since moved past goes stale.
 */
const featureSwitchSet = acting<{ key: string; on: boolean }>({
  name: 'feature_switch.set',
  permission: 'switches.manage',
  target: ({ key }) => key,
  current: async (tx, { key }) =>
    isFeatureSwitch(key) ? readFeatureSwitch(tx, key) : null,
  describe: async (_tx, { key, on }) => {
    if (!isFeatureSwitch(key)) throw new OperationError('INVALID_INPUT');
    return `Turn ${FEATURE_SWITCH_CATALOGUE[key].label} ${on ? 'on' : 'off'}`;
  },
  act: (tx, { key, on }, context) =>
    setFeatureSwitch(tx, {
      key,
      on,
      staffUserId: context.actorId,
      approvedBy: context.approverId ?? null,
      reason: context.reason,
      production: context.services?.production ?? true,
      livePaymentsPossible: context.services?.livePaymentsPossible ?? true,
      now: context.now,
    }).then((set) => ({ ...set, featureSwitchChanged: true as const })),
});

let registered = false;

/** Safe to call more than once; registering is what the API and the worker do at start. */
export function registerRealSeriousActions(): void {
  if (registered) return;
  registered = true;
  registerSeriousAction(emailRecovery);
  registerSeriousAction(payoutSettle);
  registerSeriousAction(moneyIssueClose);
  registerSeriousAction(feeChange);
  registerSeriousAction(feeFree);
  registerSeriousAction(grantOwnerAction);
  registerSeriousAction(grantSensitive);
  registerSeriousAction(roleAddSensitive);
  registerSeriousAction(staffResetAuthenticator);
  registerSeriousAction(mailProviderSwitch);
  registerSeriousAction(takeBackAction);
  registerSeriousAction(businessVerify);
  registerSeriousAction(businessBankNameApprove);
  registerSeriousAction(businessOwnerRemove);
  registerSeriousAction(businessDailyLimit);
  registerSeriousAction(businessRename);
  registerSeriousAction(tipReverse);
  registerSeriousAction(changelogPublishAction);
  registerSeriousAction(proPriceChange);
  registerSeriousAction(proRefund);
  registerSeriousAction(featureSwitchSet);
  registerSeriousAction(businessProPriceChange);
  registerSeriousAction(givingProPriceChange);
  registerSeriousAction(announcementSendAction);
  registerSeriousAction(tipRefund);
  registerSeriousAction(tipRefundAbsorbGap);
  registerSeriousAction(tipRefundReturn);
  registerSeriousAction(planFeesChange);
  registerSeriousAction(cardCostsChange);
  registerSeriousAction(collectSettingsChange);
  registerSeriousAction(collectTransfersPaused(true));
  registerSeriousAction(collectTransfersPaused(false));
  registerSeriousAction(collectNameChange);
  registerSeriousAction(collectTransferRetry);
  registerSeriousAction(collectTransferRecordPaid);
  registerSeriousAction(collectDisputeReleaseHold);
  registerSeriousAction(collectDisputeEvidence);
  registerSeriousAction(collectSameBankClear);
  registerSeriousAction(collectBankNameApprove);
  registerSeriousAction(collectMoveOffer);
  registerSeriousAction(tipRefundRecordPaid);
  registerSeriousAction(givingVerify);
  registerSeriousAction(feeWaiverSet);
  registerSeriousAction(referralExclude);
  registerSeriousAction(referralReassign);
  // Giving phase 2: each slice registers its own actions in its own file.
  registerGivingRouteActions();
  registerDeveloperLimitActions();
  registerAppFeeActions();
  registerDollarTipsActions();
  registerGivingSettlementActions();
}

/* Routes whose seriousness depends on what is being done */

export type AppliedOrAsked<Result> =
  { state: 'applied'; result: Result } | SeriousActionOutcome;

type Asking = {
  actorId: string;
  grantId: string;
  reason: string;
  services: SeriousActionServices;
};

/**
 * Decides under the lock, and applies there too, so a role that gains a sensitive permission just
 * now can't slip through as harmless. Anything serious goes the long way, after this lets go.
 */
async function applyUnlessSerious<Result>(
  db: Database,
  decide: (tx: Tx) => Promise<{ name: string; payload: unknown } | null>,
  apply: (tx: Tx) => Promise<Result>,
  asking: Asking,
): Promise<AppliedOrAsked<Result>> {
  const first = await guarded(() =>
    db.transaction(async (tx) => {
      await lockStaffAdmin(tx);
      return whileHoldingStaffAdmin(async () => {
        const serious = await decide(tx);
        if (serious) return { serious };
        return { applied: await apply(tx) };
      });
    }),
  );
  if ('applied' in first)
    return { state: 'applied', result: first.applied as Result };
  // Only what asking means: a caller's input can also hold a field called `name` (a role's).
  const { actorId, grantId, reason, services } = asking;
  return requestSeriousAction(db, {
    ...first.serious,
    actorId,
    grantId,
    reason,
    services,
  });
}

const hasSensitive = (permissions: readonly string[]) =>
  permissions.some(isSensitive);

async function grantNameForRole(tx: Tx, roleId: string) {
  if (roleId === 'owner') return 'staff.grant_owner';
  return hasSensitive(await readRolePermissions(tx, roleId))
    ? 'staff.grant_sensitive'
    : null;
}

export function addStaffOrAsk(
  db: Database,
  input: Asking & { email: string; roleId: string },
) {
  const email = normaliseEmail(input.email);
  if (!email) return Promise.reject(new OperationError('INVALID_INPUT'));
  const { roleId, ...asking } = input;
  return applyUnlessSerious(
    db,
    async (tx) => {
      const name = await grantNameForRole(tx, roleId);
      return name
        ? {
            name,
            payload: { kind: 'add', email, roleId } satisfies GrantPayload,
          }
        : null;
    },
    (tx) =>
      addStaff(tx, {
        actorId: input.actorId,
        email,
        roleId,
        reason: input.reason,
        sealing: input.services.sealing,
      }),
    asking,
  );
}

export function changeRoleOrAsk(
  db: Database,
  input: Asking & { userId: string; roleId: string },
) {
  const { userId, roleId } = input;
  return applyUnlessSerious(
    db,
    async (tx) => {
      const name = await grantNameForRole(tx, roleId);
      return name
        ? {
            name,
            payload: { kind: 'role', userId, roleId } satisfies GrantPayload,
          }
        : null;
    },
    (tx) =>
      changeRole(tx, {
        actorId: input.actorId,
        userId,
        roleId,
        reason: input.reason,
      }),
    input,
  );
}

/** Serious when it leaves them holding a sensitive permission they didn't have, however it's done. */
export function setPersonalAccessOrAsk(
  db: Database,
  input: Asking & {
    userId: string;
    additions: readonly string[];
    removals: readonly string[];
  },
) {
  const { userId, additions, removals } = input;
  return applyUnlessSerious(
    db,
    async (tx) => {
      const gains = await accessGains(tx, userId, additions, removals);
      return hasSensitive(gains)
        ? {
            name: 'staff.grant_sensitive',
            payload: {
              kind: 'access',
              userId,
              additions: [...additions],
              removals: [...removals],
            } satisfies GrantPayload,
          }
        : null;
    },
    (tx) =>
      setPersonalAccess(tx, {
        actorId: input.actorId,
        userId,
        additions,
        removals,
        reason: input.reason,
      }),
    input,
  );
}

export function updateRoleOrAsk(
  db: Database,
  input: Asking & {
    roleId: string;
    name?: string;
    description?: string;
    permissions?: readonly string[];
  },
) {
  const { roleId, name, description, permissions } = input;
  const named = {
    ...(name === undefined ? {} : { name }),
    ...(description === undefined ? {} : { description }),
  };
  return applyUnlessSerious(
    db,
    async (tx) => {
      if (!permissions) return null;
      const stored = new Set(await readRolePermissions(tx, roleId));
      return hasSensitive(permissions.filter((p) => !stored.has(p)))
        ? {
            name: 'role.add_sensitive',
            payload: {
              roleId,
              permissions: [...permissions],
              ...named,
            } satisfies RoleEditPayload,
          }
        : null;
    },
    (tx) =>
      updateRole(tx, {
        actorId: input.actorId,
        roleId,
        reason: input.reason,
        ...named,
        ...(permissions ? { permissions } : {}),
      }),
    input,
  );
}
