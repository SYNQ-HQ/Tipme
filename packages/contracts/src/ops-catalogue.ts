/**
 * The one catalogue of admin permissions and serious actions. The database check
 * constraint, the API guards, the staff screens and (later) role editing all read it,
 * so a permission is described, grouped and marked sensitive in exactly one place.
 */
import {
  DEVELOPER_OPS_SERIOUS_ACTIONS,
  DEVELOPER_OPS_SERIOUS_ACTION_PERMISSIONS,
  DEVELOPER_OPS_SERIOUS_ACTION_WORDS,
} from './developer-ops-copy.js';
import {
  APP_FEE_SERIOUS_ACTIONS,
  APP_FEE_SERIOUS_ACTION_PERMISSIONS,
  APP_FEE_SERIOUS_ACTION_WORDS,
} from './app-fees-copy.js';
import {
  GIVING_ROUTE_SERIOUS_ACTIONS,
  GIVING_ROUTE_SERIOUS_ACTION_PERMISSIONS,
  GIVING_ROUTE_SERIOUS_ACTION_WORDS,
} from './giving-route-copy.js';
import {
  GIVING_SETTLEMENT_SERIOUS_ACTIONS,
  GIVING_SETTLEMENT_SERIOUS_ACTION_PERMISSIONS,
  GIVING_SETTLEMENT_SERIOUS_ACTION_WORDS,
} from './giving-settlement-copy.js';

export const OPS_PERMISSIONS = [
  'issues.view',
  'issues.resolve',
  'pages.suspend',
  'recoveries.cancel',
  'analytics.view',
  'market.edit',
  'audit.view',
  'payments.recheck',
  'private.view',
  'pages.plan',
  'search.view',
  'fees.manage',
  'providers.manage',
  'recoveries.manage',
  'payouts.resolve',
  'email.read',
  'email.export',
  'payments.repair',
  'staff.manage',
  'usernames.manage',
  'businesses.manage',
  'changelog.edit',
  'changelog.publish',
  'pro.price',
  'switches.manage',
  'announcements.send',
  'collect.view',
  'collect.manage',
  'giving.manage',
  'accounts.reset',
  'referrals.view',
  'referrals.manage',
  'bank_names.review',
  'giving.route',
  'giving.fees',
  // Public API step 8: developer apps (OAuth) in Ops. Step 10 builds on both.
  'developers.view',
  'developers.manage',
] as const;
export type OpsPermission = (typeof OPS_PERMISSIONS)[number];

export const OPS_PERMISSION_GROUPS = [
  'money',
  'people',
  'content',
  'numbers',
  'settings',
] as const;
export type OpsPermissionGroup = (typeof OPS_PERMISSION_GROUPS)[number];

export interface OpsCatalogueEntry {
  description: string;
  group: OpsPermissionGroup;
  /** Money movement, private data, or control of who can do what. */
  sensitive: boolean;
}

