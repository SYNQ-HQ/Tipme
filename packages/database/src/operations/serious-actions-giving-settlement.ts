/*
 * Slice 3's serious actions register here (Giving phase 2 foundation). Build each with `acting`
 * from serious-actions-acting.ts and call `registerSeriousAction` for it. Task 2 registers the two
 * fee actions, Task 3 the limits one, Task 5 the bank name one.
 */
import { eq } from 'drizzle-orm';
import { givingOrganisations } from '../schema.js';
import { OperationError } from './errors.js';
import {
  checkedGivingFeeBps,
  GIVING_FEE_SET_ACTION,
  GIVING_FEES_CHANGE_ACTION,
  givingFeeRatesInForce,
  givingRatesWords,
  organisationCustomFee,
  setGivingFeeRates,
  setOrganisationFee,
} from './giving-fee-settings.js';
import {
  checkedGivingLimits,
  GIVING_LIMITS_CHANGE_ACTION,
  givingLimitsInForce,
  givingLimitsPayload,
  givingLimitsWords,
  setGivingLimits,
} from './giving-limit-settings.js';
import { givingOrganisationPeople } from './giving-ops.js';
import {
  approveOrganisationBankNameReview,
  GIVING_BANK_NAME_APPROVE_ACTION,
  organisationBankNameReviewOrganisation,
  organisationBankNameReviewStamp,
} from './giving-settlement-reviews.js';
import { percentOf } from './plan-fee-rates.js';
import { acting } from './serious-actions-acting.js';
import { registerSeriousAction } from './serious-actions.js';

/*
 * The gift fee per plan: for new gifts only. Pinned on the row in force and both rates, so a change
 * made while this waited makes it stale. Nobody is its subject: it applies to every organisation.
 */
const givingFeesChange = acting<{ freeBps: string; proBps: string }>({
  name: GIVING_FEES_CHANGE_ACTION,
  permission: 'giving.fees',
  target: () => 'giving_fees',
  current: async (tx) => {
    const rates = await givingFeeRatesInForce(tx);
    return {
      id: rates.rowId,
      freeBps: String(rates.freeBps),
      proBps: String(rates.proBps),
    };
  },
  describe: async (tx, payload) => {
    const to = {
      freeBps: checkedGivingFeeBps(payload.freeBps),
      proBps: checkedGivingFeeBps(payload.proBps),
    };
    const from = await givingFeeRatesInForce(tx);
    return `Change TipMe’s Giving fee from ${givingRatesWords(from)} to ${givingRatesWords(to)}, for new gifts only`;
  },
  act: (tx, payload, context) =>
    setGivingFeeRates(tx, {
      freeBps: checkedGivingFeeBps(payload.freeBps),
      proBps: checkedGivingFeeBps(payload.proBps),
      staffUserId: context.actorId,
      approvedBy: context.approverId ?? null,
      reason: context.reason,
      now: context.now,
    }),
});

const organisationNameOf = async (
  tx: Parameters<typeof organisationCustomFee>[0],
  organisationId: string,
) => {
  const [row] = await tx
    .select({ name: givingOrganisations.name })
    .from(givingOrganisations)
    .where(eq(givingOrganisations.id, organisationId));
  if (!row) throw new OperationError('GIVING_ORGANISATION_NOT_FOUND');
  return row.name;
};

/** `customBps: null` clears the fee, back to the plan rate. */
const checkedCustomBps = (value: unknown): bigint | null =>
  value === null ? null : checkedGivingFeeBps(value);

/*
 * One organisation's own fee. Pinned on the fee it has now, so a change made while this waited
 * makes it stale. The organisation's own admins can't ask for or decide it, even when they are staff.
 */
