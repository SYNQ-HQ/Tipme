import { z } from 'zod';
import { opsReasonSchema } from './ops.js';
import {
  accountNumberSchema,
  bankCodeSchema,
  emailCodeSchema,
} from './payment-accounts.js';

/**
 * You collect (ADR-0016, PROPOSED; spec §2, §8, §9): TipMe takes a new recipient's tips on its own
 * account and holds each share until they add bank details. Amounts are decimal strings of minor
 * units; the server is the only source of them.
 */

/**
 * A recipient's You collect state (plan Task 12; read by `GET /v1/me/collect`, Task 13). `heldMinor`
 * is what TipMe holds for them now: `keptMinor` while they have no verified bank details ("Kept for
 * you until you add your bank details"), `onItsWayMinor` once verified ("On its way to you"), and
 * `refundHeldMinor` for the part held while a refund of one of their tips is settled ("Held while a
 * refund is settled"); none is withdrawable yet. The page pauses at the holding cap (`pausedReason`) until they
 * are verified; `pauseOn` is when the days part of the cap is reached. The two withdrawal limits are
 * null when they don't apply (a direct recipient, a first withdrawal since verification already made,
 * or more than the setting's days since verification).
 */
export interface CollectStatus {
  mode: 'direct' | 'collect';
  verified: boolean;
  heldMinor: string;
  keptMinor: string;
  onItsWayMinor: string;
  refundHeldMinor: string;
  firstWaitingAt: string | null;
  paused: boolean;
  pausedReason: 'amount' | 'days' | null;
  pauseOn: string | null;
  firstWithdrawalCapMinor: string | null;
  dailyLimitMinor: string | null;
  /**
   * The wait a tip arriving now would get (spec §4.2): 0 inside the allowance, else the delay halved
   * once per clean day. There is no fixed end date. Null when it doesn't apply (zero delay hours).
   */
  newAccountDelay: { hours: number } | null;
  /** The no-wait allowance in force (the setting), in minor units (decimal string). */
  allowanceMinor: string;
  /** What is left of the no-wait allowance, in minor units (decimal string); "0" when used up. */
  allowanceLeftMinor: string;
}

/** The settings as staff read and send them (spec §9). */
export interface OpsCollectSettingsValues {
  /** The holding cap: the most held for one recipient without bank details. */
  capMinor: string;
  capDays: number;
  /** Days after the first waiting tip on which the recipient is reminded, ascending. */
  reminderDays: number[];
  /** The first wait: hours a tip waits (halved per clean day) once the allowance is used up. */
  delayHours: number;
  firstWithdrawalCapMinor: string;
  /** A new account's limit per Lagos day, until ID checks exist. */
  newDailyLimitMinor: string;
  /** The first tips a page receives that arrive with no wait; 0 turns it off. */
  allowanceMinor: string;
  /** TipMe's own money above what it holds for recipients: alert levels, critical below warning. */
  reserveWarningMinor: string;
  reserveCriticalMinor: string;
}

export interface OpsCollectSettingsRow extends OpsCollectSettingsValues {
  id: string;
  paused: boolean;
  effectiveFrom: string;
  setBy: string | null;
  approvedBy: string | null;
  reason: string;
  createdAt: string;
}

/**
 * `GET /v1/ops/collect-settings`: the settings in force (a stored row, or the coded defaults), their
 * history, the minimum withdrawal (the floor of the first-withdrawal cap), and a change, pause or
 * resume still waiting for a second person.
 */
export interface OpsCollectSettings {
  current: OpsCollectSettingsValues & {
    /** Staff paused every collect transfer (R11). */
    paused: boolean;
    source: 'setting' | 'default';
    effectiveFrom: string | null;
  };
  history: OpsCollectSettingsRow[];
  minWithdrawalMinor: string;
  waitingRequestId: string | null;
}

const minor = z.string().regex(/^(0|[1-9][0-9]{0,11})$/);
const days = z.number().int().min(0).max(365);

/**
 * `POST /v1/ops/collect-settings`: the whole set, with a reason. The shape is checked here; the
 * bounds (§9), critical below warning, each reminder before the cap's last day and the first cap at
 * least the minimum withdrawal are the server's, in the serious action.
 */
