import { z } from 'zod';
import type { TipPurpose } from './checkout.js';
import { withdrawalPinSchema } from './withdrawal-pin.js';

/** What a recipient's dashboard shows. Amounts are decimal strings of minor units. */
export interface DashboardSummary {
  currency: string;
  availableMinor: string;
  confirmingMinor: string;
  /**
   * You collect: money TipMe holds for the recipient, never part of `availableMinor` and never
   * withdrawable until it arrives. Before they are verified it is `keptMinor` ("Kept for you until
   * you add your bank account"); after, `onItsWayMinor` (shown as "Arriving"). "0" for everyone
   * else. What is held while a refund of one of their tips is settled is neither: `refundHeldMinor`
   * (shown under "On hold"). The words are `MONEY_WORDS` and `COLLECT_HELD_WORDS`.
   */
  keptMinor: string;
  onItsWayMinor: string;
  refundHeldMinor: string;
  /**
   * What a dispute on their tips holds (fix round 1, I4): the balance's dispute term, net of the
   * tip's refunds so it is counted once (RI4), plus shares held in review for a dispute (RM11).
   * Never part of `availableMinor`; shown under "On hold" and in the one total.
   */
  disputeHeldMinor: string;
  /**
   * What a collect refund of one of their tips is about to take back (G1 item 2): the refund's
   * reservation before its transfer back is paid. The balance's own reserve term, so counted once
   * (the dispute part leaves it out, RI4). Never part of `availableMinor`; shown under "On hold" and
   * in the one total. "0" once the transfer back is paid (then it is `refundHeldMinor`).
   */
  refundReservedMinor: string;
  /**
   * G1 item 1: when the money arriving to a verified You collect recipient (`onItsWayMinor`) will
   * all have been sent on to their account (an ISO instant): the latest release time of their
   * waiting shares plus 5 minutes (the sweep and the payment partner's confirmation), rounded up to
   * the minute, only while every one is still ahead and nothing stops it. Null when that can't
   * be known (a share past its time, held in review, the bank being checked), with nothing waiting,
   * and for everyone else. Shown as "Ready to withdraw by {time}" in place of "Arriving".
   */
  arrivingReadyAt: string | null;
  today: string;
  yesterday: string;
  thisWeek: string;
  lastWeek: string;
  last7Days: { date: string; netMinor: string }[];
  /** False when part of the balance was collected by a provider TipMe cannot pay out through yet. */
  withdrawalsAvailable: boolean;
  /**
   * Fee waivers (spec 2026-11-23 §7, W17): TipMe pays the fee on this page's new tips. Set only
   * while a TipMe-pays tip rule is in force for the page and tip waivers aren't paused (TipMe's
   * balance at the partner reads low, W6), so the line never promises what a new tip wouldn't get.
   * `endsAt` is the instant cover stops (an ISO instant, the start of the Lagos day after the last
   * day covered), or null with no end date. Null when today's rules apply.
   */
  tipFeeWaiver: { endsAt: string | null } | null;
}

/**
 * Browsing sessions that opened the owner's page today (Lagos day), from the anonymous analytics
 * events only; null while analytics are off, so no misleading zero is shown.
 */
export interface VisitsToday {
  visits: number | null;
}

export type TipState = 'paid' | 'confirming' | 'failed' | 'cancelled';

export interface MyTipRow {
  tipId: string;
  at: string;
  supporterLabel: string | null;
  hasMessage: boolean;
  /**
   * The message body, only when the tip is paid and the message is neither hidden nor reported;
   * otherwise null. `hasMessage` is false for a flagged message, true for an unpaid tip's message.
   */
  note: string | null;
  grossMinor: string;
  netMinor: string;
  state: TipState;
  /** Paid by card from abroad, in dollars (ADR-0018). Every amount here is in naira. */
  fromAbroad?: true;
}