const givingFeeSet = acting<{
  organisationId: string;
  customBps: string | null;
}>({
  name: GIVING_FEE_SET_ACTION,
  permission: 'giving.fees',
  subjects: ({ organisationId }, db) =>
    givingOrganisationPeople(db, organisationId),
  target: ({ organisationId }) => organisationId,
  current: async (tx, { organisationId }) => {
    const custom = await organisationCustomFee(tx, organisationId);
    return { customBps: custom === null ? null : String(custom) };
  },
  describe: async (tx, { organisationId, customBps }) => {
    const to = checkedCustomBps(customBps);
    const from = await organisationCustomFee(tx, organisationId);
    const name = await organisationNameOf(tx, organisationId);
    if (to === null)
      return `Clear ${name}’s own Giving fee${from === null ? '' : ` (now ${percentOf(from)})`}, so it pays the plan rate for new gifts`;
    return `${from === null ? 'Set' : 'Change'} ${name}’s own Giving fee ${from === null ? '' : `from ${percentOf(from)} `}to ${percentOf(to)} on Free and Pro, for new gifts only`;
  },
  act: (tx, { organisationId, customBps }, context) =>
    setOrganisationFee(tx, {
      organisationId,
      customBps: checkedCustomBps(customBps),
      staffUserId: context.actorId,
      approvedBy: context.approverId ?? null,
      reason: context.reason,
      now: context.now,
    }).then((set) => ({
      customBps: set.customBps === null ? null : String(set.customBps),
    })),
});

type LimitsPayload = {
  dailyLimitMinor: string;
  firstWithdrawalCapMinor: string;
  allowanceMinor: string;
  delayHours: number;
};

/*
 * The organisation limits and the release wait: for gifts that settle after the change. Pinned on
 * the row in force and every value, so a change made while this waited makes it stale. Nobody is its
 * subject: it applies to every organisation.
 */
const givingLimitsChange = acting<LimitsPayload>({
  name: GIVING_LIMITS_CHANGE_ACTION,
  permission: 'giving.fees',
  target: () => 'giving_limits',
  current: async (tx) => {
    const limits = await givingLimitsInForce(tx);
    return { id: limits.rowId, ...givingLimitsPayload(limits) };
  },
  describe: async (tx, payload) => {
    const to = checkedGivingLimits(payload);
    const from = await givingLimitsInForce(tx);
    return `Change TipMe’s Giving limits from ${givingLimitsWords(from)} to ${givingLimitsWords(to)}, for gifts that settle after the change`;
  },
  act: (tx, payload, context) =>
    setGivingLimits(tx, {
      ...checkedGivingLimits(payload),
      staffUserId: context.actorId,
      approvedBy: context.approverId ?? null,
      reason: context.reason,
      now: context.now,
    }),
});

/** The organisation a bank-name review is about, or a refusal when it is not an organisation's review. */
async function reviewOrganisation(
  db: Parameters<typeof organisationBankNameReviewOrganisation>[0],
  reviewId: string,
) {
  const organisationId = await organisationBankNameReviewOrganisation(
    db,
    reviewId,
  );
  if (!organisationId)
    throw new OperationError('COLLECT_ACTION_REFUSED', 'no_review');
  return organisationId;
}

/*
 * Approving an organisation's bank whose name only partly matched its registered name lifts its
 * bank-name hold (the 24 hours and other limits still apply), so a second person decides, as
 * `collect_bank_name.approve` does for a page. Pinned on the review's state and its bank: a re-add
 * (which supersedes it) or another decision after asking makes the approval stale. The
 * organisation's own admins can't ask for or decide it, even when they are staff.
 */
const givingBankNameApprove = acting<{ reviewId: string }>({
  name: GIVING_BANK_NAME_APPROVE_ACTION,
  permission: 'bank_names.review',
  subjects: async ({ reviewId }, db) => {
    const organisationId = await organisationBankNameReviewOrganisation(
      db,
      reviewId,
    );
    return organisationId ? givingOrganisationPeople(db, organisationId) : [];
  },
  target: ({ reviewId }) => reviewId,
  current: (tx, { reviewId }) => organisationBankNameReviewStamp(tx, reviewId),
  describe: async (tx, { reviewId }) =>
    `Approve the bank account of ${await organisationNameOf(tx, await reviewOrganisation(tx, reviewId))} for its bank-name check: its bank-name hold is lifted`,
  act: (tx, { reviewId }, context) =>
    approveOrganisationBankNameReview(tx, {
      reviewId,
      staffUserId: context.actorId,
      reason: context.reason,
      now: context.now,
    }),
});

export function registerGivingSettlementActions(): void {
  registerSeriousAction(givingBankNameApprove);
  registerSeriousAction(givingLimitsChange);
  registerSeriousAction(givingFeesChange);
  registerSeriousAction(givingFeeSet);
}
