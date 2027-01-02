import type {
  OpsFreezeReleased,
  OpsIssue,
  SignInCheckProblem,
  OpsIssueOutcome,
} from '@tipme/contracts';
import { and, desc, eq, isNull, lt, sql } from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import {
  issueNotes,
  issues,
  paymentAccounts,
  paymentAttempts,
  paymentIntents,
  payouts,
  phoneRecoveries,
  profiles,
  tips,
  users,
  withdrawalHolds,
  type IssueKind,
  type IssueSeverity,
  type IssueSubject,
} from '../schema.js';
import type {
  GIVING_ROUTE_ISSUE_KINDS,
  GIVING_SETTLEMENT_ISSUE_KINDS,
} from '@tipme/contracts';
import {
  GIVING_ROUTE_ISSUE_SEVERITY,
  GIVING_ROUTE_ISSUE_SUMMARY,
} from './giving-route-issues.js';
import {
  GIVING_SETTLEMENT_ISSUE_SEVERITY,
  GIVING_SETTLEMENT_ISSUE_SUMMARY,
} from './giving-settlement-issues.js';
import type { GivingIssueSummaryInput } from './giving-issue-summary.js';
import { enqueueOutbox } from './outbox.js';
import { recordAudit } from './audit.js';
import { lockCollectReserve } from './collect-reserve-lock.js';
import { dollarsWaitingSince } from './dollar-state.js';
import { guarded, OperationError } from './errors.js';
import { newId } from './ids.js';
import { canonicalId, readMailboxes, sharesMailbox } from './staff.js';

const STUCK_AFTER_MS = 30 * 60 * 1000;
/** Tips from abroad: dollars paid longer ago than this should have been exchanged. */
const waitingBefore = (now: Date) => new Date(now.getTime() - 5 * 86_400_000);
const ACTED_ALONE_CLOSES_AFTER_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * The issues that place a hold, and so the only ones that keep it. A failed withdrawal or an unknown
 * start says nothing about why a hold was placed, and some of them never close.
 */
const HOLD_KINDS = [
  'payment_reversed',
  'provider_in_debt',
  'payout_unexpected',
  'account_takeover_reported',
] as const satisfies readonly IssueKind[];
const HOLD_KINDS_SQL = sql.join(
  HOLD_KINDS.map((kind) => sql`${kind}`),
  sql`, `,
);

/** Outbox alerts that need a person, and the issue kind each becomes. */
const EVENT_KINDS: Record<string, IssueKind> = {
  'payment.mismatch': 'payment_mismatch',
  'payment.conflict': 'payment_conflict',
  'payment.unresolved': 'payment_unresolved',
  'payment.reversed': 'payment_reversed',
  'payout.failed': 'payout_failed',
  'payout.conflict': 'payout_conflict',
  'provider_event.conflict': 'provider_event_conflict',
  'ops.acted_alone': 'staff_acted_alone',
  'ops.approval_pending': 'staff_approval_pending',
  'ops.last_approver_removed': 'staff_last_approver_removed',
  // Paid Pro (ADR-0015).
  'pro.amount_mismatch': 'pro_amount_mismatch',
  'pro.late_payment': 'pro_late_payment',
  'pro.conflict': 'pro_conflict',
  'pro.reversed': 'pro_reversed',
  'pro.collect_unknown': 'pro_collect_unknown',
  'pro.charge_unknown': 'pro_collect_unknown',
  'pro.refund_failed': 'pro_refund_failed',
};
export const ISSUE_EVENT_NAMES: ReadonlySet<string> = new Set(
  Object.keys(EVENT_KINDS),
);
/** Alerts about what a staff member did, or asked for: the issue records who. */
const OWN_ALERT_EVENTS: ReadonlySet<string> = new Set([
  'ops.acted_alone',
  'ops.approval_pending',
  'ops.last_approver_removed',
]);

const SEVERITY: Record<IssueKind, IssueSeverity> = {
  payment_mismatch: 'money',
  payment_conflict: 'money',
  payment_unresolved: 'money',
  payment_attempt_unresolved: 'money',
  payment_account_unresolved: 'account',
  payment_account_setup_failed: 'account',
  payment_reversed: 'money',
  payment_settlement_currency: 'money',
  payout_failed: 'money',
  payout_conflict: 'money',
  payout_unexpected: 'money',
  payout_unresolved: 'money',
  payout_fee_short: 'money',
  payout_fee_adjusted: 'info',
  payout_held: 'money',
  bank_not_in_naira: 'money',
  account_takeover_reported: 'money',
  provider_in_debt: 'money',
  reserve_empty: 'money',
  provider_key_refused: 'money',
  provider_event_conflict: 'money',
  stuck_tip: 'info',
  unmatched_event: 'info',
  pending_recovery: 'account',
  message_reported: 'account',
  profile_reported: 'account',
  invite_reported: 'account',
  staff_acted_alone: 'account',
  staff_approval_pending: 'info',
  staff_last_approver_removed: 'account',
  username_take_back_unnoticed: 'account',
  username_take_back_overdue: 'account',
  business_waiting: 'info',
  business_note_reported: 'account',
  business_bank_name: 'account',
  business_rename: 'info',
  share_report: 'account',
  balance_below_zero: 'money',
  pro_amount_mismatch: 'money',
  pro_late_payment: 'info',
  pro_conflict: 'money',
  pro_reversed: 'money',
  support_request: 'account',
  pro_collect_unknown: 'money',
  pro_refund_failed: 'money',
  share_transfer_stuck: 'money',
  tip_refund_failed: 'money',
  // You collect (ADR-0016, proposed). Nothing opens these until the later You collect PRs.
  collect_transfer_stuck: 'money',
  collect_transfer_review: 'money',
  collect_in_debt: 'money',
  collect_invariant_broken: 'money',
  collect_reserve_low: 'money',
  collect_auto_payout_on: 'money',
  collect_recon_mismatch: 'money',
  collect_same_bank: 'account',
  dispute_opened: 'money',
  dispute_deadline: 'money',
  dispute_fee_unposted: 'money',
  collect_refund_gap: 'money',
  collect_own_money_wait: 'money',
  provider_split_short: 'money',
  provider_unconnected_money: 'money',
  giving_waiting: 'info',
  fee_waiver_ending: 'info',
  fee_waivers_paused: 'money',
  same_bank_notice: 'account',
  sign_in_code_spike: 'account',
  collect_bank_name: 'account',
  partner_app_deauthorized: 'account',
  developer_key_paused: 'account',
  developer_app_paused: 'account',
  // Tips from abroad (ADR-0018).
  dollars_waiting: 'money',
  dollar_rate_jump: 'money',
  // Giving phase 2: each slice adds its severities in its own file, never in this list.
  ...GIVING_ROUTE_ISSUE_SEVERITY,
  ...GIVING_SETTLEMENT_ISSUE_SEVERITY,
};

// Giving phase 2: each slice's summaries live in its own file, never as a case below.
const GIVING_SLICE_SUMMARY: Record<
  string,
  (input: GivingIssueSummaryInput) => string
> = {
  ...GIVING_ROUTE_ISSUE_SUMMARY,
  ...GIVING_SETTLEMENT_ISSUE_SUMMARY,
};
type GivingSliceKind = (
  typeof GIVING_ROUTE_ISSUE_KINDS | typeof GIVING_SETTLEMENT_ISSUE_KINDS
)[number];

/** The bot check on sign-in codes is on but protecting nothing (sign-in-check-issue.ts opens these). */
const SIGN_IN_CHECK_SUMMARY: Record<SignInCheckProblem, string> = {
  not_set_up:
    '“Bot check on sign-in codes” is on but protecting nothing: TURNSTILE_SITE_KEY or TURNSTILE_SECRET_KEY is missing from the API’s settings. Codes go out under the ordinary limits. Add both keys, or turn the switch off. This closes itself once the check works.',
  keys_refused:
    '“Bot check on sign-in codes” is on but protecting nothing: Cloudflare refused its keys. Check the two weren’t swapped or mistyped, and that the secret wasn’t changed in Cloudflare. Codes go out under the ordinary limits. This closes itself once the check works.',
  unreachable:
    '“Bot check on sign-in codes” is on but protecting nothing: TipMe’s server gets no usable answer from Cloudflare. Codes go out under the ordinary limits. Check cloudflarestatus.com. This closes itself once the check works.',
};

