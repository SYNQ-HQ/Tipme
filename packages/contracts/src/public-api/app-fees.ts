import { z } from 'zod';
import {
  APP_FEE_MAX_BPS,
  APP_FEE_PROCESSING_PAYERS,
  type AppFeeProcessingPayer,
  type AppFeeSetting,
} from '../app-fees-copy.js';
import { opsReasonSchema } from '../ops.js';
import { PLAN_FEE_MAX_BPS, PLAN_FEE_MIN_BPS } from '../plan-fees.js';
import { withdrawalPinSchema } from '../withdrawal-pin.js';

/**
 * App fees (spec 2026-12-16-public-api-design "App fee mechanics"; plan 2026-12-20 step 9): an OAuth
 * app's own fee on top of a tip, only for people who connected it and allowed the fee, and only where
 * TipMe collects for them. Behind the `developer_app_fees` money switch.
 */

const feeBps = z.number().int().min(1).max(APP_FEE_MAX_BPS);
/** Kobo, positive, as digits. */
const feeAmount = z.string().regex(/^[1-9][0-9]{0,11}$/);

const percentFee = z
  .object({ kind: z.literal('percent'), bps: feeBps })
  .strict();
const fixedFee = z
  .object({ kind: z.literal('fixed'), amount: feeAmount })
  .strict();

/** An app's fee setting (F1); also what a grant stores as allowed. */
export const appFeeSettingSchema: z.ZodType<AppFeeSetting> =
  z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('none') }).strict(),
    percentFee,
    fixedFee,
  ]);

/** A checkout's `app_fee` (lower than or equal to the app's setting, never higher). */
export const appFeeRequestSchema = z.discriminatedUnion('kind', [
  percentFee,
  fixedFee,
]);
export type AppFeeRequest = z.infer<typeof appFeeRequestSchema>;

/** The priced fee on a checkout read: null until the supporter pays, or when none applies. */
export const publicApiAppFeeSchema = z
  .object({
    amount: z.string().regex(/^\d{1,12}$/),
    currency: z.literal('NGN'),
  })
  .nullable();

/** `POST /v1/ops/developers/app-fees/cap` (F8): the cap and who pays processing, in one request. */
export const opsAppFeeCapChangeSchema = opsReasonSchema
  .extend({
    capBps: z.number().int().min(1).max(APP_FEE_MAX_BPS),
    processingPayer: z.enum(APP_FEE_PROCESSING_PAYERS),
  })
  .strict();
export type OpsAppFeeCapChange = z.infer<typeof opsAppFeeCapChangeSchema>;

/** The longest note on the sandbox test record. */
export const APP_FEE_SANDBOX_NOTE_MAX = 500;

/**
 * `POST /v1/ops/developers/app-fees/sandbox` (approved default 9): record that the app fees sandbox
 * test passed, with a note of what was checked. A serious action, as the cap.
 */
export const opsAppFeeSandboxSchema = opsReasonSchema
  .extend({
    note: z.string().trim().min(1).max(APP_FEE_SANDBOX_NOTE_MAX),
  })
  .strict();
export type OpsAppFeeSandbox = z.infer<typeof opsAppFeeSandboxSchema>;

/**
 * `POST /v1/ops/developers/apps/:id/rate` (F9): TipMe's rate on this app's tips, within the plan-fee
 * bounds (never below 2%), or null to go back to the plan rate. `agreement` names the signed deal.
 */
export const opsAppRateChangeSchema = opsReasonSchema
  .extend({
    bps: z
      .number()
      .int()
      .min(PLAN_FEE_MIN_BPS)
      .max(PLAN_FEE_MAX_BPS)
      .nullable(),
    agreement: z.string().trim().min(1).max(200),
  })
  .strict();
export type OpsAppRateChange = z.infer<typeof opsAppRateChangeSchema>;

/** `POST /v1/me/developer/apps/:id/earnings/withdrawals` (F3). */
export const appEarningsWithdrawSchema = z
  .object({ amountMinor: z.string().regex(/^[1-9][0-9]{0,11}$/) })
  .strict();
