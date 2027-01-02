import { z } from 'zod';

// Transactions and one person's money (board batch 54, approved 2 Jan 2027): every tip, withdrawal,
// refund and Pro payment a page at a time, and why one person or business can or can't withdraw.
// Reading only. No supporter's name or note, and never more of a bank account than its last four.

export const OPS_TRANSACTION_KINDS = [
  'tips',
  'withdrawals',
  'refunds',
  'pro',
] as const;
export type OpsTransactionKind = (typeof OPS_TRANSACTION_KINDS)[number];

export const OPS_TIP_STATES = [
  'paid',
  'checking',
  'unpaid',
  'failed',
  'cancelled',
] as const;
export type OpsTipState = (typeof OPS_TIP_STATES)[number];

export const OPS_WITHDRAWAL_STATES = [
  'waiting',
  'sending',
  'paid',
  'failed',
  'returned',
] as const;
export type OpsWithdrawalState = (typeof OPS_WITHDRAWAL_STATES)[number];

export const OPS_REFUND_STATES = [
  'asked',
  'sending',
  'unsure',
  'refunded',
  'failed',
] as const;
export type OpsRefundState = (typeof OPS_REFUND_STATES)[number];

export const OPS_PRO_STATES = [
  'paid',
  'checking',
  'unpaid',
  'failed',
  'expired',
] as const;
export type OpsProState = (typeof OPS_PRO_STATES)[number];

export const OPS_TRANSACTION_OWNERS = [
  'person',
  'business',
  'organisation',
  'app',
] as const;
export type OpsTransactionOwner = (typeof OPS_TRANSACTION_OWNERS)[number];

export const OPS_TRANSACTIONS_PER_PAGE = [25, 50, 100] as const;

const everyList = {
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  perPage: z
    .enum(['25', '50', '100'])
    .default('25')
    .transform(
      (value) => Number(value) as (typeof OPS_TRANSACTIONS_PER_PAGE)[number],
    ),
  q: z.string().trim().max(100).optional(),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
};

/**
 * GET /v1/ops/transactions. `q` matches a page's username, a page's or business's name, or the last
 * six characters of a reference (written with or without the "…"). From and to are Lagos days, both
 * ends included.
 */
export const opsTransactionsQuerySchema = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('tips'),
      status: z.enum(OPS_TIP_STATES).optional(),
      method: z.enum(['card', 'bank_transfer']).optional(),
      ...everyList,
    })
    .strict(),
  z
    .object({
      kind: z.literal('withdrawals'),
      status: z.enum(OPS_WITHDRAWAL_STATES).optional(),
      who: z.enum(OPS_TRANSACTION_OWNERS).optional(),
      ...everyList,
    })
    .strict(),
  z
    .object({
      kind: z.literal('refunds'),
      status: z.enum(OPS_REFUND_STATES).optional(),
      what: z.enum(['tip', 'pro']).optional(),
      ...everyList,
    })
    .strict(),
  z
    .object({
      kind: z.literal('pro'),
      status: z.enum(OPS_PRO_STATES).optional(),
      plan: z.enum(['person', 'business', 'organisation']).optional(),
      ends: z.enum(['soon', 'ended']).optional(),
      ...everyList,
    })
    .strict(),
]);
export type OpsTransactionsQuery = z.output<typeof opsTransactionsQuerySchema>;

/** Whose money a row is about. */
export interface OpsTransactionParty {
  kind: OpsTransactionOwner;
  name: string;
  /** A person's username; null for the others, and for someone with no page. */
  handle: string | null;
  /** The page this party's money is on: a person's account or a business. Null where there is none. */
  money: { userId: string } | { businessId: string } | null;
}

export interface OpsTipRow {
  kind: 'tips';
  id: string;
  party: OpsTransactionParty;
  amountMinor: string;
  state: OpsTipState;
  method: 'card' | 'bank_transfer' | null;
  /** When it was started. */
  at: string;
}