export interface MyTipDetail {
  tipId: string;
  state: TipState;
  at: string;
  supporterLabel: string | null;
  /** Why the supporter tipped; shown with a paid tip only. */
  purpose: TipPurpose | null;
  message: string | null;
  /** The campaign the tip was made through; null when it came through the page. */
  campaignName: string | null;
  /**
   * The tip link's source tag (`?src=` on a link, the tip button or a QR code; public API step 7);
   * null when there was none. The page owner's only: never shown to supporters.
   */
  linkTag: string | null;
  /** The recipient hid this message (PR-011); its text is no longer returned. */
  messageHidden: boolean;
  /** The recipient reported it to TipMe. */
  messageReported: boolean;
  currency: string;
  grossMinor: string;
  platformFeeMinor: string;
  providerFeeMinor: string;
  netMinor: string;
  feePolicyVersion: string;
  /**
   * Fee waivers (W17): this tip's own quote was priced under a TipMe-pays rule, so TipMe covered its
   * fee. Read from what the quote recorded, never from today's rules: a waiver ending later
   * doesn't change it. A fee-free credit is not a waiver, so it is false for one.
   */
  feeCoveredByTipMe: boolean;
  /** Paid by card from abroad, in dollars (ADR-0018). Every amount here is in naira. */
  fromAbroad?: true;
  /**
   * Public API step 9 (F7): the app the tip came through (a connection's checkout), and its fee,
   * paid by the supporter on top: never from the tip. Null when it didn't come through an app.
   */
  app?: {
    name: string;
    feeMinor: string;
    /** F7: TipMe refunded the tip, or the supporter's bank took it back (a lost dispute). */
    reversal?: {
      kind: 'refund' | 'chargeback';
      amountMinor: string;
      at: string;
    } | null;
  } | null;
  proof: {
    verified: boolean;
    provider: string | null;
    referenceTail: string | null;
    verifiedAt: string | null;
    ledgerTransactionId: string | null;
  };
}

export interface ActivityRow {
  kind: 'tip' | 'withdrawal';
  id: string;
  at: string;
  amountMinor: string;
  state: string;
  supporterLabel: string | null;
  /** The bank a withdrawal went to, as recorded when it was requested. Null for tips. */
  bank: WithdrawalBank | null;
}

/** The bank a withdrawal was sent to, as recorded when it was requested. Never the current bank. */
export interface WithdrawalBank {
  bankName: string;
  last4: string;
}

export type WithdrawalState =
  'requested' | 'processing' | 'in_review' | 'sent' | 'failed' | 'reversed';

export interface WithdrawalRow {
  payoutId: string;
  /** When it was requested (the list's order and cursor). */
  requestedAt: string;
  /** When it was paid, if it was. */
  paidAt: string | null;
  currency: string;
  amountMinor: string;
  state: WithdrawalState;
  /** Null for a payout recorded without a destination (before banks were kept, or pretend). */
  bank: WithdrawalBank | null;
  /**
   * A request paid as parts across providers: every part's amount and state, in order, failed ones
   * included. Null when one payout paid it; then `amountMinor` and `state` are that payout's. For
   * parts, `amountMinor` is the sum of the parts that have not failed (a failed part's money is back
   * in the balance), or of all of them when every part failed. `state` comes from the parts that
   * have not failed: `sent` only when all of those are sent, otherwise the least advanced of them;
   * `failed` only when every part failed. `paidAt` is set only when every part not failed is sent.
   * Never names a provider.
   */
  parts: { amountMinor: string; state: WithdrawalState }[] | null;
}

/**
 * What `POST /v1/me/withdrawals` (and a business's) answers: the request's payouts, in order.
 * `payoutId` is part 1, or the only payout; `groupId` is null when one payout carries it all.
 * Amounts are minor units of NGN; never names a provider.
 */
export interface WithdrawalRequestResult {
  payoutId: string;
  status: string;
  groupId: string | null;
  parts: { payoutId: string; amountMinor: string; status: string }[];
}

export interface WithdrawalsPage {
  items: WithdrawalRow[];
  nextCursor: string | null;
}

export const myWithdrawalsQuerySchema = z
  .object({
    cursor: z.string().max(200).optional(),
    limit: z.coerce.number().int().min(1).max(50).optional(),
  })
  .strict();

/** Only tips with a note the recipient can read. */
export const myTipsNoteSchema = z.enum(['with']);

/** Only tips without a supporter name. */
export const myTipsWhoSchema = z.enum(['anonymous']);

/** `from=abroad`: only tips paid by card from abroad. */
export const myTipsFromSchema = z.enum(['abroad']);