export const OPS_CATALOGUE: Record<OpsPermission, OpsCatalogueEntry> = {
  // Sensitive: verifying makes a business's codes live; suspending stops its pages at once.
  'businesses.manage': {
    description: 'Verify, suspend and restore businesses, with a reason',
    group: 'people',
    sensitive: true,
  },
  // TipMe Giving (plan 2026-11-26, Task 5): verifying lets an organisation take gifts; suspending
  // stops its page at once. Sensitive, as `businesses.manage` is.
  'giving.manage': {
    description:
      'Verify, suspend and restore Giving organisations, with a reason',
    group: 'people',
    sensitive: true,
  },
  // Account reset (spec 2026-11-27 §6.3): sensitive, as it clears a person's page once they confirm.
  // Only Owner holds it by default (R2); the owner grants it to whoever else needs it.
  'accounts.reset': {
    description:
      "Reset a person's page so they can start again, once they confirm by email",
    group: 'people',
    sensitive: true,
  },
  // Referral links (spec 2026-12-08 §8): view is for staff who read the numbers; manage makes and
  // ends BRMs, sets custom codes, switches codes off and clears flags. Excluding or moving a
  // referral is a serious action: a second person approves it (`referral.exclude`, `referral.reassign`).
  'referrals.view': {
    description:
      'See referral links, BRMs and their numbers, and the flag queue',
    group: 'people',
    sensitive: false,
  },
  'bank_names.review': {
    description:
      'See the bank names that need a staff decision on You collect, and approve or refuse them',
    group: 'money',
    sensitive: true,
  },
  'giving.route': {
    description:
      'Switch a Giving organisation between the direct route and You collect, with a second person',
    group: 'money',
    sensitive: true,
  },
  'giving.fees': {
    description:
      'Set Giving fees and limits, for every organisation or for one, with a second person',
    group: 'money',
    sensitive: true,
  },
  'referrals.manage': {
    description:
      'Make and end BRMs, switch codes off, clear flags, change referral settings; exclude or move a referral with a second person',
    group: 'people',
    sensitive: true,
  },
  'analytics.view': {
    description: 'See health, visibility and market numbers',
    group: 'numbers',
    sensitive: false,
  },
  // Staff announcements (owner-approved, 14 Nov 2026): one email to many people. Sensitive, because
  // sending is a serious action that needs a second person.
  'announcements.send': {
    description:
      'Write announcements by email, and send one to users with a second person',
    group: 'content',
    sensitive: true,
  },
  // You collect (plan Task 15, spec §9): the staff screens. Viewing shows handles, amounts, states
  // and the last four digits of a bank account only, never a full account number or anything about
  // a supporter. Acting moves or releases money, so each act is a serious action.
  'collect.view': {
    description:
      'See You collect: money TipMe holds for recipients, its transfers, disputes and recipients past the holding cap',
    group: 'money',
    sensitive: false,
  },
  'collect.manage': {
    description:
      'Act on You collect money with a second person: retry, hold or record a transfer, release a hold, record a refund, submit dispute evidence',
    group: 'money',
    sensitive: true,
  },
  'audit.view': {
    description: 'Read the audit log',
    group: 'numbers',
    sensitive: true,
  },
  // Changelog plan (5 Nov 2026), Design §4. Publishing is sensitive because its serious action
  // needs that; editing and asking is staff work every role holds.
  'changelog.edit': {
    description: 'Edit changelog entries and ask for one to be shown to users',
    group: 'content',
    sensitive: false,
  },
  'changelog.publish': {
    description: 'Approve what users read in What’s new',
    group: 'content',
    sensitive: true,
  },
  'email.export': {
    description: 'Download the email log as a spreadsheet',
    group: 'content',
    sensitive: true,
  },
  'email.read': {
    description: 'Open a sent email: its delivery timeline and its content',
    group: 'content',
    sensitive: true,
  },
  'fees.manage': {
    description: 'Set a page’s fee and grant fee-free tips, with a reason',
    group: 'money',
    sensitive: true,
  },
  'issues.resolve': {
    description: 'Resolve issues',
    group: 'content',
    sensitive: false,
  },
  'issues.view': {
    description: 'See issues and their evidence, add notes',
    group: 'content',
    sensitive: false,
  },
  'market.edit': {
    description: 'Add and change market observations',
    group: 'numbers',
    sensitive: false,
  },
  'pages.plan': {
    description: 'Move a page between Free and Pro, with a reason',
    group: 'money',
    sensitive: true,
  },
  'pages.suspend': {
    description:
      'Pause and restore recipient pages, and review or remove their images',
    group: 'people',
    sensitive: false,
  },
  'payments.recheck': {
    description: 'Ask the provider about a payment or withdrawal',
    group: 'money',
    sensitive: false,
  },
  'payments.repair': {
    description:
      'Repair a payment record from the provider dashboard: link a checkout, confirm who bears the fee, recover an account',
    group: 'money',
    sensitive: true,
  },
  'payouts.resolve': {
    description:
      'Act on a stuck withdrawal after asking the provider: record its answer, resume a held start, or release one it doesn’t have',
    group: 'money',
    sensitive: true,
  },
  // Paid Pro (owner, 9 Nov 2026): the monthly price every recipient pays; a change needs a second person.
  'pro.price': {
    description: 'Change the Pro price for new months, with a reason',
    group: 'money',
    sensitive: true,
  },
  'private.view': {
    description: 'Reveal private details, with a reason',
    group: 'people',
    sensitive: true,
  },
  'providers.manage': {
    description: 'Change payment and email provider settings',
    group: 'settings',
    sensitive: true,
  },
  'recoveries.cancel': {
    description: 'Cancel a pending phone recovery',
    group: 'people',
    sensitive: false,
  },
  'recoveries.manage': {
    description: 'Start and manage account recoveries for a person',
    group: 'people',
    sensitive: true,
  },
  'search.view': {
    description: 'Search pages, tips, withdrawals and ledger entries',
    group: 'content',
    sensitive: false,
  },
  // Public API step 8: developer apps. Managing is sensitive: suspending cuts every connected account's
  // access to an app at once.
  'developers.view': {
    description:
      'See developer apps, API use, keys (never whole), limits and key-leak alerts',
    group: 'settings',
    sensitive: false,
  },
  'developers.manage': {
    description:
      'Approve, reject, suspend and restore developer apps; revoke API keys, mark leak alerts handled and ask for API limit changes',
    group: 'settings',
    sensitive: true,
  },
  // Feature switches (owner, 14 Nov 2026): sensitive, as a money switch's serious action needs it.
  'switches.manage': {
    description: 'Turn feature switches on and off, with a reason',
    group: 'settings',
    sensitive: true,
  },
  'staff.manage': {
    description: 'Add staff, change their access and roles',
    group: 'settings',
    sensitive: true,
  },
  // Sensitive: taking a name from a page changes a person's account (PR 2's serious action needs it).
  'usernames.manage': {
    description:
      'Reserve and release usernames, and ask to take one back from a page',
    group: 'people',
    sensitive: true,
  },
};