export const opsCollectSettingsChangeSchema = opsReasonSchema
  .extend({
    capMinor: minor,
    capDays: days,
    reminderDays: z.array(days).min(1).max(10),
    delayHours: days,
    firstWithdrawalCapMinor: minor,
    newDailyLimitMinor: minor,
    allowanceMinor: minor,
    reserveWarningMinor: minor,
    reserveCriticalMinor: minor,
  })
  .strict();
export type OpsCollectSettingsChangeRequest = z.infer<
  typeof opsCollectSettingsChangeSchema
>;

/**
 * One part of a recipient's legal name, as their bank has it (spec §2.1 step 4): letters (any
 * script), spaces, hyphens, apostrophes and full stops, starting with a letter.
 */
const legalNamePartSchema = z
  .string()
  .trim()
  .min(1)
  .max(60)
  .regex(/^\p{L}[\p{L}\p{M} '’.-]*$/u);

/** Their legal name, first and last. Personal data: kept by TipMe, never logged or returned. */
export const collectLegalNameSchema = z
  .object({ first: legalNamePartSchema, last: legalNamePartSchema })
  .strict();
export type CollectLegalName = z.infer<typeof collectLegalNameSchema>;

/**
 * `POST /v1/me/collect/bank/lookup` (plan Task 13): the bank's name for the account, for "Is this
 * you? {BANK NAME}". Nothing is stored.
 */
export const collectBankLookupSchema = z
  .object({
    legalName: collectLegalNameSchema,
    bankCode: bankCodeSchema,
    accountNumber: accountNumberSchema,
    /** The offer this takes up, for someone moving from an older account (`collect-move.ts`). */
    moveId: z.uuid().optional(),
  })
  .strict();
export type CollectBankLookupRequest = z.infer<typeof collectBankLookupSchema>;
export interface CollectBankLookupResponse {
  /** The name the bank holds for the account, as the bank spells it. */
  bankName: string;
}

/**
 * `POST /v1/me/collect/bank` (plan Task 13): the confirmed name and bank, sent to our payment
 * partner, who compares the bank's name with theirs. `emailCode` is the code sent to the account's
 * own verified address (`POST /v1/me/payout-destination/code`), as for any bank added to TipMe.
 */
export const collectBankAddSchema = collectBankLookupSchema
  .extend({ confirmed: z.literal(true), emailCode: emailCodeSchema })
  .strict();
export type CollectBankAddRequest = z.infer<typeof collectBankAddSchema>;

/**
 * Where the check stands: `verified` (names match and the account can receive: "You’re all set"),
 * `checking` (accepted, the account not ready yet: "We’re checking your details") or
 * `manual_review` (some words match, the partner's team checks it by hand). No match is refused
 * (`422 NAME_MISMATCH`) and nothing is saved.
 */
export type CollectBankState = 'verified' | 'checking' | 'manual_review';
export interface CollectBankAddResponse {
  state: CollectBankState;
}

/** All a recipient sees of their bank here: the bank, the last four digits and the holder's name. */
export interface CollectBankView {
  state: CollectBankState;
  last4: string;
  /** The bank (institution), not the account holder's name. */
  bankName: string;
  /**
   * The account holder's name as the bank gave it (owner, 13 Dec 2026): this person's own, never in
   * a staff, business or public read. Null until it is known.
   */
  accountName: string | null;
  /**
   * TipMe's own bank-name check (spec 2026-12-09) passed for this bank: the bank's account name
   * matched the legal name, or staff approved it. False while unchecked (older rows, or the check
   * off) or under review. Owner-only, as the rest of this read; only then is the bank "Verified".
   */
  nameCheckPassed: boolean;
}

/** `GET /v1/me/collect`: their You collect state, and their bank once added. */
export interface CollectStatusView extends CollectStatus {
  bank: CollectBankView | null;
  /**
   * Task 15 fix round 2: support changed their verified name, and their current bank was checked
   * under the old one. They add their bank details again (the name lock and our payment partner's
   * name check still apply); their tips wait until then.
   */
  readdBank: boolean;
  /**
   * What is held from their balance for disputes on their tips still open (spec §6.2), in minor
   * units, never negative: "A payment to you is being questioned. We’ve held {amount} until it's
   * settled." "0" when nothing is held.
   */
  disputeHeldMinor: string;
}

/**
 * Staff's `collect_name.change` (support, a second person): the recipient's verified legal name,
 * changed after support checked it. The name leaves the request once it is decided.
 */
export const opsCollectNameChangeSchema = opsReasonSchema
  .extend({ first: legalNamePartSchema, last: legalNamePartSchema })
  .strict();
export type OpsCollectNameChangeRequest = z.infer<
  typeof opsCollectNameChangeSchema
>;

/*
 * You collect staff screens (plan Task 15, spec §9). Today's masking rules: a recipient is their
 * handle, a bank account its last four digits, and nothing about a supporter appears. Amounts are
 * decimal strings of minor units.
 */

/** One recipient TipMe holds money for (its `held_for_recipients` on the ledger). */
export interface OpsCollectHeldRecipient {
  profileId: string;
  handle: string | null;
  heldMinor: string;
  currency: string;
  verified: boolean;
  /** When the oldest tip whose share TipMe still holds settled. */
  oldestTipAt: string | null;
  /**
   * When the holding cap's clock started (S4, `collect_waiting_since`): the first waiting tip of an
   * unverified recipient. A refund never moves it, so it can be older than `oldestTipAt`; `daysLeft`
   * counts from it. Null when it doesn't apply (verified).
   */
  clockStartedAt: string | null;
  /** Whole days until the holding cap's days run out (from `clockStartedAt`); null when verified. */
  daysLeft: number | null;
  remindersSent: number;
  paused: boolean;
  pausedReason: 'amount' | 'days' | null;
  /**
   * Fix round 1 (I3): support changed their verified name at this time, and nothing more moves to
   * them until our payment partner checks it with their bank details again. Null otherwise.
   */
  nameRecheckSince: string | null;
}

/** A business's share TipMe holds (R3), by name only. */
export interface OpsCollectHeldBusiness {
  businessId: string;
  name: string | null;
  heldMinor: string;
  currency: string;
}

/** An organisation's gifts TipMe holds (You collect gifts), by name only. */
export interface OpsCollectHeldOrganisation {
  organisationId: string;
  name: string;
  heldMinor: string;
  currency: string;
}

/** `GET /v1/ops/collect/held`: per currency, the total is the ledger's own sum. */
export interface OpsCollectHeld {
  totals: { currency: string; heldMinor: string }[];
  recipients: OpsCollectHeldRecipient[];
  businesses: OpsCollectHeldBusiness[];
  organisations: OpsCollectHeldOrganisation[];
}

export const OPS_COLLECT_TRANSFER_STATUSES = [
  'waiting',
  'ready',
  'sent',
  'unknown',
  'review',
  'paid',
  'cancelled',
] as const;
export type OpsCollectTransferStatus =
  (typeof OPS_COLLECT_TRANSFER_STATUSES)[number];

/** One collect transfer. Never the partner account, only the group staff look up at the partner. */
export interface OpsCollectTransfer {
  id: string;
  /** `sweep` and `moved`: an old account's money, to TipMe's balance and then to the account they have now. */
  kind: 'share' | 'back' | 'return' | 'sweep' | 'moved';
  status: OpsCollectTransferStatus;
  reviewReason: string | null;
  handle: string | null;
  /** A gift's transfer (Giving) is its organisation's: the name, and no handle. */
  organisationName: string | null;
  amountMinor: string;
  currency: string;
  /** The transfer's group at the partner (`tipme-collect-<tipId>`, `tipme-gift-transfer-<giftId>`, and kin). */
  group: string;
  /** The last four digits of the recipient's current bank, when known. */
  bankLast4: string | null;
  attempts: number;
  /** The partner definitely refused its last send (nothing moved). */
  refused: boolean;
  sentAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/**
 * One bank waiting for staff because its account name only partly matches the legal name (spec
 * 2026-12-09 §3.3). Staff see both names side by side: that is the queue's purpose. `bankAccountName`
 * is null when the partner could not give one (`unavailable`).
 */
export interface OpsCollectBankNamePage {
  kind: 'page';
  reviewId: string;
  profileId: string;
  handle: string;
  legalName: { first: string; last: string } | null;
  bankAccountName: string | null;
  bankName: string;
  last4: string;
  source: 'add' | 'backfill';
  outcome: 'partial' | 'none' | 'unavailable';
  openedAt: string;
  /** Whether a `bank_name` withdrawal hold is in force for the page. */
  withdrawalsHeld: boolean;
}

/**
 * The same wait for a Giving organisation's bank (Giving phase 2, slice 3): its account name beside
 * the organisation's registered name. `registeredName` is null when none is on record, so only a
 * refusal is offered. Withdrawals wait while the bank's name check is under review.
 */
export interface OpsCollectBankNameOrganisation {
  kind: 'organisation';
  reviewId: string;
  organisationId: string;
  organisationName: string;
  registeredName: string | null;
  bankAccountName: string | null;
  bankName: string;
  last4: string;
  outcome: 'partial' | 'none' | 'unavailable';
  openedAt: string;
  withdrawalsHeld: boolean;
}

/**
 * The same wait for a business's bank (27 Dec 2026): its account name beside the business's name, the
 * only name TipMe has for it. A name with no words in common waits here too: a business may bank
 * under its company's or its owner's name.
 */
export interface OpsCollectBankNameBusiness {
  kind: 'business';
  reviewId: string;
  businessId: string;
  businessName: string;
  bankAccountName: string | null;
  bankName: string;
  last4: string;
  outcome: 'partial' | 'none' | 'unavailable';
  openedAt: string;
  withdrawalsHeld: boolean;
}

/** A row of the Bank names queue: a person's page, an organisation or a business. */
export type OpsCollectBankName =
  | OpsCollectBankNamePage
  | OpsCollectBankNameOrganisation
  | OpsCollectBankNameBusiness;

/**
 * A page a shared bank account holds (`collect_same_bank`): the page that saved an account another
 * page already used (spec 2026-12-05 §4.5, D10). A direct page's withdrawals are held; a You collect page's transfers wait.
 */
export interface OpsCollectSameBank {
  profileId: string;
  handle: string | null;
  /** The page's collection mode now: direct, or on You collect. */
  kind: 'direct' | 'collect';
  /** Whether a `same_bank` withdrawal hold is in force for the page. */
  withdrawalsHeld: boolean;
  openIssues: number;
  heldTransfers: number;
  heldMinor: string;
  since: string | null;
}

export type OpsCollectEvidenceState =
  'none' | 'draft' | 'sending' | 'submitted' | 'refused';

export interface OpsCollectDispute {
  id: string;
  handle: string | null;
  amountMinor: string;
  currency: string;
  /**
   * A tip from abroad (ADR-0018): what the partner says is disputed, in cents. `amountMinor` is then
   * the most the recipient could lose, in naira. Absent on any other dispute.
   */
  dollarMinor?: string;
  status: 'open' | 'responded' | 'won' | 'lost' | 'closed';
  /** The partner's reason code. */
  reason: string | null;
  respondBy: string | null;
  /** From TipMe's own records, never guessed from the status. */
  evidenceState: OpsCollectEvidenceState;
  heldMinor: string;
  settledAt: string | null;
  createdAt: string;
}

export interface OpsCollectDisputeDetail extends OpsCollectDispute {
  partnerDisputeId: string;
  shareStep: 'held' | 'balance' | 'none' | null;
  decidedAt: string | null;
  feeMinor: string | null;
  feeCurrency: string | null;
  evidence: {
    state: OpsCollectEvidenceState;
    files: { contentType: string; bytes: number }[];
    askedAt: string | null;
    submittedAt: string | null;
    /** Evidence can be added and sent now (open, before the deadline, not sent yet). */
    canSubmit: boolean;
    /** The most files this dispute's provider takes (1 at Bachs, 5 elsewhere). */
    maxFiles: number;
    /** The deadline has passed. */
    late: boolean;
  };
  /** A closed dispute's hold kept for a refund, releasable early (P28) when nothing uses it. */
  holdRelease: { possible: boolean; why: string | null };
}

/** A recipient past the holding cap (spec §15): for staff follow-up, nothing automatic. */
export interface OpsCollectUnclaimed {
  profileId: string;
  handle: string | null;
  heldMinor: string;
  currency: string;
  oldestTipAt: string | null;
  /** When the holding cap's clock started (as OpsCollectHeldRecipient's). */
  clockStartedAt: string | null;
  pausedReason: 'amount' | 'days';
  remindersSent: number;
}

/** `POST /v1/ops/collect/disputes/:id/evidence`: staff's words for the partner, and a reason. */
export const opsCollectEvidenceSchema = opsReasonSchema
  .extend({ text: z.string().trim().min(20).max(5000) })
  .strict();
export type OpsCollectEvidenceRequest = z.infer<
  typeof opsCollectEvidenceSchema
>;

/** The evidence files staff may add: PDF, PNG or JPEG, up to 5 MB each, five at most. */
export const OPS_COLLECT_EVIDENCE_TYPES = [
  'application/pdf',
  'image/png',
  'image/jpeg',
] as const;
export const OPS_COLLECT_EVIDENCE_MAX_BYTES = 5 * 1024 * 1024;
export const OPS_COLLECT_EVIDENCE_MAX_FILES = 5;
// The per-provider limit (one file at Bachs) is opsCollectEvidenceMaxFiles, in provider-names.ts.

/** `POST /v1/ops/collect/name`: a locked name changed by support, on the page with this handle. */
export const opsCollectNameRequestSchema = opsCollectNameChangeSchema
  .extend({ handle: z.string().trim().min(1).max(40) })
  .strict();
export type OpsCollectNameRequest = z.infer<typeof opsCollectNameRequestSchema>;

/** What a You collect staff action came to (a pending request answers 202 instead). */
export interface OpsCollectActed {
  done: true;
}

// COLLECT_COPY lives in copy.ts (no zod), so public pages can import it on its own.
export {
  COLLECT_BANK_NAME_NOTICES,
  COLLECT_COPY,
  COLLECT_HELD_NOTE,
  COLLECT_HELD_WORDS,
  COLLECT_NAME_RECHECK_NOTICE,
  COLLECT_WITHDRAW_WORDS,
} from './copy.js';

/**
 * Task 15 follow-up: TipMe's own money against what it holds for recipients (Task 11's reserve
 * check), per currency, from its latest reading. `level` is `unknown` when that reading could not
 * read the balance (no available or own money then). Staff screens may name the partner.
 */
export interface OpsCollectReserveCurrency {
  provider: string;
  currency: string;
  availableMinor: string | null;
  heldMinor: string;
  ownMinor: string | null;
  level: 'ok' | 'warning' | 'critical' | 'broken' | 'unknown';
  warningMinor: string;
  criticalMinor: string;
  readAt: string;
}

/** `GET /v1/ops/collect/reserve`. */
export interface OpsCollectReserve {
  currencies: OpsCollectReserveCurrency[];
  /**
   * What the latest check found of the payout schedule, per provider (Task 15b, I1): `auto`
   * (automatic payouts on), `manual` (off), `unread` (the read failed) or `not_checked` (You collect
   * not in use, so it isn't asked for).
   */
  autoPayouts: {
    provider: string;
    state: 'manual' | 'auto' | 'unread' | 'not_checked';
    readAt: string;
  }[];
  /** Open `collect_invariant_broken`, `collect_auto_payout_on` and `collect_own_money_wait` issues. */
  issues: { id: string; kind: string; openedAt: string; summary: string }[];
  /**
   * New You collect sign-ups are paused (they go to account collects) while a
   * `collect_invariant_broken` issue is open: the oldest such issue, for the Ops banner's link.
   * Null when sign-ups aren't paused. Absent from an older API.
   */
  signupsPaused: { issueId: string } | null;
}