export interface OpsWithdrawalRow {
  kind: 'withdrawals';
  id: string;
  party: OpsTransactionParty;
  amountMinor: string;
  state: OpsWithdrawalState;
  /** The payment partner's code for a refused one, when it gave one. */
  refusedCode: string | null;
  bank: { bankName: string; last4: string } | null;
  at: string;
}

export interface OpsRefundRow {
  kind: 'refunds';
  id: string;
  party: OpsTransactionParty;
  what: 'tip' | 'pro';
  amountMinor: string;
  state: OpsRefundState;
  at: string;
}

export interface OpsProRow {
  kind: 'pro';
  id: string;
  party: OpsTransactionParty;
  amountMinor: string;
  state: OpsProState;
  method: 'card' | 'bank_transfer' | 'balance' | 'saved_card';
  /** The month it paid for ends, or for one not paid, the month they are on. Null with neither. */
  endsAt: string | null;
  at: string;
}

export type OpsTransactionRow =
  OpsTipRow | OpsWithdrawalRow | OpsRefundRow | OpsProRow;

/** The figures above each list, for everyone: they don't follow the filters. */
export interface OpsTransactionsHead {
  amountMinor: string;
  /** Tips paid today, withdrawals or refunds under way, or Pro payments this month. */
  count: number;
  /** Tips or Pro payments being checked. Always 0 for withdrawals and refunds. */
  checking: number;
  /** Withdrawals that failed today, or Pro payments that failed this month. 0 for the others. */
  failed: number;
}

export interface OpsTransactionsPage {
  kind: OpsTransactionKind;
  head: OpsTransactionsHead;
  items: OpsTransactionRow[];
  total: number;
  /** The page served: a page past the end is the last one. */
  page: number;
  perPage: (typeof OPS_TRANSACTIONS_PER_PAGE)[number];
}

/** One step of what happened, oldest first. */
export interface OpsTransactionStep {
  what:
    | 'started'
    | 'paid'
    | 'added'
    | 'refunded'
    | 'charged_back'
    | 'asked'
    | 'sent'
    | 'failed'
    | 'returned'
    | 'expired'
    | 'cancelled';
  at: string;
}

interface Detail {
  /** The last six characters of the partner's reference; null before there is one. */
  referenceTail: string | null;
  steps: OpsTransactionStep[];
}

export interface OpsTipDetail extends OpsTipRow, Detail {
  collection: 'collect' | 'direct';
  feeMinor: string;
  /** What is left after TipMe's fee (and an app's, when it came through one). */
  netMinor: string;
  appFeeMinor: string;
  /** A business's part of what is left; null when it has none. */
  businessShare: { name: string; amountMinor: string } | null;
  /**
   * You collect: still with TipMe on its way to them, when it will be ready, if known, and whether
   * it waits for them to add a bank.
   */
  arriving: { readyAt: string | null; needsBank: boolean } | null;
  /** Paid in dollars from abroad. */
  fromAbroad: boolean;
}

export interface OpsWithdrawalDetail extends OpsWithdrawalRow, Detail {
  feeMinor: string;
  feePaidBy: 'user' | 'tipme';
}

export interface OpsRefundDetail extends OpsRefundRow, Detail {
  /** The tip it gives back, or the Pro payment. */
  ofId: string;
  ofAmountMinor: string;
  keptMinor: string;
  reason: string;
  /** Masked, as staff are everywhere outside Staff members. */
  askedBy: string | null;
  approvedBy: string | null;
  approvedAt: string | null;
}

export interface OpsProDetail extends OpsProRow, Detail {
  startsAt: string | null;
  refund: OpsRefundState | null;
  /** Whether "Refund…" would be taken now: the rules for a Pro month, and the switch for them. */
  refundable: boolean;
}

export type OpsTransactionDetail =
  OpsTipDetail | OpsWithdrawalDetail | OpsRefundDetail | OpsProDetail;