/**
 * Routes under a sensitive permission that don't ask for a fresh code. Each is a read that shows no
 * private detail; the route test pins the verb and permission, and fails on anything else.
 */
export const OPS_FRESH_CODE_EXEMPT: Record<
  string,
  { verb: 'GET' | 'POST'; permission: OpsPermission; reason: string }
> = {
  // Stopping has to work first time in an incident. Permission, reason and audit still apply.
  'OpsWithdrawalsSwitchController.set': {
    verb: 'POST',
    permission: 'payouts.resolve',
    reason:
      'Switching off must work at once; the handler asks for a code to switch back on.',
  },
  'OpsPagesController.freeze': {
    verb: 'POST',
    permission: 'payouts.resolve',
    reason:
      'Stopping a takeover must work at once; releasing it goes through a fresh code.',
  },
  'OpsPagesController.freezeState': {
    verb: 'GET',
    permission: 'payouts.resolve',
    reason:
      'Says whether a page is frozen, so a freeze is never shown as absent; changes nothing.',
  },
  // The same two for an account with no page (28 Dec 2026).
  'OpsPeopleController.freeze': {
    verb: 'POST',
    permission: 'payouts.resolve',
    reason:
      'Stopping a takeover must work at once; releasing it goes through a fresh code.',
  },
  'OpsPeopleController.freezeState': {
    verb: 'GET',
    permission: 'payouts.resolve',
    reason:
      'Says whether an account is frozen, so a freeze is never shown as absent; changes nothing.',
  },
  'OpsAccountRecoveryController.endSessions': {
    verb: 'POST',
    permission: 'recoveries.manage',
    reason:
      'Signing a stolen account out must work at once, and only stops access.',
  },
  'OpsWithdrawalsSwitchController.state': {
    verb: 'GET',
    permission: 'payouts.resolve',
    reason:
      'Says whether withdrawals are on, for whoever can stop them; changes nothing.',
  },
  // Account reset (spec 2026-11-27 §5.8): the ops Pages screen's Reset card.
  'OpsAccountResetController.card': {
    verb: 'GET',
    permission: 'accounts.reset',
    reason:
      'Says whether a reset is pending so none is started blindly; shows a masked address only.',
  },
  'OpsAccessController.activity': {
    verb: 'GET',
    permission: 'audit.view',
    reason:
      'Fixed action names and masked staff addresses for the Overview; no reasons or private details.',
  },
  'OpsPagesController.pricing': {
    verb: 'GET',
    permission: 'fees.manage',
    reason: 'Shows a page’s fee numbers before a change; changes nothing.',
  },
  'OpsProPaymentsController.list': {
    verb: 'GET',
    permission: 'payments.repair',
    reason:
      'A page’s Pro payments for deciding a refund: amounts, dates and how paid, no card or bank details.',
  },
  'OpsProPaymentsController.listForBusiness': {
    verb: 'GET',
    permission: 'payments.repair',
    reason:
      'A business’s Pro payments and its name, for deciding a refund: amounts, dates and how paid, no card or bank details.',
  },
  'OpsTipRefundsController.read': {
    verb: 'GET',
    permission: 'payments.repair',
    reason:
      'What a tip refund would give back and who gives it, for deciding it: amounts and a handle, no supporter details; changes nothing.',
  },
  // Tips from abroad (ADR-0018): the two reads. Changing the settings asks for a code.
  'OpsTipRefundsController.dollars': {
    verb: 'GET',
    permission: 'payments.repair',
    reason:
      'What a tip from abroad charged in dollars, its rate and what went back: amounts only, no supporter details; changes nothing.',
  },
  // People (14 Nov 2026): a search.view list that adds tip totals for private.view holders.
  'OpsPeopleController.list': {
    verb: 'GET',
    permission: 'search.view',
    reason:
      'Every account with masked emails; private.view adds tip totals only: amounts, no contact, card or bank details. The full email is a reveal that asks for a code.',
  },
  // One person's or business's money (board batch 54): four reads, each audited.
  'OpsUserMoneyController.read': {
    verb: 'GET',
    permission: 'private.view',
    reason:
      'One person’s amounts, what stops a withdrawal and their bank’s last four digits, for answering them; no email, phone, supporter or full account number; changes nothing.',
  },
  'OpsUserMoneyController.partner': {
    verb: 'GET',
    permission: 'private.view',
    reason:
      'The payment partner’s total for one person beside TipMe’s: amounts, a country and a currency; only reads there and changes nothing.',
  },
  'OpsBusinessMoneyController.read': {
    verb: 'GET',
    permission: 'private.view',
    reason:
      'One business’s amounts, what stops a withdrawal and its bank’s last four digits, for answering it; no contact, staff member or full account number; changes nothing.',
  },
  'OpsBusinessMoneyController.partner': {
    verb: 'GET',
    permission: 'private.view',
    reason:
      'The payment partner’s total for one business beside TipMe’s: amounts, a country and a currency; only reads there and changes nothing.',
  },
  // Per-provider balances (spec §7): the Providers page's retire check, read on every visit.
  'OpsProvidersController.retire': {
    verb: 'GET',
    permission: 'providers.manage',
    reason:
      'Counts per withdraw-only payment provider and a last-activity time, for deciding a retire; no owner, amount or account details; changes nothing.',
  },
  'OpsProPriceController.state': {
    verb: 'GET',
    permission: 'pro.price',
    reason:
      'The Pro price and its history: amounts, reasons and staff ids, nobody’s private details.',
  },
  'OpsPlanFeesController.state': {
    verb: 'GET',
    permission: 'fees.manage',
    reason:
      'TipMe’s fee per plan and its history: rates, reasons and staff ids, nobody’s private details.',
  },
  'OpsDollarTipsController.state': {
    verb: 'GET',
    permission: 'fees.manage',
    reason:
      'What dollar tips cost and their history: rates, reasons and staff ids, nobody’s private details.',
  },
  // Fee waivers (spec 2026-11-23 §6): "Who pays the fees" and one account's settings.
  'OpsFeeWaiversController.state': {
    verb: 'GET',
    permission: 'fees.manage',
    reason:
      'Who pays the fees: rules, handles, business names, reasons, staff ids and cost totals, nobody’s private details; changes nothing.',
  },
  'OpsFeeWaiversController.profile': {
    verb: 'GET',
    permission: 'fees.manage',
    reason:
      'One page’s fee waiver settings and this month’s waived cost: no contact, card or bank details; changes nothing.',
  },
  'OpsFeeWaiversController.business': {
    verb: 'GET',
    permission: 'fees.manage',
    reason:
      'One business’s withdrawal fee setting and this month’s waived cost: no contact, card or bank details; changes nothing.',
  },
  'OpsFeeWaiversController.organisation': {
    verb: 'GET',
    permission: 'fees.manage',
    reason:
      'One organisation’s withdrawal fee setting and this month’s waived cost: no contact, card or bank details; changes nothing.',
  },
  'OpsCardCostsController.state': {
    verb: 'GET',
    permission: 'fees.manage',
    reason:
      'What a card payment costs TipMe and its history: rates, amounts, reasons and staff ids, nobody’s private details.',
  },
  'OpsCollectSettingsController.state': {
    verb: 'GET',
    permission: 'fees.manage',
    reason:
      'The You collect limits and their history: amounts, days, reasons and staff ids, nobody’s private details.',
  },
  // TipMe Giving (Task 16): the grace days and the largest gift, read on every visit.
  'OpsGivingController.settings': {
    verb: 'GET',
    permission: 'fees.manage',
    reason:
      'The Giving grace days and largest gift and their history: days, amounts, reasons and staff ids, nobody’s private details.',
  },
  // Giving slice 2: the default route card on the settings screen and an organisation's route panel.
  'OpsGivingRouteController.defaultRoute': {
    verb: 'GET',
    permission: 'giving.manage',
    reason:
      'The route new organisations start on and its history: routes, dates and reasons, nobody’s private details; changes nothing.',
  },
  'OpsGivingRouteController.panel': {
    verb: 'GET',
    permission: 'giving.manage',
    reason:
      'An organisation’s route, account statuses and counts, and its switches with masked staff ids: no contact, card or bank details; changes nothing.',
  },
  // TipMe Giving slice 3 (Task 2): the gift fee rates, read on every visit.
  'OpsGivingFeeSettingsController.state': {
    verb: 'GET',
    permission: 'giving.fees',
    reason:
      'The Giving gift fee rates and their history: rates, reasons and staff ids, nobody’s private details; changes nothing.',
  },
  // TipMe Giving slice 3 (Task 3): the organisation limits and release wait, read on every visit.
  'OpsGivingLimitSettingsController.state': {
    verb: 'GET',
    permission: 'giving.fees',
    reason:
      'The Giving limits and wait and their history: amounts, hours, reasons and staff ids, nobody’s private details; changes nothing.',
  },
  'OpsSwitchesController.list': {
    verb: 'GET',
    permission: 'switches.manage',
    reason:
      'Switch names, states, reasons and staff ids: nobody’s private details; changes nothing.',
  },
  // The dashboard trial (25 Dec 2026): the answers panel under the trial's list.
  'OpsSwitchesController.trialFeedback': {
    verb: 'GET',
    permission: 'switches.manage',
    reason:
      'What the trial’s people said: counts per dashboard, and their comments beside a masked address; changes nothing.',
  },
  'OpsBusinessProPriceController.state': {
    verb: 'GET',
    permission: 'pro.price',
    reason:
      'The Business Pro price and its history: amounts, reasons and staff ids, nobody’s private details.',
  },
  // TipMe Giving (Task 13; entry added in Task 16, the gating test found it missing).
  'OpsGivingProPriceController.state': {
    verb: 'GET',
    permission: 'pro.price',
    reason:
      'The Giving Pro price and its history: amounts, reasons and staff ids, nobody’s private details.',
  },
  'OpsPagesController.pro': {
    verb: 'GET',
    permission: 'pages.plan',
    reason:
      'Says whether a page’s Pro is a staff grant or paid, and until when; changes nothing.',
  },
  'OpsStaffController.roles': {
    verb: 'GET',
    permission: 'staff.manage',
    reason: 'Role names and permission lists: structure, no people’s details.',
  },
  'OpsStaffController.impact': {
    verb: 'POST',
    permission: 'staff.manage',
    reason:
      'A dry run of a role edit, a POST only to carry its body. Writes nothing.',
  },
  'OpsAnnouncementsController.list': {
    verb: 'GET',
    permission: 'announcements.send',
    reason:
      'Announcements staff wrote and how far each has gone: their words and counts, nobody’s details.',
  },
  'OpsAnnouncementsController.read': {
    verb: 'GET',
    permission: 'announcements.send',
    reason:
      'One announcement, its audience count and progress: staff words and numbers only.',
  },
  'OpsAnnouncementsController.preview': {
    verb: 'POST',
    permission: 'announcements.send',
    reason:
      'Renders the email from the text in the body, a POST only to carry it. Writes and sends nothing.',
  },
  // Stopping a send in progress has to work first time. Permission, reason and audit still apply.
  'OpsAnnouncementsController.cancel': {
    verb: 'POST',
    permission: 'announcements.send',
    reason:
      'Stopping an announcement must work at once; it only stops mail not yet queued.',
  },
  'OpsStaffController.access': {
    verb: 'GET',
    permission: 'staff.manage',
    reason:
      'One person’s role id and permission names: no email, phone or other detail.',
  },
};

