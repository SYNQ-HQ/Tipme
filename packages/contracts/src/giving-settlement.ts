// Slice 3's DTOs and schemas live here (Giving phase 2 foundation). Its words and list values are in
// giving-settlement-copy.ts, which may not import zod.
import { z } from 'zod';
import type { GiftDetail } from './giving.js';
import { opsReasonSchema } from './ops.js';
import { payoutDestinationUpdateSchema } from './payment-accounts.js';

/** The bounds of a Giving gift fee, in basis points (the table and `givingFeeBpsProblem` agree). */
export const GIVING_FEE_MIN_BPS = 150;
export const GIVING_FEE_MAX_BPS = 1000;

// Whole basis points as a string of digits, 150 to 1000 (150 to 999 or 1000).
const feeBps = z
  .string()
  .regex(/^[1-9][0-9]{2,3}$/)
  .refine(
    (value) =>
      Number(value) >= GIVING_FEE_MIN_BPS &&
      Number(value) <= GIVING_FEE_MAX_BPS,
  );

/** One stored pair of Giving gift fee rates, for staff. */
export interface GivingFeeRatesRow {
  id: string;
  freeBps: number;
  proBps: number;
  effectiveFrom: string;
  setBy: string | null;
  approvedBy: string | null;
  reason: string;
  createdAt: string;
}

/**
 * `GET /v1/ops/giving/fees`: the gift fee rates in force (from the setting, or the coded defaults
 * when none is stored), their history, and a change waiting for a second person, if any. An
 * organisation's own fee is on its own detail; it overrides these on Free and Pro alike.
 */
export interface GivingFeeSettings {
  current: {
    freeBps: number;
    proBps: number;
    source: 'setting' | 'default';
    effectiveFrom: string | null;
  };
  history: GivingFeeRatesRow[];
  limits: { minBps: number; maxBps: number };
  waitingRequestId: string | null;
}

/** `POST /v1/ops/giving/fees`: new rates for new gifts, with a reason. */
export const givingFeeChangeSchema = opsReasonSchema
  .extend({ freeBps: feeBps, proBps: feeBps })
  .strict();
export type GivingFeeChangeRequest = z.infer<typeof givingFeeChangeSchema>;

/**
 * `POST /v1/ops/giving/organisations/:organisationId/fee`: one organisation's own fee, in basis
 * points as a string, or `null` to clear it (back to the plan rate).
 */
export const organisationFeeSetSchema = opsReasonSchema
  .extend({ customBps: feeBps.nullable() })
  .strict();
export type OrganisationFeeSetRequest = z.infer<
  typeof organisationFeeSetSchema
>;

/** The answer to setting or clearing one organisation's fee. */
export interface OrganisationFee {
  organisationId: string;
  customBps: string | null;
}

const limitMinor = z.string().regex(/^(0|[1-9][0-9]{0,11})$/);

/** The four limits on an organisation's gifts; amounts are integer strings of kobo. */
export interface GivingLimitValues {
  /** The most an organisation can withdraw in a Lagos day. */
  dailyLimitMinor: string;
  /** The most it can withdraw the first time. */
  firstWithdrawalCapMinor: string;
  /** The first gifts it receives that arrive with no wait; 0 turns it off. */
  allowanceMinor: string;
  /** The wait for a new gift's share, in hours, before halving per clean day. */
  delayHours: number;
}

export interface GivingLimitSettingsRow extends GivingLimitValues {
  id: string;
  effectiveFrom: string;
  setBy: string | null;
  approvedBy: string | null;
  reason: string;
  createdAt: string;
}

/**
 * `GET /v1/ops/giving/limits`: the limits in force (a stored row, or the coded defaults), their
 * history, the minimum withdrawal (the floor of the first-withdrawal limit), and a change waiting
 * for a second person, if any.
 */