// ---- One person's or business's money ----

/** What decides whether they can withdraw, in the order staff read it. */
export type OpsMoneyCheck =
  | {
      key: 'money';
      ok: boolean;
      why:
        | 'ready'
        | 'never_tipped'
        | 'nothing'
        | 'arriving'
        | 'needs_bank'
        | 'below_zero'
        | 'too_little'
        | 'limit_today';
      amountMinor: string;
      minimumMinor: string;
    }
  | { key: 'account'; ok: false; why: 'not_ready' }
  | {
      key: 'bank';
      ok: boolean;
      why:
        | 'saved'
        | 'none'
        | 'being_checked'
        | 'refused'
        | 'name_with_staff'
        | 'name_changed'
        | 'new_bank';
      /** With `new_bank`: when withdrawals to it start. */
      until: string | null;
    }
  | {
      key: 'pin';
      ok: boolean;
      why: 'set' | 'none' | 'locked' | 'just_reset';
      until: string | null;
    }
  | {
      key: 'hold';
      ok: boolean;
      why:
        | 'none'
        | 'staff'
        | 'money_back'
        | 'below_zero'
        | 'unexpected'
        | 'same_bank'
        | 'suspended';
      at: string | null;
      issueId: string | null;
    }
  | { key: 'switch'; ok: boolean };

export interface OpsMoneyBank {
  bankName: string;
  last4: string;
  status: 'usable' | 'pending_review' | 'rejected';
  nameCheck: 'matched' | 'review' | 'approved' | null;
  savedAt: string;
}

/** What happened to it all. The lines add up to `nowMinor`. */
export interface OpsMoneySums {
  /** Tips paid to them (a person), or a business's share of tips. */
  inMinor: string;
  feesMinor: string;
  /** A business's part of the tips a person was paid. */
  sharedMinor: string;
  givenBackMinor: string;
  withdrawnMinor: string;
  sendingMinor: string;
  withdrawalFeesMinor: string;
  proMinor: string;
  /** Anything else the books hold, so the lines always add up. Usually 0. */
  otherMinor: string;
  nowMinor: string;
}

/** GET /v1/ops/users/:id/money and /v1/ops/businesses/:id/money: TipMe's own records only. */
export interface OpsMoney {
  owner: {
    kind: 'person' | 'business';
    name: string;
    handle: string | null;
    profileId: string | null;
    businessId: string | null;
    plan: 'free' | 'pro';
    collection: 'collect' | 'direct' | null;
  };
  readyMinor: string;
  /** Theirs, and still on its way to where they withdraw from. */
  arrivingMinor: string;
  onHoldMinor: string;
  checks: OpsMoneyCheck[];
  sums: OpsMoneySums;
  /** Newest first, a few of each kind together. */
  latest: OpsTransactionRow[];
  /** Null before they have one. */
  account: { ready: boolean } | null;
  bank: OpsMoneyBank | null;
}

/**
 * GET …/money/partner: what the payment partner says now. Null when it didn't answer. Reading it
 * never corrects or changes anything there.
 */
export interface OpsMoneyPartner {
  checkedAt: string;
  reading: {
    /** All of theirs the partner holds, what is still settling included. */
    amountMinor: string;
    settlingMinor: string;
    /** Of that, what is already promised: withdrawals not sent yet, and money owed on. */
    promisedMinor: string;
    /**
     * TipMe's figure less theirs once the promised money is taken off; negative when they hold more.
     * Null when it can't be compared: money with more than one partner.
     */
    gapMinor: string | null;
    /** A gap of ₦100 or less matches. Null with no gap to judge. */
    matches: boolean | null;
    /** Whether the account may pay out now. */
    paysOut: boolean;
    /** The two letters of the account's country; null when they don't say. */
    country: string | null;
    /** The currency the bank is saved in; null with no bank, or when they don't say. */
    bankCurrency: string | null;
  } | null;
}