/** Whoever holds one of these has a card on the Pages screen, so may find a page for it. */
export const OPS_PAGE_LOOKUP_PERMISSIONS: readonly OpsPermission[] = [
  'pages.plan',
  'pages.suspend',
  'fees.manage',
  'payouts.resolve',
  'recoveries.manage',
  'usernames.manage',
  // The page card offers "Reset page" (account reset, Task 15).
  'accounts.reset',
];

/**
 * Routes no one permission fits, where the operation authorises each person against each record.
 * Pinned, so a new one has to be argued for here.
 */
export const OPS_ANY_STAFF_ROUTES: Record<
  string,
  { verb: 'GET' | 'POST'; freshCode: boolean; reason: string }
> = {
  'OpsLiveController.ops': {
    verb: 'GET',
    freshCode: false,
    reason:
      'The staff live stream: signal types only, and only those the grant’s permissions allow (live-router targets).',
  },
  'OpsPagesController.page': {
    verb: 'GET',
    freshCode: false,
    reason:
      'Finds a page for whoever acts on pages (OPS_PAGE_LOOKUP_PERMISSIONS): public-level fields only.',
  },
  'OpsApprovalsController.list': {
    verb: 'GET',
    freshCode: false,
    reason: 'Filtered per person to permissions held and their own requests.',
  },
  'OpsApprovalsController.approve': {
    verb: 'POST',
    freshCode: false,
    reason:
      'Checks the request’s permission, and takes a code in the body for this approval.',
  },
  'OpsApprovalsController.approveOwn': {
    verb: 'POST',
    freshCode: true,
    reason:
      'Staging only (404 elsewhere): the person who asked, holding the permission the request names.',
  },
  'OpsApprovalsController.reject': {
    verb: 'POST',
    freshCode: true,
    reason: 'Checks the permission the request names, per request.',
  },
  'OpsApprovalsController.cancel': {
    verb: 'POST',
    freshCode: false,
    reason: 'Only the person who asked, even if they have lost the permission.',
  },
};