/** Paid tips in one period: how many, and what the recipient keeps (net). */
export interface TipPeriodTotals {
  count: number;
  keptMinor: string;
}

/** Every tip ever paid to the recipient. Tips still being confirmed are not counted. */
export interface TipTotals {
  currency: string;
  /** Sum of what the recipient received (net of the TipMe fee each tip recorded) from paid tips. */
  receivedNetMinor: string;
  /** Number of paid tips. TipMe keeps no supporter identity, so this is not a count of people. */
  paidTipCount: number;
  /** Rows `status=all` lists. */
  allCount: number;
  /** Paid tips with a readable note: the `status=paid&note=with` rows. */
  withNoteCount: number;
  /** Rows `status=all&who=anonymous` lists. */
  anonymousCount: number;
  /**
   * Rows `status=all&from=abroad` lists, and whether there are any (the chip shows only then). Neither
   * is sent when there are none.
   */
  abroadCount?: number;
  hasAbroad?: boolean;
  /** Rows `status=confirming` lists. */
  confirmingCount: number;
  /** Paid tips of today (Lagos day), at net. */
  today: TipPeriodTotals;
  /** Paid tips of this week (Lagos ISO week, Monday), at net. */
  thisWeek: TipPeriodTotals;
}

/**
 * `feePaidBy` is who the quote on screen showed paying the transfer fee (Ruling R6, profit guards):
 * when the request decides otherwise it is refused `WITHDRAWAL_FEE_CHANGED`, so nobody is charged a
 * fee they did not see. Optional for one release so a screen loaded before it still works: without
 * it the request decides the payer as it always has.
 */
export const withdrawalRequestSchema = z
  .object({
    amountMinor: z.string().regex(/^\d{1,12}$/),
    feePaidBy: z.enum(['user', 'tipme']).optional(),
  })
  .strict();

/**
 * A person's own withdrawal (`POST /v1/me/withdrawals`) and a business's by one of its owners
 * (`POST /v1/me/businesses/{businessId}/withdrawals`): the same, with the signed-in person's own
 * withdrawal PIN, needed while `GET /v1/me/withdrawal-pin` says `required` (ADR-0017). It is checked,
 * never stored or logged, and ignored while the switch is off.
 */
export const myWithdrawalRequestSchema = withdrawalRequestSchema
  .extend({ pin: withdrawalPinSchema.optional() })
  .strict();