export type AppEarningsWithdraw = z.infer<typeof appEarningsWithdrawSchema>;

export const APP_FEE_LINE_STATES = [
  'waiting',
  'ready',
  'held',
  'refunded',
  'charged_back',
] as const;
export type AppFeeLineState = (typeof APP_FEE_LINE_STATES)[number];

/** App earnings for one app (F2). Amounts in kobo as digits; `belowZero` disables Withdraw. */
export interface AppEarningsView {
  /** False while app fees are closed (switch off or no cap): the board's "Not yet." */
  open: boolean;
  readyMinor: string;
  waitingMinor: string;
  heldMinor: string;
  /** The balance itself (negative when below zero). */
  balanceMinor: string;
  belowZero: boolean;
  currency: 'NGN';
  /** The smallest withdrawal (the minimum tip) and the withdrawal fee, from the server. */
  minimumMinor: string;
  withdrawalFeeMinor: string;
  /**
   * The owner's payout setup: verified for You collect and a checked bank. `setupNeeded` is
   * PAYOUT_SETUP_NEEDED: no receive-only account (or verification) yet, so fees wait to move.
   */
  payout: {
    ready: boolean;
    setupNeeded: boolean;
    bank: { name: string; last4: string; accountName: string } | null;
  };
  /** The newest fees (F2's "Latest fees"). */
  latest: AppFeeLine[];
  /** A chargeback that took the balance below zero, when it is. */
  belowZeroCause: {
    tipAmountMinor: string;
    handle: string;
    feeMinor: string;
    at: string;
  } | null;
  /** A fee held while a dispute is open (the newest one). */
  held: { feeMinor: string; handle: string } | null;
  /**
   * F3 "It came back": the newest withdrawal, when the bank sent it back, with what returned to
   * App earnings (the amount and the ₦50 fee) and when it was asked for; null otherwise.
   */
  returned: { amountMinor: string; at: string } | null;
}

/** One fee, tip by tip (F4). Never the supporter's name or message. */
export interface AppFeeLine {
  tip: string;
  handle: string;
  tipMinor: string;
  feeMinor: string;
  /** Processing taken from the fee; 0 when TipMe pays it. */
  processingMinor: string;
  /** What the app gets: fee less processing, or the amount taken back (negative) on a chargeback. */
  netMinor: string;
  state: AppFeeLineState;
  at: string;
  /** When a refund or chargeback happened. */
  changedAt: string | null;
}

export interface AppFeeLinePage {
  lines: AppFeeLine[];
  nextCursor: string | null;
}

/** A withdrawal started (F3 "On its way"). */
export interface AppEarningsWithdrawal {
  payoutId: string;
  reference: string;
  amountMinor: string;
  feeMinor: string;
  arrivesMinor: string;
  bank: { name: string; last4: string };
}

/** The fee the consent screen shows (F5): new or allowed before; none for a direct recipient. */
export type AuthorizeFee =
  | { kind: 'percent'; bps: number; isNew: boolean; was?: AppFeeSetting }
  | { kind: 'fixed'; amount: string; isNew: boolean; was?: AppFeeSetting }
  | { none: 'route' };

/** One stored cap, for staff (F8 history). */
export interface OpsAppFeeCapRow {
  id: string;
  capBps: number;
  processingPayer: AppFeeProcessingPayer;
  effectiveFrom: string;
  setBy: string | null;
  approvedBy: string | null;
  reason: string;
  createdAt: string;
}