/** Actions serious enough that a later task asks a second person to approve them. */
export const SERIOUS_ACTIONS = [
  'email_recovery.start',
  'payout.settle',
  'money_issue.close',
  'fee.change',
  'fee.free',
  'staff.grant_owner',
  'staff.grant_sensitive',
  'role.add_sensitive',
  'staff.reset_authenticator',
  'mail_provider.switch',
  'username.take_back',
  // TipMe for businesses (PR B2): verifying makes a business's printed codes live.
  'business.verify',
  // Owner-change lock (14 Nov 2026): only TipMe removes a business owner, with a second person.
  'business.owner_remove',
  // Owner, 28 Dec 2026: one business's daily withdrawal limit raised, or put back.
  'business.daily_limit',
  // Owner, 1 Jan 2027: a verified business's new name, checked as verifying is.
  'business.rename',
  'tip.reverse',
  'changelog.publish',
  'pro_price.change',
  // Paid Pro, plan Task 9 (ruling 6): refund a card-paid Pro month.
  'pro.refund',
  // Feature switches (owner, 14 Nov 2026): a money switch on or off, or one that
  // everybody sees at once (public_redesign, 25 Dec 2026).
  'feature_switch.set',
  // Business Pro (plan Task A5): its own monthly price, changed like the personal one.
  'business_pro_price.change',
  // Staff announcements (14 Nov 2026): email one announcement to an audience.
  'announcement.send',
  // Owner, 14 Nov 2026: refund a tip, the tip minus TipMe's fee (TipMe keeps its fee).
  'tip.refund',
  // Owner, 18 Nov 2026: TipMe's share per plan (Free, Pro), for new quotes only.
  'plan_fees.change',
  // Owner, 26 Nov 2026: what a card payment costs TipMe (rate, 3D Secure, margin), for card offers.
  'card_costs.change',
  // You collect (plan Task 12, spec §9, R11): its settings, and staff's pause of every collect transfer.
  'collect_settings.change',
  'collect_transfers.pause',
  'collect_transfers.resume',
  // You collect (plan Task 13): a recipient's verified legal name, changed only through support.
  'collect_name.change',
  // You collect (plan Task 10, §6.1 case 3): refund a collect tip TipMe can't fully recover first.
  'tip_refund.absorb_gap',
  // Task 10 fix round 2 (RI1): send back what a failed collect refund took from the recipient.
  'tip_refund.return',
  // You collect (plan Task 15, spec §9): the staff screens' money actions.
  'collect_transfer.retry',
  'collect_transfer.record_paid',
  'collect_dispute.release_hold',
  'collect_dispute.evidence',
  'collect_same_bank.clear',
  'tip_refund.record_paid',
  // TipMe Giving (plan 2026-11-26, Task 5): verifying lets an organisation take gifts.
  'giving.verify',
  // TipMe Giving (Task 13): Giving Pro's own monthly price (no default, O3).
  'giving_pro_price.change',
  // Fee waivers (spec 2026-11-23 §6): who pays the tip or withdrawal fee, by kind or per account.
  'fee_waiver.set',
  // Referral links (spec 2026-12-08 §8): a referral's count and who it is credited to.
  'referral.exclude',
  'referral.reassign',
  // You collect bank-name check (spec 2026-12-09): approving a bank name that did not match.
  'collect_bank_name.approve',
  // The same check on a business's bank (27 Dec 2026).
  'business_bank_name.approve',
  // Giving phase 2: each slice adds its actions in its own file, never in this list.
  ...GIVING_ROUTE_SERIOUS_ACTIONS,
  ...GIVING_SETTLEMENT_SERIOUS_ACTIONS,
  // Public API step 10: a plan's API limit (Ops → Developers → Limits).
  ...DEVELOPER_OPS_SERIOUS_ACTIONS,
  // Public API step 9: the app fee cap and an app's custom TipMe rate (Ops → Developers → App fees).
  ...APP_FEE_SERIOUS_ACTIONS,
  // Tips from abroad (ADR-0018): the card cost, the smallest dollar tip and the cushion on the rate.
  'dollar_tips.change',
  // Owner, 1 Jan 2027: offer someone on an older account a move to You collect.
  'collect.move',
] as const;
export type SeriousAction = (typeof SERIOUS_ACTIONS)[number];