export interface GivingLimitSettings {
  current: GivingLimitValues & {
    source: 'setting' | 'default';
    effectiveFrom: string | null;
  };
  history: GivingLimitSettingsRow[];
  minWithdrawalMinor: string;
  waitingRequestId: string | null;
}

/**
 * `POST /v1/ops/giving/limits`: the whole set, with a reason. The shape is checked here; the bounds
 * (₦10,000 to ₦50,000,000 a day, the first limit from the minimum withdrawal up to the daily limit,
 * 0 to 168 hours) are the server's, in the serious action.
 */
export const givingLimitsChangeSchema = opsReasonSchema
  .extend({
    dailyLimitMinor: limitMinor,
    firstWithdrawalCapMinor: limitMinor,
    allowanceMinor: limitMinor,
    delayHours: z.number().int().min(0).max(168),
  })
  .strict();
export type GivingLimitsChangeRequest = z.infer<
  typeof givingLimitsChangeSchema
>;

/**
 * `GET /v1/ops/giving/organisations/:organisationId/money` (`giving.manage`): one organisation's
 * money for staff. The fee in force (its own, or its plan's), each partner account apart with its
 * balance read live (null when the read fails or no provider is set), its bank, what TipMe holds
 * and owes it, and the release wait a gift settling now would get. Amounts are integer strings of
 * kobo; fees are basis points.
 */
export interface OpsOrganisationMoney {
  fee: {
    /** What a new gift pays now: the organisation's own fee, else its plan's rate. */
    inForceBps: number;
    /** Its own fee in basis points as a string, or null for the plan rate. */
    customBps: string | null;
    freeBps: number;
    proBps: number;
  };
  accounts: {
    kind: 'receive_only' | 'merchant';
    status: string;
    /** The last six characters of the partner's reference. */
    referenceEnd: string | null;
    balanceMinor: string | null;
  }[];
  bank: {
    bankName: string;
    last4: string;
    /** TipMe's own name check: matched, review, approved; null when not checked. */
    nameCheck: string | null;
  } | null;
  /** `held_for_recipients`: what TipMe holds for the organisation. */
  heldMinor: string;
  /** `organisation_payable`: what TipMe owes the organisation. */
  owedMinor: string;
  waitHoursNow: number;
}

/**
 * `PUT /v1/giving/organisations/:organisationId/settlement/bank` (owner only): the organisation's
 * bank, in the shape a person's bank takes: the account's bank and number, the name the owner saw
 * resolved, and the code sent to the owner's own address. The bank's name is read again by TipMe,
 * never taken from this body.
 */
export const organisationBankUpdateSchema = payoutDestinationUpdateSchema;
export type OrganisationBankUpdateRequest = z.infer<
  typeof organisationBankUpdateSchema
>;

/**
 * All anyone sees of the organisation's bank (the owner, HQ admins, Finance and Viewers): never the number or a partner reference.
 * `nameCheck` is TipMe's own check of the account's name against the registered name: `review`
 * means TipMe is looking at it and withdrawals wait. `heldUntil` is when withdrawals to a bank
 * that replaced another begin (24 hours after it was saved); null for a first bank or once past.
 * `settingUp` is true while the bank can't be paid to yet for a reason that isn't the name check:
 * the payment partner hasn't accepted it, or the organisation's account there isn't ready.
 */
export interface OrganisationBankView {
  bankName: string;
  last4: string;
  nameCheck: 'matched' | 'review' | 'approved';
  heldUntil: string | null;
  settingUp: boolean;
}

/**
 * `POST /v1/giving/organisations/:organisationId/settlement/withdrawals`: what to withdraw, who
 * pays the transfer fee as the quote showed it (as a person's), and the code emailed to the asker.
 * The idempotency key is a header.
 */
export const organisationWithdrawalRequestSchema = z
  .object({
    amountMinor: z.string().regex(/^\d{1,12}$/),
    feePaidBy: z.enum(['user', 'tipme']).optional(),
    emailCode: z.string().regex(/^\d{6}$/),
  })
  .strict();