/** What the recipient can withdraw now and, if nothing, why. Amounts are minor units of NGN. */
export type WithdrawalQuote =
  | {
      state: 'ready';
      withdrawableMinor: string;
      ledgerMinor: string;
      providerMinor: string;
      /** The transfer fee the user pays on a withdrawal: '0' when TipMe pays it. */
      feeMinor: string;
      /**
       * What each part of a full withdrawal would be, in the order they are paid, when the balance
       * is held in more than one place: more than one entry means it may arrive as that many
       * payments. Amounts only.
       */
      capsMinor: string[];
      /** Some of the balance can't be withdrawn right now; the rest can. Try again later. */
      partial: boolean;
      /** Adding the bank details again would make all of the balance withdrawable. */
      bankDetailsNeeded: boolean;
      /** Some money is held where withdrawals can't reach it now; it isn't in this quote. */
      heldElsewhere: boolean;
      /**
       * Who pays the partner's fee. 'user' by default, for a person (owner, 25 Nov 2026; it replaces
       * 18 Nov's two free a day) and a business (since 12 Nov 2026): the fee comes off the amount
       * chosen (withdrawing ₦10,000 receives ₦9,950). 'tipme' while a withdrawal fee waiver is in
       * force for the account (spec 2026-11-23 §4: its own rule, else its kind's; a business's old
       * `business_payout_fee_absorbed` switch is now its kind rule), or when an unused top-up TipMe
       * already sent to the account can pay it. The request sends it back (Ruling R6) so a change
       * since is refused.
       */
      feePaidBy: 'user' | 'tipme';
      /**
       * Every provider read, in drain order: what it can pay now, its fee (as `feeMinor`: '0' on a
       * person's page when TipMe pays) and who would pay it. Who pays can differ by provider (an
       * unused top-up is held at one only), so the screen decides the amount typed with
       * `withdrawalFeeFor`, from the same split the request makes, and sends that payer. Absent from
       * an API before this release: then `feePaidBy` decides.
       */
      feeParts?: {
        capMinor: string;
        feeMinor: string;
        feePaidBy: 'user' | 'tipme';
      }[];
      /**
       * A person's page: which withdrawal of the Lagos day this one would be (not counting failed
       * ones). A business: 1. Nothing reads it to price a withdrawal now.
       */
      ordinalToday: number;
      /** Always 0: nobody has free withdrawals (owner, 25 Nov 2026). Kept for older screens. */
      freePerDay: number;
      destination: { bankName: string; last4: string };
      /**
       * A person on You collect (G1 fix round 1): the most the new-account limits let them withdraw
       * now (the first-withdrawal cap and what is left of today's limit, the smaller); null with no
       * such limit, and always for a business or an organisation. Absent from an API before it.
       */
      limitRoomMinor?: string | null;
      /**
       * A business (28 Dec 2026): the most it can withdraw in a Lagos day, and what is left of it
       * today. `withdrawableMinor` is already within it. Absent for anyone else, and from an API
       * before it.
       */
      dailyLimit?: { limitMinor: string; leftMinor: string };
    }
  | { state: 'setup_needed'; requirementsDue: string[]; onboardingUrl?: string }
  | { state: 'no_destination' }
  /**
   * The bank is saved but can't be paid to yet. `reason` is given for a business (27 Dec 2026):
   * TipMe is checking the name on it, the business was renamed since that check, or it replaced
   * another bank and withdrawals to it start at `until`. Without one, our payment partner is
   * checking it.
   */
  | {
      state: 'destination_pending';
      reason?: 'name_check' | 'name_changed' | 'new_bank';
      until?: string;
    }
  // `review` covers holds whose cause staff keep to themselves (a reported account takeover).
  | {
      state: 'paused';
      reason:
        | 'reversal'
        | 'in_debt'
        | 'unexpected_payout'
        | 'review'
        | 'switched_off'
        /** A business's: TipMe suspended the business. Its own page gives staff's reason. */
        | 'business_suspended';
    }
  | { state: 'provider_unavailable' };

/** The quote, and whether the provider itself is checking a withdrawal already under way. */
export type WithdrawalQuoteResponse = WithdrawalQuote & { inReview: boolean };

/**
 * `GET /v1/me/withdrawal-quote?scope=local`, what a live update reads: only what TipMe's own
 * records decide, so a signal never makes a call to the payment partner. `unchecked` means
 * nothing on TipMe's side stops a withdrawal; how much can go needs the full quote.
 */
export const withdrawalQuoteQuerySchema = z
  .object({ scope: z.enum(['local']).optional() })
  .strict();
export type WithdrawalQuoteLocalResponse =
  WithdrawalQuoteResponse | { state: 'unchecked'; inReview: boolean };

export interface NotificationView {
  id: string;
  kind: string;
  tipId: string | null;
  momentId: string | null;
  reportId: string | null;
  /** A business invitation (kind `business_invitation`): it is answered on the Work page. */
  invitationId: string | null;
  /** A giving organisation (kinds `giving_verified`, `giving_more_needed`): the notice links to its Giving page. */
  givingOrganisationId: string | null;
  /** A business (kinds `business_verified`, `business_pro_*`): a Business Pro notice links to its plan. */
  businessId: string | null;
  title: string;
  body: string;
  read: boolean;
  createdAt: string;
}

/** A recipient's week. `topSupporterLabel` is private: it never goes into anything shareable. */
export interface WeeklyReportData {
  week: string;
  totalNetMinor: string;
  changePct: number | null;
  tipCount: number;
  notesCount: number;
  bestDay: { date: string; netMinor: string } | null;
  topSupporterLabel: string | null;
  moments: { key: string; title: string }[];
}

export interface MomentView {
  id: string;
  key: string;
  kind: string;
  title: string;
  sharedAt: string | null;
  createdAt: string;
}

/** A recipient reports a supporter's message (PR-011). */
export const messageReportSchema = z
  .object({ reason: z.enum(['abusive', 'spam', 'other']) })
  .strict();
export type MessageReportReason = z.infer<typeof messageReportSchema>['reason'];