/** Plain words for each action, on the screens and in staff emails. */
export const SERIOUS_ACTION_WORDS: Record<SeriousAction, string> = {
  'email_recovery.start': 'Move an account to a new email address',
  'payout.settle': 'Settle a stuck withdrawal',
  'money_issue.close': 'Close a money issue',
  'fee.change': 'Change a page’s fee',
  'fee.free': 'Give a page fee-free tips',
  'staff.grant_owner': 'Make someone an owner',
  'staff.grant_sensitive': 'Give someone sensitive access',
  'role.add_sensitive': 'Add sensitive access to a role',
  'staff.reset_authenticator': 'Reset someone’s authenticator',
  'mail_provider.switch': 'Switch the active email provider',
  'username.take_back': 'Take a username back from a page',
  'business.verify': 'Verify a business',
  'business.owner_remove': 'Remove a business owner',
  'business.daily_limit': 'Change a business’s daily withdrawal limit',
  'business.rename': 'Give a business a new name',
  'tip.reverse': 'Reverse a refunded or charged-back tip',
  'changelog.publish': 'Show users a What’s new entry',
  'pro_price.change': 'Change the Pro price',
  'pro.refund': 'Refund a Pro card payment',
  'feature_switch.set': 'Turn a switch that needs two people on or off',
  'business_pro_price.change': 'Change the Business Pro price',
  'announcement.send': 'Send an announcement by email',
  'tip.refund': 'Refund a tip (TipMe keeps its fee)',
  'plan_fees.change': 'Change TipMe’s fee per plan',
  'card_costs.change': 'Change the card cost TipMe checks before offering card',
  'collect_settings.change': 'Change the You collect limits',
  'collect_transfers.pause': 'Pause every You collect transfer',
  'collect_transfers.resume': 'Resume You collect transfers',
  'collect_name.change': 'Change a recipient’s verified name',
  'tip_refund.absorb_gap':
    'Refund a tip when TipMe has to absorb what can’t be taken back',
  'tip_refund.return':
    'Return money a failed refund took back to the recipient',
  'collect_transfer.retry': 'Retry a You collect transfer in review',
  'collect_transfer.record_paid':
    'Record a You collect transfer in review as paid, as the partner shows it',
  'collect_dispute.release_hold': 'Release a closed dispute’s hold early',
  'collect_dispute.evidence': 'Submit evidence for a dispute',
  'collect_same_bank.clear': 'Clear a shared bank account hold',
  'tip_refund.record_paid':
    'Record a refund the payment partner paid that TipMe didn’t book',
  'giving.verify': 'Verify a Giving organisation',
  'giving_pro_price.change': 'Change the Giving Pro price',
  'fee_waiver.set': 'Set who pays a fee',
  'referral.exclude': 'Exclude a referral from the counts',
  'referral.reassign': 'Change who a referral is credited to',
  'collect_bank_name.approve': 'Approve a bank name that didn’t match',
  'business_bank_name.approve':
    'Approve a business’s bank account for its bank-name check',
  ...GIVING_ROUTE_SERIOUS_ACTION_WORDS,
  ...GIVING_SETTLEMENT_SERIOUS_ACTION_WORDS,
  ...DEVELOPER_OPS_SERIOUS_ACTION_WORDS,
  ...APP_FEE_SERIOUS_ACTION_WORDS,
  'dollar_tips.change': 'Change the settings for tips in dollars',
  'collect.move': 'Offer someone a move to You collect',
};