/** Plain words for the inbox. Ids and the public handle only: never names, messages or numbers. */
function summaryOf(
  kind: IssueKind,
  handle: string | null,
  subject: IssueSubject = {},
  otherHandle: string | null = null,
): string {
  // Business Pro (owner, 22 Dec 2026): a business's payment names no page.
  const page = handle
    ? `@${handle}`
    : subject.businessId && kind.startsWith('pro_')
      ? 'a business'
      : 'a recipient';
  // Closing the issue is what settles a Pro payment's review (proPaymentUnderReview).
  const blocksBuying =
    " They can't pay for Pro again until this issue is closed.";
  switch (kind) {
    case 'payment_mismatch':
      // TipMe Giving (Task 18): a gift's read-back, not a tip's.
      if (subject.giftId)
        return 'The provider reported a different amount or currency for a gift to a Giving organisation. Nothing was booked; the gift is marked failed.';
      return `The provider reported a different amount or currency for a tip to ${page}. Nothing was booked.`;
    case 'payment_conflict':
      return `The provider says a payment succeeded for a tip to ${page} that had already ended. Money may have been taken.`;
    case 'payment_unresolved':
      return `The provider has no record of a payment for a tip to ${page} after 30 minutes.`;
    case 'payment_attempt_unresolved':
      return `A Bachs checkout for a tip to ${page} has an unknown outcome. Find and verify the checkout in Bachs Dashboard; do not retry it.`;
    case 'payment_account_unresolved':
      return `Bachs account setup for ${page} has an unknown outcome. Confirm the recipient account in Bachs Dashboard before linking it.`;
    case 'payment_account_setup_failed':
      return `Manual payouts could not be set on the payment account for ${page}. They can't withdraw, and can't finish setup if it isn't done. TipMe keeps trying, and this closes itself once it works. If it stays open, check the account at the provider.`;
    case 'payment_reversed':
      return `Bachs reported a refund or dispute on a paid tip to ${page}. TipMe changed no balance: review it in Bachs Dashboard.`;
    case 'payment_settlement_currency':
      return `Bachs took a tip to ${page} but settled it in another currency, so it cannot confirm the fee. Turn on NGN under Currencies held for their Bachs account, then confirm the fee below.`;
    case 'payout_failed':
      return `A withdrawal for ${page} failed. The money is back in their balance.`;
    case 'payout_conflict':
      return `The provider’s record of a withdrawal for ${page} conflicts with TipMe’s.`;
    case 'payout_unexpected':
      return `The provider paid out money for ${page} that TipMe did not ask for. Withdrawals for them are on hold until it is checked.`;
    case 'payout_unresolved':
      return `A withdrawal for ${page} has an unknown outcome. Find it at the provider and verify it; do not start it again.`;
    case 'payout_fee_adjusted':
      return `The provider charged a different fee for a withdrawal for ${page} than the one taken from the amount. The difference was settled on their balance (more taken, or less credited back); TipMe paid nothing. For information.`;
    case 'payout_fee_short':
      return `The provider charged more for a withdrawal for ${page} than the fee TipMe charged them or covered, so their balance there is short by the difference. TipMe absorbs it: top it up.`;
    case 'payout_held':
      return `A withdrawal for ${page} was not started because their withdrawals went on hold first. Nothing was sent, and the money stays reserved.`;
    case 'bank_not_in_naira': {
      const whose = subject.organisationId
        ? 'an organisation'
        : subject.businessId
          ? 'a business'
          : page;
      return `The provider saved a bank for ${whose} in a currency other than naira and wouldn’t correct it, so it wasn’t added in TipMe. They were told it couldn’t be accepted. Check the account’s country and the bank’s currency at the provider.`;
    }
    case 'provider_in_debt':
      return `The provider reports ${page}’s account owes it money. Withdrawals for them are on hold until it is settled.`;
    case 'reserve_empty':
      return 'The platform reserve could not cover a payout fee, so withdrawals are waiting. Nothing failed and the recipients were not told. Top up the reserve: they start again once a reading is at the alert level, and this closes itself.';
    case 'provider_key_refused':
      return 'The provider refused TipMe’s API key. Withdrawals are waiting and adding a bank account is unavailable; recipients are told to try later. Check the key and its permissions, then resolve this. Waiting withdrawals start again at the next reserve reading at the alert level.';
    case 'provider_event_conflict':
      return `The provider sent the same event twice with different contents (tip to ${page}).`;
    case 'stuck_tip':
      return `A tip to ${page} has been confirming for more than 30 minutes.`;
    case 'unmatched_event':
      return 'The provider sent an event TipMe could not match to any payment or withdrawal.';
    case 'message_reported':
      return `${page} reported a supporter’s message. Reveal it (with a reason) to review it.`;
    case 'profile_reported':
      return `Visitors reported ${page} (impersonation, a scam or abuse). Check the page, and pause it if needed.`;
    case 'invite_reported':
      return `Someone who opened an invite to get a tip said they don’t know who sent it (${handle ? `sent by ${page}` : subject.userId ? 'sent by an account without a page' : 'sent without an account'}). The invite is closed. Read the names with Reveal, and pause the page if needed.`;
    case 'account_takeover_reported':
      if (!subject.profileId)
        return 'Someone reported that an account with no page was taken over. Staff froze its withdrawals, including its businesses’ and any it asks for at an organisation; the audit log has why. Once the real owner has it back, resolve this to release them.';
      return `Someone reported that ${page}’s account was taken over. Staff froze its withdrawals; the audit log has why. Once the real owner has it back, resolve this to release them.`;
    case 'staff_acted_alone':
      return 'A staff member took a serious action without a second person, because none was available.';
    case 'staff_approval_pending':
      return 'A serious action is waiting for a second person. Decide it under Approvals.';
    case 'staff_last_approver_removed':
      return 'A staff change left nobody else to act as second person, so one person can now take serious actions alone.';
    case 'username_take_back_unnoticed':
      return `A username take-back for ${page} was approved 24 hours ago, but the notice hasn't reached them by email or on their dashboard. It goes ahead after 14 days if it never does. Cancel it under Usernames if needed.`;
    case 'username_take_back_overdue':
      return `A username take-back for ${page} is more than an hour past its deadline and hasn't completed. The worker retries every minute.`;
    case 'business_waiting':
      return 'A business is waiting to be verified. Check its name, address and contact before its codes go live.';
    case 'giving_waiting':
      return 'An organisation is waiting to be verified. Check its documents and contact before its giving page goes live.';
    case 'business_note_reported':
      return 'A note a supporter wrote about someone at a business was reported. Read it only through Reveal.';
    case 'business_bank_name':
      return 'A business’s bank account name didn’t match the business’s name. Its withdrawals wait until staff approve or refuse it.';
    case 'business_rename':
      return 'A business asked for a new name. Customers see the old one until staff approve or refuse it on its page.';
    case 'share_report':
      return 'Someone who works at a business reported it over a share of their tips. The business is never told.';
    case 'balance_below_zero':
      return subject.oauthAppId
        ? "A lost dispute took an app's fee back after it was withdrawn, so the app's App earnings are below zero. Its withdrawals stop until they are back above zero. Nothing is collected automatically."
        : `A reversed tip left a balance below zero (${page} or a business). Withdrawals for it stop until it is back above zero. Nothing is collected automatically.`;
    case 'pending_recovery':
      return `Someone asked to move ${handle ? `@${handle}’s` : 'an'} account to a new number by email recovery. It waits 24 hours.`;
    case 'pro_amount_mismatch':
      return `A Pro payment for ${page} came back from the partner with a different amount or currency than its purchase. Nothing was booked and no Pro month started. Check it in the partner dashboard.${blocksBuying}`;
    case 'pro_late_payment':
      return `A Pro payment for ${page} was confirmed after its checkout had ended (a late bank transfer). It was credited: their Pro month starts from the confirmation.`;
    case 'pro_conflict':
      return `The partner reported a Pro payment for ${page} as failed after TipMe had confirmed it paid, or a paid one that couldn't start a month. Check it in the partner dashboard.${blocksBuying}`;
    case 'pro_collect_unknown':
      if (subject.chargePurchaseId)
        return `An automatic Pro renewal for ${page} was sent to the partner 23 hours ago or more and still isn't settled: no clear answer came, or the partner has the charge and hasn't said paid or failed. The card may have been charged. TipMe won't charge it again, and nothing else can be bought until this is settled. Look for reference ${subject.chargePurchaseId} in the partner dashboard.`;
      return `A Pro payment from ${page}'s TipMe balance got no clear answer from the partner and none was found when read back. Its amount stays reserved; nothing was booked. Check the partner dashboard for a transfer from their account before releasing it.`;
    case 'pro_refund_failed':
      if (subject.unansweredRefundId)
        return `A Pro refund for ${page} was sent to the partner a day or more ago and got no clear answer, so the money may already have gone back. Nothing was booked and TipMe won't send it again. Look for reference tipme-pro-refund-${subject.unansweredRefundId} in the partner dashboard before doing anything else.`;
      return `The partner could not refund a Pro card payment for ${page}. Their Pro month is unchanged and nothing was booked. A failed refund doesn't count, so it can be asked again.`;
    case 'pro_reversed':
      return `The partner reported a refund or dispute on a Pro payment for ${page}. A paid refund or a lost dispute ends that Pro month; nothing else was changed.`;
    case 'share_transfer_stuck':
      return `A business share movement for ${page} needs checking: TipMe's partner refused to send it on, or answered with another amount. TipMe may be holding the money. Check the partner dashboard for the transfers in its group before doing anything; nothing is sent again until then.`;
    case 'tip_refund_failed':
      return `A tip refund staff approved for ${page} didn't happen at the partner: nothing moved and nothing was booked. A tip paid by bank transfer can't be refunded there; otherwise check the reason on the tip, and a failed refund can be asked again.`;
    case 'collect_transfer_stuck':
      return `Money TipMe holds for ${page} has been ready to transfer for over an hour and hasn't moved. Check TipMe's own balance at the partner; nothing is sent twice.`;
    case 'collect_transfer_review':
      return `A transfer of money TipMe holds for ${page} needs checking: the partner's answer didn't match, or it found no such transfer. Look for it in the partner dashboard before retrying.`;
    case 'collect_in_debt':
      return 'The partner reports TipMe’s own account is in debt. Every You collect transfer has stopped until this is resolved. Top up TipMe’s balance first.';
    case 'collect_invariant_broken':
      return 'TipMe’s balance at the partner is below what it holds for recipients. Money that belongs to recipients is short: top up TipMe’s balance now, and withdraw none of TipMe’s own money.';
    case 'collect_reserve_low':
      return 'TipMe’s own money in its partner balance, above what it holds for recipients, is below an alert level. It pays refunds, dispute fees and payout fees: top it up.';
    case 'collect_auto_payout_on':
      return 'Automatic payouts are on for TipMe’s own partner balance. Turn them off in the partner dashboard: held money could leave with TipMe’s earnings.';
    case 'collect_recon_mismatch':
      return `The partner's record of You collect transfers or disputes doesn't match TipMe's${handle ? ` for ${page}` : ''}. Check the partner dashboard; nothing was changed.`;
    case 'collect_same_bank':
      return `${page} added a bank account another page also uses. It is held until staff check it and clear it from You collect → Transfers.`;
    case 'same_bank_notice': {
      // The page that had the account first, named the same way (`subject.otherProfileId`).
      const earlier = otherHandle ? `@${otherHandle}` : 'a recipient';
      return `${page} saved the same bank account as ${earlier} before ${earlier}'s account was checked, so neither page is held. Check whether ${page} should be.`;
    }
    case 'dispute_opened':
      return `A supporter disputed a tip to ${page} that TipMe collected. Its amount is held from their balance while it is open. Add evidence before the deadline.`;
    case 'dispute_deadline':
      return `A dispute on a tip to ${page} must be answered within 48 hours, and no evidence has been sent yet.`;
    case 'dispute_fee_unposted':
      return `The partner charged a dispute fee on a tip to ${page} without saying in which currency, so nothing was booked. Check the fee in the partner dashboard.`;
    case 'collect_refund_gap':
      return `A refund on a tip to ${page} that TipMe collected couldn't take back everything it should have. Check what TipMe absorbed against the partner's record.`;
    case 'collect_own_money_wait':
      return 'A payout fee or fee return TipMe pays is waiting: paying it now would use money TipMe holds for recipients, or TipMe’s own money couldn’t be confirmed. Nothing failed and nobody was told. The note says why; they start again once a reserve reading allows it, and this closes itself.';
    case 'provider_split_short':
      return `The daily split check found that the payment providers hold less for ${handle ? page : 'a recipient or a business'} than TipMe's ledger owes them, by more than ₦100. Withdrawals stay capped by the ledger, so nothing is overpaid: find where the difference went (a refund or dispute after a withdrawal, for example) and cover it at that provider.`;
    case 'provider_unconnected_money':
      return 'A payment provider that is no longer connected still holds money owed to recipients or businesses, so they can’t withdraw it. Connect it again as withdraw-only to let it drain, or settle it with the provider. Nothing is sent through another provider.';
    case 'fee_waiver_ending':
      return 'A fee waiver ends within a day.';
    case 'fee_waivers_paused':
      return "Fee waivers paused: TipMe's balance is low.";
    case 'sign_in_code_spike':
      if (subject.signInCheck)
        return SIGN_IN_CHECK_SUMMARY[subject.signInCheck];
      return 'More sign-in codes than usual went this hour to email addresses with no TipMe account. Someone may be using sign-in to flood inboxes, which harms our sender reputation. Nothing was blocked: check the mail provider and the API logs. If it is an attack, turn on “Bot check on sign-in codes” in Switches.';
    case 'collect_bank_name':
      return `${page}'s bank account name didn't clearly match their legal name. Their withdrawals wait until staff approve or refuse it from You collect → Bank names.`;
    case 'support_request':
      return `A support request from ${page}. Reveal it to read their words and how to reach them.`;
    case 'developer_key_paused':
      // Ids only: the subject holds the account and the key's public id.
      return `A developer key of ${page} was paused for 24 hours: many payments from its checkouts failed within an hour, which can be card testing. Check the account's recent tips before it resumes.`;
    case 'developer_app_paused':
      // Ids only: the subject holds the account and the app's client id.
      return `A developer app connected to ${page} was paused on that account for 24 hours: many payments from its checkouts failed within an hour, which can be card testing. Check the account's recent tips and the app before it resumes.`;
    case 'partner_app_deauthorized':
      // Ids only (spec 2026-12-11): the subject holds the account, the API log the event id.
      return 'Our payment partner said an app connection to TipMe was disconnected. TipMe uses no app connections, so check the partner dashboard, and the API log webhook.app_deauthorized for the event id.';
    case 'dollars_waiting':
      return 'Tips paid in dollars have waited more than five days to be exchanged for naira, so their creators can’t withdraw them yet. Check TipMe’s dollar balance at the partner. This closes itself once none has waited that long.';
    case 'dollar_rate_jump':
      return 'The dollar rate read from the partner moved more than 10% from the last good one, so it wasn’t used and dollar tips are closed until a reading is back in line. If the new rate is right, store the dollar tip settings again: readings from before them aren’t compared.';
    default: {
      // Only the slices' kinds reach here: a kind with no case above that is not a slice kind fails
      // this `satisfies`, and a slice kind with no summary fails typecheck in its own file.
      kind satisfies GivingSliceKind;
      const input: GivingIssueSummaryInput = {
        page,
        handle,
        subject,
        otherHandle,
      };
      return GIVING_SLICE_SUMMARY[kind]!(input);
    }
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const idOf = (value: unknown) =>
  typeof value === 'string' && UUID.test(value) ? value : undefined;

/** Fills in the related ids (attempt → tip → page; payout → page) and finds the handle. */
async function completeSubject(
  tx: Database | Tx,
  subject: IssueSubject,
): Promise<{
  subject: IssueSubject;
  handle: string | null;
  rehearsal: boolean;
}> {
  const filled: IssueSubject = { ...subject };
  if (filled.attemptId && !filled.tipId) {
    const [row] = await tx
      .select({ tipId: tips.id })
      .from(paymentAttempts)
      .innerJoin(tips, eq(tips.intentId, paymentAttempts.intentId))
      .where(eq(paymentAttempts.id, filled.attemptId));
    if (row) filled.tipId = row.tipId;
  }
  if (filled.tipId && !filled.profileId) {
    const [row] = await tx
      .select({ profileId: tips.profileId })
      .from(tips)
      .where(eq(tips.id, filled.tipId));
    if (row) filled.profileId = row.profileId ?? undefined;
  }
  if (filled.payoutId && !filled.profileId) {
    const [row] = await tx
      .select({ profileId: payouts.profileId })
      .from(payouts)
      .where(eq(payouts.id, filled.payoutId));
    if (row) filled.profileId = row.profileId ?? undefined;
  }
  if (filled.userId && !filled.profileId) {
    const [row] = await tx
      .select({ id: profiles.id })
      .from(profiles)
      .where(eq(profiles.userId, filled.userId));
    if (row) filled.profileId = row.id;
  }
  let handle: string | null = null;
  let rehearsal = false;
  if (filled.profileId) {
    const [row] = await tx
      .select({
        handle: profiles.handle,
        userId: profiles.userId,
        rehearsalRunId: profiles.rehearsalRunId,
      })
      .from(profiles)
      .where(eq(profiles.id, filled.profileId));
    handle = row?.handle ?? null;
    rehearsal = Boolean(row?.rehearsalRunId);
    if (row?.userId && !filled.userId) filled.userId = row.userId;
  }
  return { subject: filled, handle, rehearsal };
}

/** The handle of a same-bank notice's other page (spec 2026-12-05 §4.5), which its summary names. */
async function otherHandleOf(
  tx: Database | Tx,
  kind: IssueKind,
  subject: IssueSubject,
): Promise<string | null> {
  if (kind !== 'same_bank_notice' || !subject.otherProfileId) return null;
  const [row] = await tx
    .select({ handle: profiles.handle })
    .from(profiles)
    .where(eq(profiles.id, subject.otherProfileId));
  return row?.handle ?? null;
}

export async function openIssue(
  tx: Database | Tx,
  input: {
    dedupeKey: string;
    kind: IssueKind;
    subject: IssueSubject;
    now: Date;
    /** Ids and plain words only: what is known about this case, after the kind's summary. */
    note?: string;
    /** Said instead of the kind's own summary, where that would be wrong. */
    summary?: string;
    /** A Pro member's support request: sorted first among open issues. */
    priority?: boolean;
  },
): Promise<{ id: string; opened: boolean }> {
  const { subject, handle, rehearsal } = await completeSubject(
    tx,
    input.subject,
  );
  const summary =
    input.summary ??
    summaryOf(
      input.kind,
      handle,
      subject,
      await otherHandleOf(tx, input.kind, subject),
    );
  const inserted = await tx
    .insert(issues)
    .values({
      id: newId(),
      dedupeKey: input.dedupeKey,
      kind: input.kind,
      severity: SEVERITY[input.kind],
      subject,
      summary: input.note ? `${summary} ${input.note}` : summary,
      openedAt: input.now,
      rehearsal,
      priority: input.priority === true,
    })
    .onConflictDoNothing({ target: issues.dedupeKey })
    .returning({ id: issues.id });
  if (inserted[0]) return { id: inserted[0].id, opened: true };
  // Already there (open or not): a hold in the same transaction still needs to point at it.
  const [existing] = await tx
    .select({ id: issues.id })
    .from(issues)
    .where(eq(issues.dedupeKey, input.dedupeKey));
  if (!existing) throw new OperationError('ISSUE_NOT_FOUND');
  return { id: existing.id, opened: false };
}

/** Our own names and ids only, and checked, so the note can't carry anything else. */
function actedAloneNote(payload: Record<string, unknown>): string {
  const action =
    typeof payload.action === 'string' && /^[a-z_.]{1,60}$/.test(payload.action)
      ? payload.action
      : 'unknown';
  const staff = idOf(payload.requestedBy) ?? 'unknown';
  // A switch closed by one person (live payments): which and when. Never the free-text Why: everyone
  // who reads issues sees this; the Why stays in the audit log and the owners' email.
  const closed =
    typeof payload.closedAlone === 'string' &&
    /^[a-z_]{1,60}$/.test(payload.closedAlone)
      ? payload.closedAlone
      : null;
  if (closed) {
    const at =
      typeof payload.at === 'string' && !Number.isNaN(Date.parse(payload.at))
        ? new Date(payload.at).toISOString()
        : 'unknown';
    return `Switch: ${closed} turned off by one person (closing needs no second person). Staff member: ${staff}. When: ${at}. The audit log has the reason. Someone else must close this; if nobody does, it closes itself after 30 days.`;
  }
  return `Action: ${action}. Staff member: ${staff}. The audit log has the reason. Someone else must close this; if nobody does, it closes itself after 30 days.`;
}

const PERMISSION_LIST = /^[a-z_.,]{1,400}$/;

/** Same care as above. A pending request closes its issue once decided; the other asks for a person. */
function staffAlertNote(
  eventType: string,
  payload: Record<string, unknown>,
): string {
  const actor = idOf(payload.requestedBy) ?? 'unknown';
  if (eventType === 'ops.approval_pending') {
    const action =
      typeof payload.action === 'string' &&
      /^[a-z_.]{1,60}$/.test(payload.action)
        ? payload.action
        : 'unknown';
    return `Action: ${action}. Requested by: ${actor}. This closes itself once the request is decided or expires.`;
  }
  const permissions =
    typeof payload.permissions === 'string' &&
    PERMISSION_LIST.test(payload.permissions)
      ? payload.permissions
      : 'unknown';
  return `Permissions: ${permissions}. Changed by: ${actor}. The audit log has the reason. Someone else must close this; if nobody does, it closes itself after 30 days.`;
}

/** One issue per outbox alert, keyed by the alert's dedupe key, so redelivery changes nothing. */
export function openIssueFromEvent(
  db: Database,
  input: { eventType: string; dedupeKey: string; payload: unknown; now?: Date },
): Promise<'opened' | 'duplicate' | 'ignored'> {
  const kind = EVENT_KINDS[input.eventType];
  if (!kind) return Promise.resolve('ignored');
  const payload = (input.payload ?? {}) as Record<string, unknown>;
  const subject: IssueSubject = {};
  for (const key of [
    'tipId',
    'attemptId',
    'payoutId',
    'profileId',
    'businessId',
    'providerEventRowId',
  ] as const) {
    const id = idOf(payload[key]);
    if (id) subject[key] = id;
  }
  // Who acted, so they can't be the one to close it.
  if (OWN_ALERT_EVENTS.has(input.eventType)) {
    const actor = idOf(payload.requestedBy);
    if (actor) subject.userId = actor;
  }
  // The charge's own reference at the partner, for staff to look it up.
  const purchaseId = idOf(payload.purchaseId);
  if (input.eventType === 'pro.charge_unknown' && purchaseId)
    subject.chargePurchaseId = purchaseId;
  const requestId = idOf(payload.requestId);
  if (input.eventType === 'ops.approval_pending' && requestId)
    subject.requestId = requestId;
  return guarded(async () =>
    (
      await openIssue(db, {
        dedupeKey: `event.${input.dedupeKey}`,
        kind,
        subject,
        now: input.now ?? new Date(),
        ...(input.eventType === 'payout.conflict'
          ? {
              note: 'It says the withdrawal was paid after TipMe recorded it as failed.',
            }
          : {}),
        ...(input.eventType === 'ops.acted_alone'
          ? { note: actedAloneNote(payload) }
          : {}),
        ...(input.eventType === 'ops.approval_pending' ||
        input.eventType === 'ops.last_approver_removed'
          ? { note: staffAlertNote(input.eventType, payload) }
          : {}),
      })
    ).opened
      ? 'opened'
      : 'duplicate',
  );
}

/**
 * Scheduled checks (run with reconciliation): tips confirming for more than 30 minutes, provider
 * events nobody could match, and pending phone recoveries. Each cause opens one issue.
 */
export function runIssueDetectors(
  db: Database,
  now: Date,
): Promise<{ opened: number }> {
  return guarded(async () => {
    let opened = 0;
    const stuckBefore = new Date(now.getTime() - STUCK_AFTER_MS);
    const stuck = await db.execute<{ id: string }>(sql`
      SELECT t.id FROM tips t
       WHERE t.created_at < ${stuckBefore}
         AND (t.status = 'PENDING_VERIFICATION'
              OR (t.status = 'AWAITING_PAYMENT' AND EXISTS (
                    SELECT 1 FROM payment_attempts a
                     WHERE a.intent_id = t.intent_id AND a.status = 'PENDING')))
         AND NOT EXISTS (SELECT 1 FROM issues i WHERE i.dedupe_key = 'stuck_tip.' || t.id)
       LIMIT 500`);
    for (const row of stuck.rows)
      if (
        (
          await openIssue(db, {
            dedupeKey: `stuck_tip.${row.id}`,
            kind: 'stuck_tip',
            subject: { tipId: row.id },
            now,
          })
        ).opened
      )
        opened += 1;
    const unmatched = await db.execute<{ id: string }>(sql`
      SELECT u.id FROM unmatched_provider_events u
       WHERE NOT EXISTS (SELECT 1 FROM issues i WHERE i.dedupe_key = 'unmatched.' || u.id)
         -- Parked for reconciliation, which applies it or opens payout_unexpected.
         AND NOT (u.provider = 'bachs' AND u.reason = 'unknown_payout')
         -- An account event (account.updated / capability.updated) for an account TipMe does not
         -- have: kept for audit, but nothing for a person to do. It only ever triggers a read-back,
         -- and one about a setup still in flight was answered 503 and redelivered instead.
         AND u.reason <> 'unknown_account'
       LIMIT 500`);
    for (const row of unmatched.rows)
      if (
        (
          await openIssue(db, {
            dedupeKey: `unmatched.${row.id}`,
            kind: 'unmatched_event',
            subject: { unmatchedId: row.id },
            now,
          })
        ).opened
      )
        opened += 1;
    // Either Bachs environment: a copy holds only its own environment's accounts, and the
    // dedupe key is per account row.
    const unknownAccounts = await db
      .select({ id: paymentAccounts.id, profileId: paymentAccounts.profileId })
      .from(paymentAccounts)
      .where(
        and(
          eq(paymentAccounts.provider, 'bachs'),
          eq(paymentAccounts.status, 'UNKNOWN'),
          isNull(paymentAccounts.providerAccountReference),
          // Slice 2 (S4): an organisation's account is retried on its owner's next press; no person's issue.
          isNull(paymentAccounts.organisationId),
          sql`NOT EXISTS (
            SELECT 1 FROM issues i
             WHERE i.dedupe_key = 'payment_account_unresolved.' || ${paymentAccounts.id}
          )`,
        ),
      )
      .limit(500);
    for (const row of unknownAccounts)
      if (
        (
          await openIssue(db, {
            dedupeKey: `payment_account_unresolved.${row.id}`,
            kind: 'payment_account_unresolved',
            subject: { profileId: row.profileId ?? undefined },
            now,
          })
        ).opened
      )
        opened += 1;
    const unknownAttempts = await db
      .select({ id: paymentAttempts.id, tipId: tips.id })
      .from(paymentAttempts)
      .innerJoin(
        paymentIntents,
        eq(paymentIntents.id, paymentAttempts.intentId),
      )
      .innerJoin(tips, eq(tips.intentId, paymentIntents.id))
      .where(
        and(
          eq(paymentAttempts.provider, 'bachs'),
          eq(paymentAttempts.status, 'UNKNOWN'),
          isNull(paymentAttempts.providerReference),
          lt(paymentAttempts.createdAt, stuckBefore),
          sql`NOT EXISTS (
            SELECT 1 FROM issues i
             WHERE i.dedupe_key = 'payment_attempt_unresolved.' || ${paymentAttempts.id}
          )`,
        ),
      )
      .limit(500);
    for (const row of unknownAttempts)
      if (
        (
          await openIssue(db, {
            dedupeKey: `payment_attempt_unresolved.${row.id}`,
            kind: 'payment_attempt_unresolved',
            subject: { attemptId: row.id, tipId: row.tipId },
            now,
          })
        ).opened
      )
        opened += 1;
    const recoveries = await db
      .select({ id: phoneRecoveries.id, userId: phoneRecoveries.userId })
      .from(phoneRecoveries)
      .where(
        and(
          isNull(phoneRecoveries.cancelledAt),
          isNull(phoneRecoveries.completedAt),
          sql`NOT EXISTS (SELECT 1 FROM issues i WHERE i.dedupe_key = 'recovery.' || ${phoneRecoveries.id})`,
        ),
      )
      .limit(500);
    for (const row of recoveries)
      if (
        (
          await openIssue(db, {
            dedupeKey: `recovery.${row.id}`,
            kind: 'pending_recovery',
            subject: { recoveryId: row.id, userId: row.userId },
            now,
          })
        ).opened
      )
        opened += 1;
    // Username take-backs (username reservation spec, 5.8): a notice that reached nobody in a day,
    // and a deadline an hour past without completing.
    const dayAgo = new Date(now.getTime() - 86_400_000).toISOString();
    const hourAgo = new Date(now.getTime() - 3_600_000).toISOString();
    const takeBacks = await db.execute<{
      id: string;
      profile_id: string;
      handle_lower: string;
      kind: string;
      issue: 'username_take_back_unnoticed' | 'username_take_back_overdue';
    }>(sql`
      SELECT id, profile_id, handle_lower, kind, 'username_take_back_unnoticed' AS issue
        FROM handle_take_backs
       WHERE state = 'approved' AND noticed_at IS NULL
         AND approved_at <= ${dayAgo}::timestamptz
         AND NOT EXISTS (SELECT 1 FROM issues i WHERE i.dedupe_key = 'username_take_back_unnoticed.' || handle_take_backs.id)
      UNION ALL
      SELECT id, profile_id, handle_lower, kind, 'username_take_back_overdue'
        FROM handle_take_backs
       WHERE state NOT IN ('done', 'cancelled')
         AND due_at <= ${hourAgo}::timestamptz
         AND NOT EXISTS (SELECT 1 FROM issues i WHERE i.dedupe_key = 'username_take_back_overdue.' || handle_take_backs.id)
       LIMIT 500`);
    for (const row of takeBacks.rows)
      if (
        (
          await openIssue(db, {
            dedupeKey: `${row.issue}.${row.id}`,
            kind: row.issue,
            subject: { profileId: row.profile_id },
            now,
            // The summary names the page; an old username being taken back is named here.
            ...(row.kind === 'old'
              ? { note: `The old username is @${row.handle_lower}.` }
              : {}),
          })
        ).opened
      )
        opened += 1;
    // Tips from abroad (ADR-0018): dollars nobody has exchanged for days. One open issue, and a new one
    // at most once a day.
    const waiting = await dollarsWaitingSince(db, waitingBefore(now));
    if (waiting) {
      const [open] = await db
        .select({ id: issues.id })
        .from(issues)
        .where(
          and(eq(issues.kind, 'dollars_waiting'), eq(issues.status, 'open')),
        )
        .limit(1);
      if (
        !open &&
        (
          await openIssue(db, {
            dedupeKey: `dollars_waiting.${now.toISOString().slice(0, 10)}`,
            kind: 'dollars_waiting',
            subject: {},
            note: `${waiting.tips} ${waiting.tips === 1 ? 'tip' : 'tips'}, $${waiting.dollarsMinor / 100n}.${String(waiting.dollarsMinor % 100n).padStart(2, '0')}, the oldest paid on ${waiting.oldest.toISOString().slice(0, 10)}.`,
            now,
          })
        ).opened
      )
        opened += 1;
    }
    return { opened };
  });
}

/** Marks one open issue resolved and audits it, in one transaction. */
export async function markResolved(
  tx: Tx,
  input: {
    issueId: string;
    resolvedBy: string;
    staffUserId: string | null;
    reason: string;
    /** For a money issue: how it was settled. Stored only; no balance changes. */
    outcome?: OpsIssueOutcome;
    now: Date;
  },
): Promise<boolean> {
  const updated = await tx
    .update(issues)
    .set({
      status: 'resolved',
      resolvedAt: input.now,
      resolvedBy: input.resolvedBy,
      resolutionOutcome: input.outcome ?? null,
    })
    .where(and(eq(issues.id, input.issueId), eq(issues.status, 'open')))
    .returning({
      id: issues.id,
      severity: issues.severity,
      subject: issues.subject,
    });
  const [closed] = updated;
  if (!closed) return false;
  await recordAudit(tx, {
    staffUserId: input.staffUserId,
    action: input.staffUserId ? 'issue.resolved' : 'issue.auto_resolved',
    permission: input.staffUserId
      ? closed.severity === 'money'
        ? 'payouts.resolve'
        : 'issues.resolve'
      : undefined,
    subjectType: 'issue',
    subjectId: input.issueId,
    reason: input.reason,
    now: input.now,
  });
  if (closed.severity === 'money' && closed.subject.profileId)
    await releaseHoldsIfClear(tx, {
      profileId: closed.subject.profileId,
      staffUserId: input.staffUserId,
      now: input.now,
    });
  // A takeover reported for an account with no page holds the account, not a page.
  else if (closed.severity === 'money' && closed.subject.userId)
    await releaseAccountFreeze(tx, {
      userId: closed.subject.userId,
      staffUserId: input.staffUserId,
      now: input.now,
    });
  return true;
}

/**
 * Ends an account's own takeover hold once its report has closed as "the owner has the account back".
 * The account's row makes this and a new report take turns (`freezeWithdrawals`).
 */
async function releaseAccountFreeze(
  tx: Tx,
  input: { userId: string; staffUserId: string | null; now: Date },
): Promise<void> {
  await tx
    .select({ id: users.id })
    .from(users)
    .where(eq(users.id, input.userId))
    .for('update');
  const released = await tx
    .update(withdrawalHolds)
    .set({ releasedAt: sql`clock_timestamp()`, releasedBy: input.staffUserId })
    .where(
      and(
        eq(withdrawalHolds.userId, input.userId),
        isNull(withdrawalHolds.releasedAt),
        sql`EXISTS (
          SELECT 1 FROM issues i
           WHERE i.id = ${withdrawalHolds.issueId} AND i.status <> 'open'
             AND i.resolution_outcome = 'account_secured')`,
      ),
    )
    .returning({ id: withdrawalHolds.id });
  if (released.length > 0)
    await recordAudit(tx, {
      staffUserId: input.staffUserId,
      action: 'withdrawals.released',
      permission: input.staffUserId ? 'payouts.resolve' : undefined,
      subjectType: 'user',
      subjectId: input.userId,
      reason: 'The report that held this account’s withdrawals is closed.',
      now: input.now,
    });
}

/**
 * The recipient's withdrawals resume once none of the issues that place holds is open for them,
 * however the last one closed. A takeover freeze goes only by its own issue closing as "the owner has
 * the account back". The profile lock makes two closes take turns, so neither misses the other.
 */
async function releaseHoldsIfClear(
  tx: Tx,
  input: { profileId: string; staffUserId: string | null; now: Date },
): Promise<void> {
  await tx
    .select({ id: profiles.id })
    .from(profiles)
    .where(eq(profiles.id, input.profileId))
    .for('update');
  const other = await tx
    .select({ kind: issues.kind })
    .from(issues)
    .where(
      and(
        eq(issues.status, 'open'),
        sql`${issues.kind} IN (${HOLD_KINDS_SQL})`,
        sql`${issues.subject}->>'profileId' = ${input.profileId}`,
      ),
    );
  if (other.length > 0) {
    const [held] = await tx
      .select({ id: withdrawalHolds.id })
      .from(withdrawalHolds)
      .where(
        and(
          eq(withdrawalHolds.profileId, input.profileId),
          isNull(withdrawalHolds.releasedAt),
        ),
      )
      .limit(1);
    if (held)
      await recordAudit(tx, {
        staffUserId: input.staffUserId,
        action: 'withdrawals.still_held',
        permission: input.staffUserId ? 'payouts.resolve' : undefined,
        subjectType: 'profile',
        subjectId: input.profileId,
        reason: `Still open: ${[...new Set(other.map(({ kind }) => kind))].join(', ')}.`,
        now: input.now,
      });
    return;
  }
  const released = await tx
    .update(withdrawalHolds)
    // The database's clock, as for the times this is compared with: a hold's start, a request, and
    // a Resume. The app's may differ, and a Resume mustn't count for a hold that ended after it.
    .set({ releasedAt: sql`clock_timestamp()`, releasedBy: input.staffUserId })
    .where(
      and(
        eq(withdrawalHolds.profileId, input.profileId),
        isNull(withdrawalHolds.releasedAt),
        // Holds take no profile lock, so one may have been placed since the search above. A hold
        // goes only once its own cause has closed, so a new one can't be released as it is placed.
        sql`EXISTS (
          SELECT 1 FROM issues i
           WHERE i.id = ${withdrawalHolds.issueId} AND i.status <> 'open'
             AND (${withdrawalHolds.reason} <> 'account_takeover'
                  OR i.resolution_outcome = 'account_secured'))`,
      ),
    )
    .returning({ id: withdrawalHolds.id });
  if (released.length > 0)
    await recordAudit(tx, {
      staffUserId: input.staffUserId,
      action: 'withdrawals.released',
      permission: input.staffUserId ? 'payouts.resolve' : undefined,
      subjectType: 'profile',
      subjectId: input.profileId,
      reason:
        'None of the issues that hold the recipient’s withdrawals is open.',
      now: input.now,
    });
}

/** Resolves issues whose cause has cleared (resolver `system`, audited). */
export function autoResolveIssues(
  db: Database,
  now: Date,
): Promise<{ resolved: number }> {
  return guarded(async () => {
    const dollarsWait = Boolean(
      await dollarsWaitingSince(db, waitingBefore(now)),
    );
    const cleared = await db.execute<{ id: string; reason: string }>(sql`
      SELECT i.id, 'The tip reached a final state.' AS reason
        FROM issues i JOIN tips t ON t.id = (i.subject->>'tipId')::uuid
       WHERE i.status = 'open' AND i.kind = 'stuck_tip'
         AND t.status IN ('SUCCEEDED', 'FAILED', 'CANCELLED')
      UNION ALL
      SELECT i.id, 'The provider gave a final answer for the payment.'
        FROM issues i JOIN payment_attempts a ON a.id = (i.subject->>'attemptId')::uuid
       WHERE i.status = 'open' AND i.kind = 'payment_unresolved'
         AND a.status IN ('VERIFIED_SUCCEEDED', 'VERIFIED_FAILED', 'EXPIRED')
      UNION ALL
      SELECT i.id, 'The provider gave a final answer for the payment.'
        FROM issues i
        JOIN payment_attempts a
          ON a.id = (i.subject->>'attemptId')::uuid
       WHERE i.status = 'open'
         AND i.kind IN ('payment_attempt_unresolved', 'payment_settlement_currency')
         AND a.status IN ('VERIFIED_SUCCEEDED', 'VERIFIED_FAILED', 'EXPIRED')
      UNION ALL
      SELECT i.id, 'The Bachs recipient account was found and its status was synchronized.'
        FROM issues i
       WHERE i.status = 'open' AND i.kind = 'payment_account_unresolved'
         -- Either Bachs environment; cleared only once none of the profile's accounts is still the
         -- unknown creation the detector raised it for.
         AND EXISTS (
           SELECT 1 FROM payment_accounts a
            WHERE a.profile_id = (i.subject->>'profileId')::uuid
              AND a.organisation_id IS NULL -- Slice 2 (S4): an organisation's account is retried on its owner's next press; no person's issue.
              AND a.provider = 'bachs'
              AND a.status <> 'UNKNOWN'
              AND a.provider_account_reference IS NOT NULL)
         AND NOT EXISTS (
           SELECT 1 FROM payment_accounts a
            WHERE a.profile_id = (i.subject->>'profileId')::uuid
              AND a.organisation_id IS NULL -- Slice 2 (S4): an organisation's account is retried on its owner's next press; no person's issue.
              AND a.provider = 'bachs'
              AND a.status = 'UNKNOWN'
              AND a.provider_account_reference IS NULL)
      UNION ALL
      SELECT i.id, 'Manual payouts are now set on the account.'
        FROM issues i
        JOIN payment_accounts a ON i.dedupe_key = 'payment_account_setup.' || a.id
       WHERE i.status = 'open' AND i.kind = 'payment_account_setup_failed'
         AND a.manual_payouts_at IS NOT NULL
      UNION ALL
      SELECT i.id, 'The withdrawal was found at the provider or reached a final state.'
        FROM issues i JOIN payouts p ON p.id = (i.subject->>'payoutId')::uuid
       WHERE i.status = 'open' AND i.kind IN ('payout_unresolved', 'payout_held')
         -- Finding the reference answers an unknown start, not a payout stuck after it.
         AND (p.status NOT IN ('REQUESTED', 'PROCESSING')
              OR (p.provider_reference IS NOT NULL
                  AND i.dedupe_key NOT LIKE 'payout_stuck.%'))
      UNION ALL
      -- App fees (step 9, decision 7): an app's App earnings back at or above zero (a later fee, or
      -- staff putting it right). A person's or a business's stays for staff to close, as before.
      SELECT i.id, 'The app''s App earnings are back at or above zero.'
        FROM issues i
       WHERE i.status = 'open' AND i.kind = 'balance_below_zero'
         AND i.subject ? 'oauthAppId'
         AND (SELECT COALESCE(SUM(CASE WHEN e.side = 'credit' THEN e.amount_minor ELSE -e.amount_minor END), 0)
                FROM ledger_entries e JOIN ledger_accounts a ON a.id = e.account_id
               WHERE a.code = 'app_payable'
                 AND a.oauth_app_id = (i.subject->>'oauthAppId')::uuid) >= 0
      UNION ALL
      -- A payout with its own open issue is a person's now, and no longer the reserve's to answer for.
      SELECT i.id, 'No withdrawal is waiting on the reserve any more.'
        FROM issues i
       WHERE i.status = 'open' AND i.kind IN ('reserve_empty', 'collect_own_money_wait')
         -- Task 11 (N2): a fee return waiting on TipMe's own money keeps its wait open too.
         AND (i.kind <> 'collect_own_money_wait' OR NOT EXISTS (
           SELECT 1 FROM share_transfers st
            WHERE st.kind = 'fee_return' AND st.status = 'out_paid'
              AND st.own_money_wait_since IS NOT NULL))
         AND NOT EXISTS (
           SELECT 1 FROM payouts p
            WHERE p.status = 'REQUESTED'
              AND p.platform_wait_since IS NOT NULL
              AND p.provider_reference IS NULL
              AND p.start_uncertain_at IS NULL
              AND NOT EXISTS (
                SELECT 1 FROM issues pi
                 WHERE pi.status = 'open' AND pi.subject->>'payoutId' = p.id::text))
      UNION ALL
      -- Raised after its release check finished (the misreported tip never confirms).
      SELECT i.id, 'The release check that raised it has finished.'
        FROM issues i
        JOIN profiles p ON p.id = (i.subject->>'profileId')::uuid
        JOIN release_runs r ON r.id = p.rehearsal_run_id
       WHERE i.status = 'open' AND i.rehearsal AND r.finished_at IS NOT NULL
      UNION ALL
      -- A lone admin can't close their own alert, and with nobody else it mustn't stay open forever.
      SELECT i.id, 'Closed automatically after 30 days: nobody else was available to close it.'
        FROM issues i
       WHERE i.status = 'open' AND i.kind IN ('staff_acted_alone', 'staff_last_approver_removed')
         AND i.opened_at < ${new Date(now.getTime() - ACTED_ALONE_CLOSES_AFTER_MS).toISOString()}::timestamptz
      UNION ALL
      SELECT i.id, 'The request was decided, cancelled or expired.'
        FROM issues i JOIN approval_requests r ON r.id = (i.subject->>'requestId')::uuid
       WHERE i.status = 'open' AND i.kind = 'staff_approval_pending'
         AND r.status <> 'pending'
      UNION ALL
      SELECT i.id, 'The take-back notice reached them, or the take-back ended.'
        FROM issues i JOIN handle_take_backs tb ON i.dedupe_key = 'username_take_back_unnoticed.' || tb.id
       WHERE i.status = 'open' AND i.kind = 'username_take_back_unnoticed'
         AND tb.state <> 'approved'
      UNION ALL
      SELECT i.id, 'The take-back completed or was cancelled.'
        FROM issues i JOIN handle_take_backs tb ON i.dedupe_key = 'username_take_back_overdue.' || tb.id
       WHERE i.status = 'open' AND i.kind = 'username_take_back_overdue'
         AND tb.state IN ('done', 'cancelled')
      UNION ALL
      SELECT i.id, 'The recovery was completed or cancelled.'
        FROM issues i JOIN phone_recoveries r ON r.id = (i.subject->>'recoveryId')::uuid
       WHERE i.status = 'open' AND i.kind = 'pending_recovery'
         AND (r.completed_at IS NOT NULL OR r.cancelled_at IS NOT NULL)
      UNION ALL
      SELECT i.id, 'No tip paid in dollars has waited that long any more.'
        FROM issues i
       WHERE i.status = 'open' AND i.kind = 'dollars_waiting' AND NOT ${dollarsWait}::boolean
      LIMIT 500`);
    let resolved = 0;
    for (const row of cleared.rows)
      if (
        await db.transaction((tx) =>
          markResolved(tx, {
            issueId: row.id,
            resolvedBy: 'system',
            staffUserId: null,
            reason: row.reason,
            now,
          }),
        )
      )
        resolved += 1;
    // The You collect rule holds again: each picked issue is closed under the reserve check's lock,
    // after the same query reads it as covered again (a broken reading may have landed meanwhile).
    for (const row of await coveredBrokenIssues(db, null))
      if (
        await closeCoveredBrokenIssue(db, {
          issueId: row.id,
          provider: row.provider,
          now,
        })
      )
        resolved += 1;
    return { resolved };
  });
}

const COVERED_REASON =
  "TipMe's balance covered what it holds for recipients in two readings in a row.";

/**
 * Open `collect_invariant_broken` issues whose cause has cleared: the two latest reserve readings of
 * the issue's provider in its currency (the dedupe key's scope, collect_invariant_broken.<CUR>.<id>)
 * were both taken after it opened and both read a balance covering what is held. An unread reading
 * (level NULL) never counts. The issue records no provider: it is the provider of the broken reading
 * the issue opened with (the latest `breach` in its currency at or before it opened), so an issue
 * with no broken reading behind it (opened by hand) is never closed here. Readings are ordered by
 * (read_at, id) descending, as the (provider, currency, read_at) index. An issue whose opened_at is
 * ahead of later readings' read_at (clock skew) never closes here: it fails safe, staff resolve it.
 */
function coveredBrokenIssues(
  db: Database | Tx,
  issueId: string | null,
): Promise<{ id: string; provider: string }[]> {
  return db
    .execute<{ id: string; provider: string }>(
      sql`
      SELECT i.id, opened.provider
        FROM issues i
        CROSS JOIN LATERAL (
          SELECT r.provider FROM collect_reserve_readings r
           WHERE r.currency = split_part(i.dedupe_key, '.', 2)
             AND r.level = 'breach' AND r.read_at <= i.opened_at
           ORDER BY r.read_at DESC, r.id DESC
           LIMIT 1) opened
       WHERE i.status = 'open' AND i.kind = 'collect_invariant_broken'
         ${issueId === null ? sql`` : sql`AND i.id = ${issueId}`}
         AND (SELECT count(*) FROM (
                SELECT r.level, r.read_at FROM collect_reserve_readings r
                 WHERE r.provider = opened.provider
                   AND r.currency = split_part(i.dedupe_key, '.', 2)
                 ORDER BY r.read_at DESC, r.id DESC
                 LIMIT 2) latest
               WHERE latest.read_at > i.opened_at
                 AND latest.level IS NOT NULL AND latest.level <> 'breach') = 2
       LIMIT 500`,
    )
    .then((result) => result.rows);
}

/**
 * Closes one covered `collect_invariant_broken` issue: under the reserve check's lock for its
 * provider, it is read as covered again first, and left open if it no longer is. Closing it resumes
 * You collect sign-ups. True when it closed.
 */
export function closeCoveredBrokenIssue(
  db: Database,
  input: { issueId: string; provider: string; now: Date },
): Promise<boolean> {
  return guarded(() =>
    db.transaction(async (tx) => {
      await lockCollectReserve(tx, input.provider);
      const [still] = await coveredBrokenIssues(tx, input.issueId);
      if (!still || still.provider !== input.provider) return false;
      return markResolved(tx, {
        issueId: input.issueId,
        resolvedBy: 'system',
        staffUserId: null,
        reason: COVERED_REASON,
        now: input.now,
      });
    }),
  );
}

export type IssueView = OpsIssue;

const view = (row: typeof issues.$inferSelect): IssueView => ({
  id: row.id,
  kind: row.kind as IssueKind,
  severity: row.severity as IssueSeverity,
  status: row.status as 'open' | 'resolved',
  subject: row.subject,
  summary: row.summary,
  openedAt: row.openedAt.toISOString(),
  resolvedAt: row.resolvedAt?.toISOString() ?? null,
  resolvedBy: row.resolvedBy,
  resolutionOutcome: (row.resolutionOutcome as OpsIssueOutcome | null) ?? null,
  priority: row.priority,
});

/** Newest first; `cursor` is the id of the last issue already shown. */
export function listIssues(
  db: Database,
  input: {
    status?: 'open' | 'resolved';
    kind?: IssueKind;
    severity?: IssueSeverity;
    cursor?: string;
    limit: number;
    /** Release-check issues are hidden unless asked for (PR-010). */
    includeRehearsal?: boolean;
  },
): Promise<IssueView[]> {
  const priorityFirst = input.status === 'open';
  return guarded(async () => {
    const rows = await db
      .select()
      .from(issues)
      .where(
        and(
          input.includeRehearsal ? undefined : eq(issues.rehearsal, false),
          input.status ? eq(issues.status, input.status) : undefined,
          input.kind ? eq(issues.kind, input.kind) : undefined,
          input.severity ? eq(issues.severity, input.severity) : undefined,
          input.cursor && UUID.test(input.cursor)
            ? priorityFirst
              ? // Keyset over (priority, id), both descending.
                sql`(${issues.priority}, ${issues.id}) < (SELECT c.priority, c.id FROM issues c WHERE c.id = ${input.cursor})`
              : lt(issues.id, input.cursor)
            : undefined,
        ),
      )
      .orderBy(
        // The open queue puts Pro members' support requests first (priority support); the rest
        // stay newest first.
        ...(priorityFirst ? [desc(issues.priority)] : []),
        desc(issues.id),
      )
      .limit(Math.min(Math.max(input.limit, 1), 100));
    return rows.map(view);
  });
}

export function issueById(db: Database, id: string): Promise<IssueView | null> {
  if (!UUID.test(id)) return Promise.resolve(null);
  return guarded(async () => {
    const [row] = await db.select().from(issues).where(eq(issues.id, id));
    return row ? view(row) : null;
  });
}

/**
 * What keeps a recipient's withdrawals on hold, so staff can see why a hold didn't release: the open
 * hold-placing issues about them, and any open cause of a hold in force. Empty with no hold in force.
 */
export function withdrawalHoldPins(
  db: Database,
  input: { profileId: string },
): Promise<IssueView[]> {
  // The page's holds, and one placed on the account before it had this page.
  const heldFor = sql`(h.profile_id = ${input.profileId} OR h.user_id = (
    SELECT p.user_id FROM profiles p WHERE p.id = ${input.profileId}))`;
  return guarded(async () => {
    const rows = await db
      .select()
      .from(issues)
      .where(
        and(
          eq(issues.status, 'open'),
          sql`EXISTS (
            SELECT 1 FROM withdrawal_holds h
             WHERE ${heldFor} AND h.released_at IS NULL)`,
          sql`(
            (${issues.kind} IN (${HOLD_KINDS_SQL})
              AND ${issues.subject}->>'profileId' = ${input.profileId})
            OR EXISTS (
              SELECT 1 FROM withdrawal_holds h
               WHERE h.issue_id = ${issues.id}
                 AND ${heldFor}
                 AND h.released_at IS NULL))`,
        ),
      )
      .orderBy(desc(issues.id))
      .limit(20);
    return rows.map(view);
  });
}

/** Open issues about the same tip, payout, page or person (for the evidence view). */
export function relatedOpenIssues(
  db: Database,
  issue: IssueView,
): Promise<IssueView[]> {
  const keys = (['tipId', 'payoutId', 'profileId', 'userId'] as const).filter(
    (key) => issue.subject[key],
  );
  if (keys.length === 0) return Promise.resolve([]);
  return guarded(async () => {
    const rows = await db
      .select()
      .from(issues)
      .where(
        and(
          eq(issues.status, 'open'),
          sql`${issues.id} <> ${issue.id}`,
          sql`(${sql.join(
            keys.map(
              (key) => sql`${issues.subject}->>${key} = ${issue.subject[key]}`,
            ),
            sql` OR `,
          )})`,
        ),
      )
      .orderBy(desc(issues.id))
      .limit(20);
    return rows.map(view);
  });
}

/**
 * Staff resolve an open issue with a written reason (permission `issues.resolve`, audited). A money
 * issue also needs how it was settled, which is stored and changes no balance; the API also asks
 * `payouts.resolve` for one.
 */
/** By id or by mailbox: a second account on the same address is still the same person. */
async function isSamePerson(
  tx: Tx,
  actedBy: string | undefined,
  closingBy: string,
): Promise<boolean> {
  if (!actedBy) return false;
  const closer = canonicalId(closingBy);
  if (closer === actedBy) return true;
  if (!closer) return false;
  return sharesMailbox(
    await readMailboxes(tx, actedBy),
    await readMailboxes(tx, closer),
  );
}

export function resolveIssue(
  db: Database,
  input: {
    issueId: string;
    staffUserId: string;
    reason: string;
    outcome?: OpsIssueOutcome;
    bankAndSignInChecked?: boolean;
    now?: Date;
  },
): Promise<Partial<OpsFreezeReleased>> {
  if (!UUID.test(input.issueId))
    return Promise.reject(new OperationError('ISSUE_NOT_FOUND'));
  return guarded(() =>
    db.transaction(async (tx): Promise<Partial<OpsFreezeReleased>> => {
      const [current] = await tx
        .select({
          kind: issues.kind,
          severity: issues.severity,
          status: issues.status,
          subject: issues.subject,
        })
        .from(issues)
        .where(eq(issues.id, input.issueId));
      if (!current) throw new OperationError('ISSUE_NOT_FOUND');
      // Spec 2026-12-05 §4.5: a shared bank account is cleared only by the two-person action
      // (`collect_same_bank.clear`), which also lifts its hold. Closed here by one person, its
      // severity releases nothing, and a direct page's `same_bank` hold would be left with no way out.
      if (current.status === 'open' && current.kind === 'collect_same_bank')
        throw new OperationError('INVALID_INPUT', 'use_same_bank_clear');
      // Spec 2026-12-09 §3.4: a bank-name review is decided only by staff approving it (a second
      // person) or refusing it. Closed here, its `bank_name` hold would stay with no way out, or a
      // business's or an organisation's withdrawals would stay held with nothing in the inbox to
      // say so.
      if (
        current.status === 'open' &&
        (current.kind === 'collect_bank_name' ||
          current.kind === 'business_bank_name' ||
          current.kind === 'giving_bank_name')
      )
        throw new OperationError('INVALID_INPUT', 'use_bank_name_decide');
      // A new name (ADR-0030) is approved or refused on the business's page. Closed here, it would wait
      // with nothing in the inbox to say so, and its owners could send no other.
      if (current.status === 'open' && current.kind === 'business_rename')
        throw new OperationError('INVALID_INPUT', 'use_business_name_decide');
      // Releasing a freeze sends the next withdrawal to the current bank, which may be the thief's.
      const takeover = current.kind === 'account_takeover_reported';
      if (
        current.status === 'open' &&
        (takeover
          ? input.outcome !== 'account_secured' ||
            input.bankAndSignInChecked !== true
          : input.outcome === 'account_secured')
      )
        throw new OperationError('ISSUE_OUTCOME_REQUIRED');
      if (
        current.status === 'open' &&
        (current.kind === 'staff_acted_alone' ||
          current.kind === 'staff_last_approver_removed') &&
        (await isSamePerson(tx, current.subject.userId, input.staffUserId))
      )
        throw new OperationError('ISSUE_OWN_ALERT');
      if (
        current.status === 'open' &&
        current.severity === 'money' &&
        !input.outcome
      )
        throw new OperationError('ISSUE_OUTCOME_REQUIRED');
      // Issues are never reopened and reconciliation won't raise the same one twice, so closing it
      // now would leave the money reserved with nobody told. The tools, or the payout ending, do it.
      if (current.status === 'open' && current.subject.payoutId) {
        const [payout] = await tx
          .select({ status: payouts.status })
          .from(payouts)
          .where(eq(payouts.id, current.subject.payoutId))
          .for('share');
        if (payout?.status === 'REQUESTED' || payout?.status === 'PROCESSING')
          throw new OperationError('ISSUE_PAYOUT_UNFINISHED');
      }
      const resolved = await markResolved(tx, {
        issueId: input.issueId,
        resolvedBy: input.staffUserId,
        staffUserId: input.staffUserId,
        reason: takeover
          ? `Current bank and sign-in checked. ${input.reason}`
          : input.reason,
        outcome: current.severity === 'money' ? input.outcome : undefined,
        now: input.now ?? new Date(),
      });
      if (!resolved) throw new OperationError('ISSUE_RESOLVED');
      if (!takeover) return {};
      // Closing it doesn't lift a hold another open issue placed, and staff must not say it does.
      const { userId } = current.subject;
      let { profileId } = current.subject;
      // Reported before the account had a page: a page made since may be held by something else.
      if (!profileId && userId) {
        const [page] = await tx
          .select({ id: profiles.id })
          .from(profiles)
          .where(eq(profiles.userId, userId));
        profileId = page?.id;
      }
      const [held] = profileId
        ? await tx
            .select({ id: withdrawalHolds.id })
            .from(withdrawalHolds)
            .where(
              and(
                eq(withdrawalHolds.profileId, profileId),
                isNull(withdrawalHolds.releasedAt),
              ),
            )
            .limit(1)
        : [];
      const stillOpen = held
        ? await tx
            .select({ id: issues.id, kind: issues.kind })
            .from(issues)
            .where(
              and(
                eq(issues.status, 'open'),
                sql`${issues.kind} IN (${HOLD_KINDS_SQL})`,
                sql`${issues.subject}->>'profileId' = ${profileId}`,
              ),
            )
        : [];
      const withdrawals: OpsFreezeReleased['withdrawals'] = held
        ? 'still_held'
        : 'released';
      await recordAudit(tx, {
        staffUserId: input.staffUserId,
        action: 'withdrawals.freeze_lifted',
        permission: 'payouts.resolve',
        subjectType: 'issue',
        subjectId: input.issueId,
        reason: withdrawals,
        now: input.now,
      });
      // One person can lift a freeze, so it is never quiet.
      await enqueueOutbox(tx, {
        eventType: 'ops.freeze_released',
        aggregateId: input.issueId,
        payload: {
          action: 'freeze_released',
          outcome: withdrawals,
          targetId: input.issueId,
          requestedBy: input.staffUserId,
          // The page, so the relay can tell that page's open dashboards (live updates).
          ...(profileId ? { profileId } : {}),
        },
      });
      return { withdrawals, stillOpen };
    }),
  );
}

/** A staff note on an issue (append-only, audited). */
export function addIssueNote(
  db: Database,
  input: { issueId: string; staffUserId: string; text: string },
): Promise<{ id: string }> {
  if (!UUID.test(input.issueId))
    return Promise.reject(new OperationError('ISSUE_NOT_FOUND'));
  return guarded(() =>
    db.transaction(async (tx) => {
      const [issue] = await tx
        .select({ id: issues.id })
        .from(issues)
        .where(eq(issues.id, input.issueId));
      if (!issue) throw new OperationError('ISSUE_NOT_FOUND');
      const id = newId();
      await tx.insert(issueNotes).values({
        id,
        issueId: input.issueId,
        staffUserId: input.staffUserId,
        text: input.text,
      });
      await recordAudit(tx, {
        staffUserId: input.staffUserId,
        action: 'issue.noted',
        permission: 'issues.view',
        subjectType: 'issue',
        subjectId: input.issueId,
      });
      return { id };
    }),
  );
}
