import { MAIL_TYPES } from '../../dist/index.js';

/**
 * Every type's sample as the release before the board emails (M2) had it, verbatim. Mail queued
 * before a deploy carries data like this and is rendered by the new templates.
 */
export const PREVIOUS_SAMPLES = {
  // The automatic emails (26 Dec 2026): new in this release, so their first samples.
  start_finish_page: { username: null, bankLater: true },
  start_go_online: { name: 'Ada' },
  start_share_page: { name: 'Ada', handle: 'ada' },
  start_first_tip_ideas: { name: 'Ada' },
  start_next_tip: { name: 'Ada', bankSaved: false },
  // You collect (plan Task 11): new in this release, so its first sample.
  collect_reserve_alert: {
    alert:
      "You collect reserve critical: TipMe's NGN balance at our payment partner: ₦2,400,000 available, ₦2,200,000 held for recipients, ₦200,000 TipMe's own, below the ₦250,000 critical level.",
  },
  // You collect (plan Task 13): new in this release, so its first sample.
  collect_verified: { firstName: 'Ada' },
  // You collect (Task 15 fix round 1, I3): new in this release, so its first sample.
  collect_name_recheck: { firstName: 'Ada' },
  // Bank-name check (plan Task 7): new in this release, so their first samples.
  collect_bank_review: { firstName: 'Ada' },
  collect_bank_refused: { firstName: 'Ada' },
  // You collect (S4, 18 Dec 2026): new in this release, so its first sample.
  collect_page_paused: { firstName: 'Ada', kind: 'still_paused' },
  // You collect (plan Task 12): new in this release, so its first sample.
  collect_reminder: {
    firstName: 'Ada',
    kind: 'last',
    heldMinor: '950000',
    byDate: '20 December',
  },
  tip_received: {
    firstName: 'Ada',
    netMinor: '450000',
    supporterLabel: 'Tobi',
    pretendPayment: false,
  },
  weekly_report: { isoWeek: '2026-W43', totalNetMinor: '1250000', tipCount: 4 },
  email_verification_link: {
    token: 'sample-token-sample-token-sample-token-0001',
  },
  recovery_link: { token: 'sample-token-sample-token-sample-token-0002' },
  staff_invitation: { code: 'SAMPLEC2DE', kind: 'invited' },
  staff_invitation_declined: {
    personHint: 'a•••@example.com',
    roleName: 'Support',
  },
  staff_acted_alone: {
    personHint: 'a•••@example.com',
    action: 'Change a page’s fee',
  },
  staff_freeze_released: { personHint: 'a•••@example.com', stillHeld: false },
  staff_approval_outcome: {
    action: 'Change a page’s fee',
    outcome: 'approved',
  },
  staff_approval_pending: {
    personHint: 'a•••@example.com',
    action: 'Change a page’s fee',
  },
  staff_last_approver_removed: {
    personHint: 'a•••@example.com',
    permissions: 'fees.manage,staff.manage',
  },
  phone_change_warning: { newPhoneHint: '•••4821' },
  provider_test: {
    providerLabel: 'ZeptoMail',
    token: 'sample-token-sample-token-sample-token-0003',
  },
  sign_in_code: { code: '482915' },
  email_change_code: { code: '482915' },
  email_change_approval_code: {
    code: '482915',
    newEmailHint: 'a•••@example.com',
  },
  payout_destination_code: { code: '482915' },
  giving_withdrawal_code: { code: '482915' },
  account_close_code: { code: '482915' },
  payout_destination_changed: {
    bankName: 'Guaranty Trust Bank',
    last4: '1234',
    previousBankName: 'Providus Bank',
    previousLast4: '6789',
  },
  welcome: {},
  new_sign_in_notice: { deviceLabel: 'Safari on iPhone' },
  email_changed_notice: { newEmailHint: 'a•••@example.com' },
  recovery_email_code: { code: '482915' },
  recovery_change_code: { code: '482915' },
  recovery_code: { code: '482915' },
  recovery_new_email_code: { code: '482915' },
  recovery_email_set_notice: {
    how: 'added',
    recoveryEmailHint: 'a•••@example.com',
  },
  recovery_started_notice: { newEmailHint: 'a•••@example.com' },
  recovery_cancelled_notice: { newEmailHint: 'a•••@example.com' },
  recovery_completed_notice: { newEmailHint: 'a•••@example.com' },
  staff_access_notice: { change: 'granted' },
  account_deleted_notice: {},
  payment_account_ready: {},
  payment_account_action_needed: {},
  page_paused: {},
  page_image_removed: { image: 'cover' },
  page_restored: {},
  withdrawal_paid: { amountMinor: '250000' },
  withdrawal_failed: { amountMinor: '250000' },
  tip_reversed: {},
  milestone: { copy: '10 tips! People keep coming back to tip you.' },
  // The take-back emails (#133) arrived beside M2 and M2 didn't redraw them: the data they queue
  // today is their own sample's shape.
  username_take_back_notice: MAIL_TYPES.username_take_back_notice.sample,
  username_take_back_reminder: MAIL_TYPES.username_take_back_reminder.sample,
  username_take_back_done: MAIL_TYPES.username_take_back_done.sample,
  username_take_back_cancelled: MAIL_TYPES.username_take_back_cancelled.sample,
  // Handover (18 Nov 2026): a new type, so its own sample.
  username_assigned: MAIL_TYPES.username_assigned.sample,
  // TipMe for businesses (merge train 2): new types that no earlier release queued, so the only
  // data they can meet is their own sample's shape.
  business_invitation: MAIL_TYPES.business_invitation.sample,
  share_proposed: MAIL_TYPES.share_proposed.sample,
  // Paid Pro (ADR-0015): new types, so their own sample's shape.
  pro_renewal_reminder: MAIL_TYPES.pro_renewal_reminder.sample,
  pro_grace_started: MAIL_TYPES.pro_grace_started.sample,
  pro_ended: MAIL_TYPES.pro_ended.sample,
  pro_receipt: MAIL_TYPES.pro_receipt.sample,
  // Pro insights: a new type.
  monthly_recap: MAIL_TYPES.monthly_recap.sample,
  pro_renewal_failed: MAIL_TYPES.pro_renewal_failed.sample,
  // Owner-change lock (14 Nov 2026): a new type.
  business_owner_change: MAIL_TYPES.business_owner_change.sample,
  // Staff announcements: a new type.
  announcement: MAIL_TYPES.announcement.sample,
  service_notice: MAIL_TYPES.service_notice.sample,
  // The email maker, part 1: a new type.
  member_update: MAIL_TYPES.member_update.sample,
  // You collect (plan Task 9): a new type.
  dispute_hold: MAIL_TYPES.dispute_hold.sample,
  // TipMe Giving (plan 2026-11-26, Task 4): a new type.
  giving_admin_invitation: MAIL_TYPES.giving_admin_invitation.sample,
  // TipMe Giving (Task 5): a new type.
  giving_verification_outcome: MAIL_TYPES.giving_verification_outcome.sample,
  // TipMe Giving (Task 12): new types.
  gift_receipt: MAIL_TYPES.gift_receipt.sample,
  giving_first_gift: MAIL_TYPES.giving_first_gift.sample,
  // TipMe Giving (Task 13): new types.
  giving_pro_reminder: MAIL_TYPES.giving_pro_reminder.sample,
  giving_pro_grace_started: MAIL_TYPES.giving_pro_grace_started.sample,
  giving_pro_ended: MAIL_TYPES.giving_pro_ended.sample,
  giving_pro_receipt: MAIL_TYPES.giving_pro_receipt.sample,
  // TipMe Giving (Task 15): a new type.
  giving_weekly_summary: MAIL_TYPES.giving_weekly_summary.sample,
  // Giving phase 2 (slice 2): a new type.
  giving_route_switched: MAIL_TYPES.giving_route_switched.sample,
  // Giving slice 3b: new types.
  giving_withdrawal_paid: MAIL_TYPES.giving_withdrawal_paid.sample,
  giving_withdrawal_failed: MAIL_TYPES.giving_withdrawal_failed.sample,
  // Account reset (Task 7): new types, so their first samples.
  account_reset_confirm: MAIL_TYPES.account_reset_confirm.sample,
  account_reset_done: MAIL_TYPES.account_reset_done.sample,
  // Referral notifications (Task 3): new types.
  referral_brm_made: MAIL_TYPES.referral_brm_made.sample,
  referral_brm_ended: MAIL_TYPES.referral_brm_ended.sample,
  referral_summary: MAIL_TYPES.referral_summary.sample,
  // Partner event gaps (spec 2026-12-11): a new type.
  payout_bank_rejected: MAIL_TYPES.payout_bank_rejected.sample,
  // Developer webhooks (public API step 5): a new type.
  webhook_endpoint_disabled: MAIL_TYPES.webhook_endpoint_disabled.sample,
  // Developer dashboard (public API step 6a): new types.
  developer_live_key_code: MAIL_TYPES.developer_live_key_code.sample,
  api_key_used_in_browser: MAIL_TYPES.api_key_used_in_browser.sample,
  developer_live_key_made: MAIL_TYPES.developer_live_key_made.sample,
  // Public API step 8: a new type.
  developer_app_review: MAIL_TYPES.developer_app_review.sample,
  // Public API step 10: new types.
  api_key_leaked: MAIL_TYPES.api_key_leaked.sample,
  api_key_revoked_by_staff: MAIL_TYPES.api_key_revoked_by_staff.sample,
  // Business Pro (plan Task B4): new types.
  business_pro_receipt: MAIL_TYPES.business_pro_receipt.sample,
  business_pro_reminder: MAIL_TYPES.business_pro_reminder.sample,
  business_pro_renewal_failed: MAIL_TYPES.business_pro_renewal_failed.sample,
  business_pro_ended: MAIL_TYPES.business_pro_ended.sample,
  business_pro_price_notice: MAIL_TYPES.business_pro_price_notice.sample,
  // Business Free's limits after Business Pro (24 Dec 2026): new types.
  business_free_limit_starting: MAIL_TYPES.business_free_limit_starting.sample,
  business_tips_paused: MAIL_TYPES.business_tips_paused.sample,
  business_tips_resumed: MAIL_TYPES.business_tips_resumed.sample,
  business_tips_pausing: MAIL_TYPES.business_tips_pausing.sample,
  business_tips_not_pausing: MAIL_TYPES.business_tips_not_pausing.sample,
  // The withdrawal PIN (ADR-0017): new types.
  withdrawal_pin_code: MAIL_TYPES.withdrawal_pin_code.sample,
  withdrawal_pin_changed: MAIL_TYPES.withdrawal_pin_changed.sample,
  withdrawal_pin_locked: MAIL_TYPES.withdrawal_pin_locked.sample,
  // Business Pro's monthly report (1 Jan 2027): a new type.
  business_report_ready: MAIL_TYPES.business_report_ready.sample,
  // A business's accountant (1 Jan 2027): new types.
  accountant_report_ready: MAIL_TYPES.accountant_report_ready.sample,
  business_accountant_code: MAIL_TYPES.business_accountant_code.sample,
  // A business's new name (1 Jan 2027): a new type.
  business_name_decided: MAIL_TYPES.business_name_decided.sample,
  // Moving an older account to You collect (1 Jan 2027): new types.
  collect_move_offer: MAIL_TYPES.collect_move_offer.sample,
  collect_move_done: MAIL_TYPES.collect_move_done.sample,
  // The website's lock (31 Dec 2026): a new type.
  browser_unlock_code: MAIL_TYPES.browser_unlock_code.sample,
  // The code for inviting an owner (25 Dec 2026): a new type.
  business_owner_invite_code: MAIL_TYPES.business_owner_invite_code.sample,
  // Invites to get a tip (28 Dec 2026): a new type.
  tip_invite_ready: MAIL_TYPES.tip_invite_ready.sample,
};