/** `POST .../withdrawals/code`: the amount the code is for. The email names it, and it approves no other. */
export const organisationWithdrawalCodeSchema = z
  .object({ amountMinor: z.string().regex(/^\d{1,12}$/) })
  .strict();
export type OrganisationWithdrawalCodeRequest = z.infer<
  typeof organisationWithdrawalCodeSchema
>;
export type OrganisationWithdrawalRequest = z.infer<
  typeof organisationWithdrawalRequestSchema
>;

/** `PUT .../admins/:adminId/may-withdraw` (owner only): allow or stop an HQ admin withdrawing. */
export const mayWithdrawSchema = z
  .object({ mayWithdraw: z.boolean() })
  .strict();
export type MayWithdrawRequest = z.infer<typeof mayWithdrawSchema>;

/** `GET .../settlement/withdrawals?cursor`: the cursor is the last row's group id. */
export const organisationWithdrawalsQuerySchema = z
  .object({ cursor: z.uuid().optional() })
  .strict();

/**
 * One withdrawal the organisation asked for. A request paid as one payout has `groupId` = that
 * payout's id. `amountMinor` is what is sent across the parts and `feeMinor` what the organisation
 * paid (one transfer fee). `status` is `on_the_way` until every part is settled, `paid` when all
 * were, `part_paid` when some failed and some paid, `failed` when none paid.
 */
export interface OrganisationWithdrawalRow {
  groupId: string;
  reference: string;
  createdAt: string;
  amountMinor: string;
  feeMinor: string;
  parts: {
    amountMinor: string;
    status: 'requested' | 'processing' | 'paid' | 'failed';
  }[];
  status: 'on_the_way' | 'paid' | 'part_paid' | 'failed';
}

/**
 * `GET .../settlement` (spec §11, call S8): for the owner, HQ admins and Finance, the organisation's
 * money all time, which adds up: given − gift fees − withdrawal fees = paid out + held + in the
 * account + in withdrawal. Withdrawal fees are what the organisation paid on paid withdrawals (the
 * partner's actual fee) plus the ₦50 on each one on its way; `inWithdrawalMinor` is what those on
 * their way send. `differences`
 * are open reconciliation issues about the organisation, by kind only. A branch admin reads only
 * their branch's given and fees, never the organisation's money; a Viewer is refused.
 */
export type OrganisationSettlement =
  | {
      scope: 'organisation';
      totals: {
        givenMinor: string;
        giftFeesMinor: string;
        withdrawalFeesMinor: string;
        paidOutMinor: string;
        pending: {
          heldMinor: string;
          inAccountMinor: string;
          inWithdrawalMinor: string;
        };
      };
      differences: { kind: string; openedAt: string }[];
    }
  | { scope: 'branch'; givenMinor: string; giftFeesMinor: string };

/** `GET .../settlement/paid-out?from&to`: Lagos days, both included. */
export const givingPaidOutQuerySchema = z
  .object({ from: z.iso.date(), to: z.iso.date() })
  .strict();
export type GivingPaidOutQuery = z.infer<typeof givingPaidOutQuerySchema>;

/** What PAID organisation withdrawals sent in the period, by their paid time. */
export interface GivingPaidOut {
  paidOutMinor: string;
}

/**
 * One gift's money: TipMe's fee and the organisation's part, and when it was paid out (You
 * collect: its transfer landed in the organisation's account; direct: a withdrawal to the bank
 * covered it, first in, first out), else null.
 */
export interface GiftSettlementPart {
  feeMinor: string;
  organisationMinor: string;
  paidOutAt: string | null;
  paidOutTo: 'account' | 'bank' | null;
}

/** `GET .../gifts/:giftId`: the gift's detail with its settlement part. */
export type GiftDetailWithSettlement = GiftDetail & {
  settlement: GiftSettlementPart;
};