/** The permission each action needs, and so who can be the second person (spec 6.9). */
export const SERIOUS_ACTION_PERMISSIONS: Record<SeriousAction, OpsPermission> =
  {
    'email_recovery.start': 'recoveries.manage',
    'payout.settle': 'payouts.resolve',
    'money_issue.close': 'payouts.resolve',
    'fee.change': 'fees.manage',
    'fee.free': 'fees.manage',
    'staff.grant_owner': 'staff.manage',
    'staff.grant_sensitive': 'staff.manage',
    'role.add_sensitive': 'staff.manage',
    'staff.reset_authenticator': 'staff.manage',
    'mail_provider.switch': 'providers.manage',
    'username.take_back': 'usernames.manage',
    'business.verify': 'businesses.manage',
    'business.owner_remove': 'businesses.manage',
    'business.daily_limit': 'businesses.manage',
    'business.rename': 'businesses.manage',
    'tip.reverse': 'payments.repair',
    'changelog.publish': 'changelog.publish',
    'pro_price.change': 'pro.price',
    'pro.refund': 'payments.repair',
    'feature_switch.set': 'switches.manage',
    'business_pro_price.change': 'pro.price',
    'announcement.send': 'announcements.send',
    'tip.refund': 'payments.repair',
    'plan_fees.change': 'fees.manage',
    'card_costs.change': 'fees.manage',
    'collect_settings.change': 'fees.manage',
    'collect_transfers.pause': 'payments.repair',
    'collect_transfers.resume': 'payments.repair',
    'collect_name.change': 'recoveries.manage',
    'tip_refund.absorb_gap': 'payments.repair',
    'tip_refund.return': 'payments.repair',
    'collect_transfer.retry': 'collect.manage',
    'collect_transfer.record_paid': 'collect.manage',
    'collect_dispute.release_hold': 'collect.manage',
    'collect_dispute.evidence': 'collect.manage',
    'collect_same_bank.clear': 'collect.manage',
    'tip_refund.record_paid': 'collect.manage',
    'giving.verify': 'giving.manage',
    'giving_pro_price.change': 'pro.price',
    'fee_waiver.set': 'fees.manage',
    'referral.exclude': 'referrals.manage',
    'referral.reassign': 'referrals.manage',
    'collect_bank_name.approve': 'bank_names.review',
    'business_bank_name.approve': 'bank_names.review',
    ...GIVING_ROUTE_SERIOUS_ACTION_PERMISSIONS,
    ...GIVING_SETTLEMENT_SERIOUS_ACTION_PERMISSIONS,
    ...DEVELOPER_OPS_SERIOUS_ACTION_PERMISSIONS,
    ...APP_FEE_SERIOUS_ACTION_PERMISSIONS,
    'dollar_tips.change': 'fees.manage',
    'collect.move': 'collect.manage',
  };