/** `GET /v1/ops/developers/app-fees` (F8): the cap in force (null = Not set) and the apps with fees. */
export interface OpsAppFees {
  current: {
    capBps: number;
    processingPayer: AppFeeProcessingPayer;
    effectiveFrom: string;
  } | null;
  history: OpsAppFeeCapRow[];
  waitingRequestId: string | null;
  /** The waiting cap request's words (F8 "Waiting" / "Waiting for you"); null when none waits. */
  waiting: OpsAppFeeWaiting | null;
  /** Custom rate requests waiting for a second person, newest first (F9). */
  rates: OpsAppRateWaiting[];
  /** The switch's state, so the page can say fees are off. */
  switchOn: boolean;
  /**
   * Approved default 9: the latest record that the sandbox test passed (masked emails), or null:
   * `developer_app_fees` can't turn on without one. Optional: the web deploys first.
   */
  sandbox?: OpsAppFeeSandboxRecord | null;
  /** A sandbox record waiting for a second person; null when none waits. */
  sandboxWaiting?: OpsAppFeeSandboxWaiting | null;
  apps: {
    appId: string;
    clientId: string;
    name: string;
    ownerHandle: string | null;
    fee: AppFeeSetting;
    customFeeBps: number | null;
    /** The signed agreement behind a custom rate. */
    agreement: string | null;
    balanceMinor: string;
    belowZero: boolean;
  }[];
}

/** Who asked and why, on a request waiting for a second person (masked email only). */
interface OpsWaitingWho {
  requestId: string;
  reason: string;
  requestedBy: string;
  requestedAt: string;
  /** The reader asked for it: they may cancel it, and someone else approves it. */
  mine: boolean;
}

/** The sandbox test recorded as passed: who recorded it, who approved, when, and the note. */
export interface OpsAppFeeSandboxRecord {
  confirmedBy: string;
  approvedBy: string | null;
  confirmedAt: string;
  note: string;
}

/** A sandbox record waiting for a second person. */
export interface OpsAppFeeSandboxWaiting extends OpsWaitingWho {
  note: string;
}

/** A cap request waiting for a second person (F8). */
export interface OpsAppFeeWaiting extends OpsWaitingWho {
  capBps: number;
  processingPayer: AppFeeProcessingPayer;
}

/** A custom rate request waiting for a second person (F9); null bps: back to plan rates. */
export interface OpsAppRateWaiting extends OpsWaitingWho {
  appId: string;
  bps: number | null;
  agreement: string | null;
}

/** `GET /v1/ops/developers/app-fees/:appId` (F10): one app's App earnings ledger lines. */
export interface OpsAppEarnings {
  app: {
    appId: string;
    clientId: string;
    name: string;
    ownerHandle: string | null;
  };
  balanceMinor: string;
  belowZero: boolean;
  /** Ready, waiting and held, as the owner's App earnings shows them (F2). */
  totals: { readyMinor: string; waitingMinor: string; heldMinor: string };
  /** The open money issue for below zero, if any. */
  issueId: string | null;
  /** Ledger lines need collect.view (as You collect money screens); null without it. */
  lines:
    | {
        at: string;
        kind:
          | 'fee'
          | 'refund_kept'
          | 'chargeback'
          | 'withdrawal'
          | 'withdrawal_returned'
          | 'dispute';
        tip: string | null;
        payout: string | null;
        amountMinor: string;
        direction: 'credit' | 'debit';
      }[]
    | null;
}

/** An app's custom rate as Ops shows it (F9). */
export interface OpsAppRate {
  customFeeBps: number | null;
  agreement: string | null;
  waitingRequestId: string | null;
}

/**
 * F3: an App earnings withdrawal (owner, 21 Dec 2026): a normal payout from the owner's receive-only
 * account, the ₦50 fee taken from the amount chosen. Amounts in kobo as digits. `pin` is the owner's
 * withdrawal PIN, needed while `GET /v1/me/withdrawal-pin` says `required`, ignored otherwise.
 */
export const appEarningsWithdrawalSchema = z
  .object({
    amountMinor: z.string().regex(/^[1-9][0-9]{0,14}$/),
    pin: withdrawalPinSchema.optional(),
  })
  .strict();
export type AppEarningsWithdrawalInput = z.infer<
  typeof appEarningsWithdrawalSchema
>;
