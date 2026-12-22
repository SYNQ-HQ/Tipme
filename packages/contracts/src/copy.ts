/*
 * Client-safe copy, exported on its own as `@tipme/contracts/copy`: it imports nothing except the
 * slices' own `giving-<slice>-copy.js` files, and those import nothing at run time (type-only
 * imports are erased), so a public page can use these words without shipping the contracts barrel
 * (its zod schemas). The barrel re-exports them too. apps/web/test/contracts-client-imports.test.mjs
 * keeps all of this true.
 */

// Giving phase 2: each slice's own words and lists (no third-party imports, so still dependency-free).
import { GIVING_ROUTE_AUDIT_WORDS } from './giving-route-copy.js';
import {
  GIVING_SETTLEMENT_AUDIT_WORDS,
  GIVING_SETTLEMENT_COPY,
} from './giving-settlement-copy.js';
export * from './giving-route-copy.js';
export * from './giving-settlement-copy.js';

/**
 * The words a recipient and their supporters read about You collect: spec §10, word for word
 * (apps/web/test/collect-copy.test.mjs reads the spec's table against these). Never the partner's
 * name, and nothing that implies a wallet, a licence or a bank. The amounts and dates are put in
 * already formatted (₦50,000; 21 December).
 */
export const COLLECT_COPY = {
  dashboardNoBank:
    'You can take tips now. Add your bank account when you want to withdraw.',
  balanceNote: 'Kept for you until you add your bank account.',
  withdrawNoBank: 'Add bank account',
  withdrawOwnName: 'Use a bank account in your own name.',
  nameHint: 'Use the name on your bank account.',
  firstNameMissing: 'Enter your first name.',
  lastNameMissing: 'Enter your last name.',
  findingAccount: 'Finding your account…',
  accountNotFound:
    'We couldn’t find this account. Check the bank and account number.',
  nameConfirm: (bankName: string) => `Is this you? ${bankName}`,
  checking: 'We’re checking your details. This usually takes a few minutes.',
  manualCheck: 'We’re checking this by hand. We’ll tell you when it’s done.',
  nameMismatch: 'This account isn’t in your name. Use one that is.',
  verified:
    'You’re all set. Your tips are arriving, and you can withdraw them once they’re ready.',
  onItsWay: 'Arriving',
  reminder: (amount: string) =>
    `You have ${amount} in tips waiting. Add your bank account to withdraw it.`,
  reminderLast: (date: string) =>
    `Add your bank account by ${date}, or your page will pause new tips.`,
  pausedRecipient:
    'Your page has paused tips. Add your bank account to start taking tips again.',
  pausedSupporter: (name: string) =>
    `${name} can’t take tips right now. Please try again later.`,
  receipt: (name: string) => `Paid to TipMe for ${name}`,
  /** Under the receipt line (flow fixes #24): only that TipMe passes it on, no timing or licence. */
  receiptPassOn: (name: string) => `TipMe passes your tip on to ${name}.`,
  /** A bullet in Withdraw's "New accounts" box (flow fixes #12), so the box's title says "new". */
  firstWithdrawalCap: (amount: string) =>
    `Your first withdrawal can be up to ${amount}.`,
  disputeHold: (amount: string) =>
    `A payment to you is being questioned. We’ve held ${amount} until it’s settled.`,
} as const;

/**
 * The recipient's words for what TipMe holds for them (spec §10; RM7 adds `refundHeld`). User
 * copy: never names the payment partner.
 */
export const COLLECT_HELD_WORDS = {
  kept: 'Kept for you until you add your bank account',
  onItsWay: 'Arriving',
  refundHeld: 'On hold',
} as const;

/**
 * One money vocabulary (flow fixes #9, #11; owner, 18 Dec 2026): every place a tip's money is
 * shown uses these three words. Arriving is money being checked, kept back during a new account's
 * wait or still clearing; Ready to withdraw is what can go now; On hold is held for a refund or a
 * check. A You collect person with no bank keeps #536's words (COLLECT_HELD_WORDS.kept). Home's big
 * number and Withdraw's top figure are the same total, with `readyLine` under it.
 */
export const MONEY_WORDS = {
  total: 'Your balance',
  arriving: 'Arriving',
  ready: 'Ready to withdraw',
  onHold: 'On hold',
  readyLine: (amount: string) => `${amount} ready to withdraw`,
  nothingReady: 'Nothing ready to withdraw yet',
  /** Why part is on hold: over the first-withdrawal cap or today's limit (fix round 1, I1). */
  newAccountLimit: 'New account limit',
  /** Why part is on hold when only the daily limit applies, the first cap behind them (G1). */
  dailyLimit: 'Daily limit',
  /** Arriving money with a known time, in place of "Arriving" (G1; time as `19 Dec, 14:05`). */
  readyBy: (time: string) => `Ready to withdraw by ${time}`,
} as const;

/**
 * Home's note under the balance (owner, 22 Nov 2026, R5-M2): refund-held money is not in "Your
 * balance", so it is said on its own, below it, only while there is some. The amount is put in
 * already formatted (₦3,000).
 */
export const COLLECT_HELD_NOTE = {
  refundHeld: (amount: string) =>
    `${amount} is on hold while a refund is settled.`,
} as const;

/**
 * Withdraw for a verified You collect recipient with nothing to withdraw (owner, 23 Nov 2026;
 * ADR-0016): each tip's share moves to their own account and can be withdrawn once it arrives, so
 * nothing here says it goes straight to their bank. The bank and hours are put in already formatted
 * (Opay ••5629; 24 hours). Never the partner's name.
 */
export const COLLECT_WITHDRAW_WORDS = {
  thenWithdraw: 'You can withdraw it once it arrives.',
  bank: (bank: string) => `Withdrawals go to ${bank}`,
  /**
   * Said only while a tip would wait (spec §4.6; shortened into bullets by flow fixes #12): the
   * allowance is the setting in force and the hours what a tip arriving now would get, both
   * already formatted.
   */
  waitFirst: (allowance: string) =>
    `Your first ${allowance} in tips arrives straight away.`,
  waitAfter: (hours: string) =>
    `After that, tips arrive ${hours} after they’re received.`,
  /** The wait when the allowance in force is 0: no first line (ruling R6). */
  waitLineNoAllowance: (hours: string) =>
    `Tips arrive ${hours} after they’re received.`,
  /** The box that groups the wait, the daily limit and the first cap (flow fixes #12). */
  newAccountsTitle: 'New accounts',
  /** The daily limit, in advance, for every collect account (spec §4.6). */
  dailyLimit: (amount: string) => `You can withdraw up to ${amount} a day.`,
} as const;

/**
 * Ops → You collect → Transfers (spec 2026-12-05 §4.5): the list of pages a shared bank account
 * holds, direct pages and You collect pages alike. Staff words; the owner may change them.
 */
export const COLLECT_SAME_BANK_WORDS = {
  listLabel: 'Bank account shared by two pages',
  /** A `same_bank_notice` in the issues list: the pair reached staff, but nothing is held. */
  noticeLabel: 'Bank account shared by two pages, nothing held',
} as const;

/**
 * The in-app notice after support changes a recipient's verified name (Task 15 fix round 1, I3):
 * their tips wait until our payment partner checks the new name with their bank details again.
 */
export const COLLECT_NAME_RECHECK_NOTICE = {
  title: 'Add your bank account again',
  body: 'Your verified name was changed. Add your bank account again so our payment partner can check the new name and send your tips.',
  /** Above the bank form on Withdraw and Get paid while they add it again (fix round 2). */
  formLine:
    'Your name was updated. Add your bank account again so we can check it.',
} as const;

/**
 * TipMe's own bank-name check (spec 2026-12-09 §3.4–3.5): the person's in-app notices while staff
 * check a bank whose name only partly matches their legal name, and after they decide. Never a
 * provider's name, the bank's name or theirs.
 */
export const COLLECT_BANK_NAME_NOTICES = {
  review: {
    title: 'We’re checking your bank account',
    body: 'We’re checking your bank account by hand. Withdrawals wait until we’re done. We’ll tell you when it’s done.',
  },
  approved: {
    title: 'Your bank account is checked',
    body: 'Your bank account is checked. You can withdraw again.',
  },
  refused: {
    title: 'Add a bank account in your name',
    body: 'We couldn’t match this bank account to your name, so we removed it. Add an account in your name to withdraw.',
  },
} as const;

/**
 * Partner event gaps (spec 2026-12-11): the payment partner refused the person's payout bank account,
 * by any path that learns it. The in-app notice and its email say this. Never the partner's name or
 * its reason, nor the bank's name or number.
 */
export const PAYOUT_BANK_REJECTED_NOTICE = {
  title: 'Your bank account wasn’t accepted',
  body: 'Our payment partner can’t pay to this account. Please add another.',
} as const;

/**
 * One balance across providers (per-provider balances, spec §6): the words beside a usable
 * withdrawal form when part of the balance can't go now, and for a request paid as more than one
 * payment. Amounts and states only: never a provider's name, never the payment partner's.
 */
export const WITHDRAW_SPLIT_COPY = {
  partialTitle: 'Some of your balance is on hold',
  partial:
    'Some of your balance can’t be withdrawn right now. Try again later.',
  bankTitle: 'Bank account needed',
  bank: 'Add your bank account again to withdraw all of your balance.',
  bankLink: 'Add bank account again',
  heldTitle: 'Some tips can’t be paid out yet',
  held: 'Some of your tips were paid in a way TipMe can’t pay out from yet. Your tips are safe, and your balance stays here until withdrawals open.',
  mayArrive: (n: number) => `This may arrive as ${n} payments.`,
  partlySent: 'Partly sent',
  part: {
    sent: 'sent',
    onItsWay: 'on its way',
    reversed: 'reversed',
  },
} as const;

/**
 * The transfer fee on a withdrawal (profit guards). The fee comes in already formatted (₦50), from
 * the payout fee constant: this file has no imports. Never the partner's name.
 */
export const WITHDRAW_FEE_COPY = {
  /** The person pays it, from the amount. */
  line: (fee: string) =>
    `Transfer fee: ${fee}, charged by our payment partner. It comes off the amount you withdraw.`,
  /** An unused top-up or a waiver covers it, for this withdrawal only: never "withdrawals are free". */
  tipmePays:
    'TipMe pays the transfer fee on this withdrawal: you receive the whole amount.',
  /** WITHDRAWAL_BELOW_FEE: nothing would arrive. */
  belowFee: (fee: string) =>
    `The amount must be more than the ${fee} transfer fee, which comes off it.`,
  /** WITHDRAWAL_FEE_CHANGED (Ruling R6): who pays changed since the quote; nothing was recorded. */
  changed: 'The transfer fee changed. Check the new amount and confirm again.',
} as const;
/**
 * A person's first withdrawal (owner, 26 Nov 2026): their first time on our payment partner's identity
 * check, and the first payout then takes hours. Never a provider's name: always "our payment partner".
 * A business's Money section doesn't use these.
 */
export const FIRST_WITHDRAWAL_COPY = {
  setupTitle: 'Confirm who you are',
  setupBody:
    'Before your first withdrawal, our payment partner needs to confirm who you are. You’ll finish this on their page; it takes a few minutes. Your first withdrawal can then take a few hours.',
  setupLink: 'Continue to verify',
  /** Before confirming the first withdrawal. */
  beforeConfirm:
    'Your first withdrawal can take a few hours. After that, they’re usually quicker.',
  /** On a first withdrawal's row while it is still processing. */
  processing: 'First withdrawals can take a few hours.',
} as const;

/**
 * The same notices on a business's Money section (Task 9 fix round 1), in the business's words.
 * Never a provider's name, never the payment partner's.
 */
export const BUSINESS_SPLIT_COPY = {
  partialTitle: 'Some of the business’s balance is on hold',
  partial:
    'Some of the business’s balance can’t be withdrawn right now. Try again later.',
  bankTitle: 'Bank account needed',
  bank: 'Add the business’s bank account again to withdraw all of its balance.',
  bankLink: 'Add bank account again',
  heldTitle: 'Some tips can’t be paid out yet',
  held: 'Some of the business’s tips were paid in a way TipMe can’t pay out from yet. They’re safe, and stay in the business’s balance until withdrawals open.',
} as const;

/**
 * The words a giver and an organisation read in TipMe Giving (plan 2026-11-26-tipme-giving-phase1,
 * Global Constraints; spec §6.1 fixes the exact strings). Never the payment provider's name (always
 * "our payment partner"), and nothing implying a wallet, a licence, regulation, approval, insurance
 * or protection. packages/contracts/test/giving-copy.test.mjs checks both.
 */
/** What each Giving role is called on screen (Task 10). */
const GIVING_ROLE_WORDS = {
  owner: 'Owner',
  hq_admin: 'HQ admin',
  branch_admin: 'Branch admin',
  finance: 'Finance',
  viewer: 'Viewer',
} as const;

export const GIVING_COPY = {
  whatToGive: 'What would you like to give towards?',
  notSure: (organisation: string) => `Not sure? Give to ${organisation}`,
  // Ruling G-R10: a branch, when the gift is made at one, sits between the organisation and category.
  payingTo: (organisation: string, category: string, branch?: string) =>
    branch === undefined
      ? `Paying to ${organisation} · ${category}`
      : `Paying to ${organisation} · ${branch} · ${category}`,
  give: (amount: string) => `Give ${amount}`,
  paidVia: (organisation: string) => `Paid via TipMe for ${organisation}`,
  shareContact: (organisation: string) =>
    `Share my contact with ${organisation}`,
  verified: 'Verified',
  notTakingGifts: (organisation: string) =>
    `${organisation} isn’t taking gifts yet.`,
  partner: 'our payment partner',
  // Get ready (spec 2026-12-10): the owner's in-app notices when TipMe verifies, or needs more.
  notices: {
    verifiedTitle: (organisation: string) => `${organisation} is verified`,
    verifiedBody:
      'Your giving page takes gifts now. Your link and QR codes are ready.',
    moreTitle: (organisation: string) => `TipMe needs more for ${organisation}`,
    moreBody: (note: string) => `TipMe’s note: ${note}`,
    verifiedLink: 'Open Giving',
    moreLink: 'See what’s needed',
  },
  // Task 9: the giver's pages (spec §6.1), from the branch picker to the summary. Amounts arrive
  // formatted (₦5,000). No phone field anywhere: receipts are email only (§9a, D-11).
  page: {
    branchQuestion: 'Which branch are you giving to?',
    branchesLabel: 'Branches',
    categoriesLabel: 'Categories',
    noCategories: (organisation: string) =>
      `${organisation} hasn’t set up anything to give towards yet.`,
    amountQuestion: 'How much would you like to give?',
    amountsInNaira: 'Amounts are in naira.',
    otherAmount: (range: string) => `Other amount (${range})`,
    rangeFrom: (minimum: string) => `${minimum} or more`,
    rangeBetween: (minimum: string, maximum: string) =>
      `${minimum} to ${maximum}`,
    amountMissing: 'Choose an amount, or type one.',
    amountUnreadable: 'Type the amount in naira, like 5,000.',
    belowMinimum: (minimum: string) => `The smallest gift is ${minimum}.`,
    aboveMaximum: (maximum: string) => `The largest gift is ${maximum}.`,
    belowFlag: (minimum: string) => `below ${minimum}`,
    aboveFlag: (maximum: string) => `above ${maximum}`,
    detailsQuestion: 'Anything to add?',
    detailsLead: 'All of this is optional.',
    nameLabel: 'Your name (optional)',
    nameHint: (organisation: string) =>
      `${organisation} sees it with your gift. Leave it empty to give as a guest.`,
    emailLabel: 'Email for your receipt (optional)',
    emailHint: 'We use it only to send your receipt.',
    emailInvalid: 'Check the email address, or leave it empty.',
    shareNeedsEmail: 'Add your email to share it, or untick the box.',
    shareHint: (organisation: string) =>
      `Only if you tick this does ${organisation} see your email.`,
    noteLabel: (organisation: string) =>
      `A note for ${organisation} (optional)`,
    purposeLabel: 'What is this gift for? (optional)',
    summaryQuestion: 'Check your gift',
    amountLine: 'Amount',
    totalLine: 'Total',
    giveNotOpen: 'Paying online opens here soon.',
    // Task 18: starting the gift. Nothing is taken until our payment partner's page is paid.
    giving: 'Opening our payment partner…',
    giveFailedTitle: 'Your gift hasn’t started',
    giveNetwork:
      'We couldn’t reach TipMe. Check your connection, then try again. No money was taken.',
    giveRateLimited:
      'Too many tries from this device. Wait a minute, then try again.',
    giveOther:
      'Something went wrong, and no money was taken. Please try again.',
    // A refusal that a retry can't fix: the category closed while the page was open (review B m2).
    categoryGone:
      'This is no longer open, and no money was taken. Choose another.',
    continue: 'Continue',
    back: 'Back',
    change: 'Change',
    unavailableHelp: 'Please check back here later.',
    notFoundTitle: 'We can’t find that organisation.',
    notFoundHelp:
      'Check the link, or ask the organisation for its TipMe link or QR code.',
    unreachableTitle: 'Let’s try that again',
    goToTipMe: 'Go to TipMe',
    privacy: 'Privacy',
    terms: 'Terms',
  },
  // Task 12: the giver's receipt page (spec §6.1 "Receipts"). Amounts arrive formatted (₦5,000).
  // The page says "pending" until the server has read the payment back (§8); never the partner's name.
  receipt: {
    pageTitle: 'Your gift',
    loadingLabel: 'Loading your receipt',
    pendingTitle: 'Checking your gift',
    pendingLine: 'We’re confirming your gift with our payment partner.',
    pendingNote: 'This usually takes a moment. You don’t need to give again.',
    successTitle: (organisation: string) =>
      `Thank you for giving to ${organisation}`,
    successLine: 'Confirmed by our payment partner.',
    failedTitle: 'This gift didn’t go through',
    failedLine: (organisation: string) =>
      `Your gift to ${organisation} wasn’t completed. You can try again.`,
    failedNote:
      'If money left your account anyway, keep this receipt link and contact TipMe.',
    refundedTitle: 'This gift was refunded',
    refundedLine: (organisation: string) =>
      `Your gift to ${organisation} was returned to you.`,
    detailsTitle: 'Your receipt',
    organisationLabel: 'Organisation',
    branchLabel: 'Branch',
    categoryLabel: 'Category',
    amountLabel: 'Amount',
    dateLabel: 'Date',
    referenceLabel: 'Reference',
    statusLabel: 'Status',
    status: {
      pending: 'Waiting for confirmation',
      successful: 'Confirmed',
      failed: 'Not completed',
      refunded: 'Refunded',
    },
    copyLink: 'Copy receipt link',
    linkCopied: 'Receipt link copied',
    keepLink: 'Keep this link: it is the only way back to this receipt.',
    giveAgain: (organisation: string) => `Give to ${organisation} again`,
    stillChecking:
      'This is taking longer than usual. Keep your receipt link and check back later.',
    checkAgain: 'Check again',
    noAnswerTitle: 'We can’t reach TipMe right now',
    noAnswerHelp:
      'Your gift is safe to check later: nothing changes while we can’t see it. Check your connection, then try again.',
    incompleteTitle: 'This receipt link is incomplete',
    incompleteHelp:
      'The private part of the link is missing, so we can’t show this gift. Open the full receipt link you were sent, or use the same browser tab you gave from.',
    notFoundTitle: 'We couldn’t find this gift',
    notFoundHelp: 'The receipt link may be incomplete or mistyped.',
    noScript:
      'Your receipt needs JavaScript to load. Please turn it on and reload this page.',
  },
  // Task 10: the organisation's setup screens in the dashboard (spec §6.2–§6.4, §9a). Get ready
  // (spec 2026-12-10, replacing ruling G-R38): the owner sends the organisation for verification
  // here; the words say where it stands, never how long TipMe takes.
  setup: {
    navLabel: 'Giving',
    hatGroup: 'Organisations',
    hatAdd: 'Register an organisation',
    hatDetail: (role: string) =>
      `${GIVING_ROLE_WORDS[role as keyof typeof GIVING_ROLE_WORDS] ?? 'Admin'} · Giving`,
    roles: GIVING_ROLE_WORDS,
    types: {
      church: 'Church',
      mosque: 'Mosque',
      other_religious: 'Other religious organisation',
      ngo_charity: 'NGO or charity',
      other: 'Other',
    },
    loading: 'Loading your organisation',
    loadFailed: 'Your organisation didn’t load.',
    tryAgain: 'Try again',
    saved: 'Saved.',
    saving: 'Saving…',
    cancel: 'Cancel',
    didNotSave: 'That didn’t save. Try again in a moment.',
    offline: 'We couldn’t reach TipMe. Check your connection and try again.',
    tooMany: 'You’ve sent a lot of these. Try again in an hour.',
    checkFields: 'Check the fields marked above.',
    noneTitle: 'You don’t run an organisation on TipMe Giving.',
    noneBody:
      'Register your church, mosque or charity and its giving page, categories and codes are set up here.',
    picker: 'Organisation',
    planLine: (role: string, plan: string) =>
      `${GIVING_ROLE_WORDS[role as keyof typeof GIVING_ROLE_WORDS] ?? 'Admin'} · ${plan === 'pro' ? 'Giving Pro' : 'Giving Free'}`,
    status: {
      pending: 'Not verified yet',
      verified: 'Verified',
      suspended: 'Paused by TipMe',
    },
    viewPage: 'View giving page',
    readOnlyRole:
      'Setup is for the organisation’s owner and admins. Your role sees its gifts and reports.',
    sections: {
      profile: 'Profile',
      verification: 'Verification',
      categories: 'Categories',
      branches: 'Branches',
      admins: 'Admins',
      codes: 'Codes',
      look: 'Look',
      settings: 'Giving page settings',
      plan: 'Plan',
      bank: GIVING_SETTLEMENT_COPY.bank.title,
    },
    // Task 13 (spec §7): Giving Pro, for the owner. Amounts arrive formatted (₦7,000), dates in
    // words. Paid only through our payment partner, never from gifts (§9a).
    plan: {
      loading: 'Loading your plan',
      loadFailed: 'Your plan didn’t load.',
      freeTitle: 'Giving Free',
      freeLine:
        'Up to 6 categories, the owner and 1 admin, CSV export and the basic dashboard.',
      proLine:
        'Giving Pro adds branches, more admins with Finance and Viewer roles, unlimited categories, PDF and Excel reports, longer-range analytics and the full branded page.',
      notForSale: 'Giving Pro isn’t on sale yet.',
      notVerified:
        'Giving Pro can be bought once TipMe has verified your organisation.',
      // Each sits beside the amount, which the page sets in the money face (<Money>).
      perMonth: 'a month',
      buyLead: 'Get Giving Pro for',
      renewLead: 'Renew for',
      payNote:
        'You pay by card or bank transfer through our payment partner. It is never taken from gifts.',
      lapsed: (date: string) =>
        `Giving Pro ended on ${date}. Renewing brings everything back as it was.`,
      proTitle: 'Giving Pro',
      paidUntil: (date: string) => `Paid until ${date}.`,
      graceAfter: (date: string) =>
        `If you don’t renew, everything keeps working until ${date}.`,
      nextPaid: (date: string) => `The next month is paid, until ${date}.`,
      graceTitle: 'Your Giving Pro month has ended',
      graceBody: (date: string) =>
        `Everything keeps working until ${date}. Renew before then to keep Giving Pro with no gap.`,
      confirmingTitle: 'Waiting for our payment partner',
      confirmingBody:
        'Giving Pro starts as soon as our payment partner confirms your payment. This can take a few minutes.',
      continuePayment: 'Continue to payment',
      checkAgain: 'Check again',
      starting: 'Opening the payment…',
      priceChanged:
        'The price of Giving Pro has changed. Check the new price and try again.',
      unavailable:
        'Our payment partner can’t take this payment right now. Please try again in a few minutes.',
      alreadyRenewed: 'Your next month is already paid.',
      failed: 'Something went wrong on our side. Please try again.',
      // Refusals that aren't TipMe's fault, each in its own words (fix round 1).
      notForSaleNow: 'Giving Pro isn’t on sale right now. Nothing was taken.',
      notVerifiedYet:
        'Giving Pro can be bought once TipMe has verified your organisation. Nothing was taken.',
      ownerOnly: 'Only your organisation’s owner can buy Giving Pro.',
      purchaseOpen:
        'A payment for Giving Pro is already open. Continue it below, or check again.',
      paymentInReview:
        'We’re still checking your last payment, so you can’t start a new one yet.',
      // Task 14 (spec §7.1): what stays when Giving Pro ends.
      keepTitle: 'If Giving Pro ends',
      keepLead:
        'After the grace period your organisation goes back to Giving Free. Choose what stays. Renewing brings everything back as it was.',
      keepAlways:
        'Branch admins, Finance and Viewer lose access, and branch-only categories are archived. Branches, past gifts and their records are all kept, and every link and QR code still opens your giving page.',
      keepAllStay:
        'All your categories and your admin stay: they fit Giving Free.',
      keepCategoriesTitle: (limit: number) =>
        `Categories that stay (up to ${limit})`,
      keepCategoriesHint:
        'Any place you leave empty goes to the category with the most gifts in the last 90 days. The rest are archived, and their links open your main giving page.',
      keepCount: (n: number, limit: number) => `${n} of ${limit} chosen`,
      giftsIn90Days: (n: number) =>
        n === 1
          ? '1 gift in the last 90 days'
          : `${n} gifts in the last 90 days`,
      keepAdminTitle: 'The admin who stays',
      keepAdminHint:
        'The other admins lose access until you renew. If you don’t choose, the longest-serving admin stays.',
      keepDefaults:
        'You haven’t chosen categories, so these are the ones with the most gifts in the last 90 days. If you don’t choose, this is worked out again when Giving Pro ends.',
      keepSave: 'Save what stays',
      keepSaving: 'Saving…',
      keepSaved: 'Saved. This is what stays if Giving Pro ends.',
      keepChanged:
        'Something on this list has changed. Check it and save again.',
      keepLoadFailed: 'What stays when Giving Pro ends didn’t load.',
      paused: (categories: number, admins: number) =>
        `On Giving Free, ${categories === 1 ? '1 category is' : `${categories} categories are`} archived and ${admins === 1 ? '1 admin has' : `${admins} admins have`} lost access. Renewing brings them back.`,
    },
    join: {
      title: 'You’ve been invited to help run an organisation on TipMe Giving.',
      body: 'Accept to join it with this account. It then shows in your account menu.',
      accept: 'Accept',
      decline: 'Decline',
      accepted: 'You’ve joined. It’s now in your account menu.',
      declined: 'Invitation declined.',
      invalid:
        'This invitation link has been used, withdrawn or has expired. Ask for a new one.',
    },
    register: {
      title: 'Register an organisation',
      lead: 'It uses your own TipMe account. You can set everything up and preview its giving page now. It takes gifts once TipMe has verified it.',
      confirmEmailTitle: 'Confirm your email first.',
      confirmEmailBody:
        'TipMe writes to you there about your organisation, so your account needs a confirmed email before you register one.',
      goToSettings: 'Go to Settings',
      aboutGroup: 'Your organisation',
      contactGroup: 'Contact for TipMe',
      contactHint:
        'Only your admins and TipMe staff see this. Givers never do.',
      name: 'Organisation name',
      slug: 'Address on TipMe',
      type: 'Type of organisation',
      description: 'About (optional)',
      descriptionHint: 'A line or two givers read on your page.',
      contactName: 'Contact name',
      contactEmail: 'Contact email',
      contactPhone: 'Contact phone (optional)',
      submit: 'Register organisation',
      sending: 'Registering…',
      needsEmail:
        'Confirm your email in Settings first: TipMe writes to you there about your organisation.',
    },
    fields: {
      name: 'Enter a name, up to 80 characters.',
      slug: 'Use 3 to 40 lower-case letters, numbers and hyphens inside.',
      contactName: 'Enter a name, up to 80 characters.',
      contactEmail: 'Enter an email address.',
      contactPhone:
        'Enter a phone number with at least 7 digits, or leave it empty.',
      description: 'Up to 500 characters.',
      categoryName: 'Enter a name, up to 40 characters.',
      pathSlug: 'Use up to 30 lower-case letters, numbers and hyphens inside.',
      branchName: 'Enter a name, up to 60 characters.',
      city: 'Enter a city, up to 60 characters.',
      email: 'Enter an email address.',
      branch: 'Choose a branch.',
      quickPick: 'Type an amount in naira, like 5,000.',
    },
    profile: {
      logo: 'Logo (optional). It shows beside your name on your giving page.',
      logoLimits:
        'JPEG, PNG or WebP, up to 5 MB. TipMe crops it to a square and removes hidden details such as where it was taken.',
      logoSaved: 'Logo saved.',
      cover:
        'Cover photo (optional). It runs across the top of your giving page.',
      coverLimits:
        'JPEG, PNG or WebP, up to 5 MB. TipMe removes hidden details such as where it was taken.',
      coverSaved: 'Cover saved.',
      lockedName:
        'Your organisation’s name was checked by TipMe. To change it, contact TipMe.',
      lockedSlug: (path: string) =>
        `Your address is ${path}. It can’t change now that the organisation is verified, because printed codes use it.`,
      slugHint: (path: string) =>
        `${path}. You can change it until TipMe has verified the organisation.`,
      ownerOnly: 'Only the owner can change the name, address and type.',
      save: 'Save profile',
    },
    // The owner's checklist while the organisation is pending (spec 2026-12-10).
    getReady: {
      title: 'Get ready to take gifts',
      lead: (organisation: string) =>
        `${organisation} takes gifts once TipMe has verified it. Here is where you are.`,
      steps: {
        created: 'Organisation created',
        categories: 'Your categories are ready',
        send: 'Send for verification',
        checking: 'TipMe is checking',
        verified: 'Verified',
        bank: GIVING_SETTLEMENT_COPY.getReady.bank,
      },
      categoriesLink: 'Review your categories',
      sendHint:
        'Add your details and documents below, then send them to TipMe.',
      moreHint:
        'TipMe needs a little more. Read its note below and send again.',
      checkingHint:
        'We have your details. You can keep setting up while TipMe checks them.',
      bankHint: GIVING_SETTLEMENT_COPY.getReady.bankHint,
      bankCheckingHint: GIVING_SETTLEMENT_COPY.getReady.bankCheckingHint,
      bankLink: GIVING_SETTLEMENT_COPY.getReady.bankLink,
      done: 'Done',
      next: 'Next',
      notYet: 'Not yet',
    },
    verification: {
      registeredName: 'Registered name',
      registeredNameHint: 'The name your organisation is registered under.',
      registrationNumber: 'Registration number (CAC)',
      registrationNumberHint: 'As it appears on your registration certificate.',
      contactPerson: 'Contact person',
      contactPersonHint: 'Who at your organisation TipMe can write to.',
      authorityNote: 'Note on authority (optional)',
      authorityNoteHint:
        'If the person sending this is not named on the certificate, say how they act for the organisation.',
      documentKinds: {
        registration_certificate: 'Registration certificate (CAC)',
        proof_of_authority: 'Proof of authority to receive funds',
        other: 'Other document',
      },
      documentsLegend: 'Documents',
      documentsHint: 'PDF, PNG or JPEG, 5 MB each.',
      chooseFile: 'Choose a file',
      replaceFile: 'Replace file',
      wrongType: 'Choose a PDF, PNG or JPEG file.',
      tooBig: 'Each file can be 5 MB at most.',
      caption: (name: string, size: string) => `${name} · ${size}`,
      captionSaved: (kind: string, size: string, date: string) =>
        `${kind} · ${size} · added ${date}`,
      uploading: 'Adding…',
      save: 'Save details',
      send: 'Send to TipMe',
      sending: 'Sending…',
      stillNeeded: (list: string) => `Still needed: ${list}.`,
      submittedTitle: 'TipMe is checking',
      submittedBody: (organisation: string, date: string) =>
        `You sent ${organisation}’s details on ${date}. TipMe will tell you here and by email when it has checked them.`,
      moreTitle: 'TipMe needs a little more',
      moreLead: 'Add what TipMe asks for, then send your details again.',
      verifiedNext:
        'Your giving page takes gifts. Print your codes so givers can find it.',
      codesLink: 'Go to your codes',
      ownerSends: 'Your organisation’s owner sends it for verification.',
      pendingTitle: 'Not verified yet',
      pendingBody: (organisation: string) =>
        `You can set ${organisation} up and preview its giving page now. Until TipMe has verified it, the page shows “${organisation} isn’t taking gifts yet.” to everyone, you included.`,
      verifiedTitle: 'Verified',
      verifiedBody: (organisation: string) =>
        `TipMe has verified ${organisation}. Its giving page shows the Verified badge.`,
      suspendedTitle: 'Paused by TipMe',
      suspendedBody: (organisation: string) =>
        `${organisation} can’t take gifts while TipMe has paused it. Contact TipMe.`,
    },
    categories: {
      more: 'More',
      moreLabel: (name: string) => `More for ${name}`,
      lead: 'Givers choose one of these on your giving page. Hidden ones stay set up but don’t show.',
      count: (shown: string) => `${shown} of 6 showing on Free.`,
      countPro: (shown: string) => `${shown} showing.`,
      branchLead: (branch: string) =>
        `The organisation’s categories show at ${branch} too. You can add categories that show only at ${branch}.`,
      hidden: 'Hidden',
      branchOnly: (branch: string) => `Only at ${branch}`,
      edit: 'Edit',
      editLabel: (name: string) => `Edit ${name}`,
      up: 'Up',
      down: 'Down',
      hide: 'Hide',
      show: 'Show',
      archive: 'Archive',
      archiveLabel: (name: string) => `Archive ${name}`,
      archiveConfirm: (name: string) =>
        `Archive ${name}? Givers stop seeing it. Its gifts stay in your records, and it can’t be brought back.`,
      remove: 'Delete',
      removeLabel: (name: string) => `Delete ${name}`,
      removeConfirm: (name: string) =>
        `Delete ${name}? This can’t be undone. A category with gifts can’t be deleted: archive it instead.`,
      confirm: 'Yes',
      archivedTitle: 'Archived',
      name: 'Name',
      slug: 'Address',
      slugHint: (path: string) => path,
      icon: 'Icon',
      where: 'Shows',
      everywhere: 'Everywhere',
      atBranch: (branch: string) => `Only at ${branch}`,
      save: 'Save category',
      addTitle: 'Add a category',
      add: 'Add category',
      added: (name: string) => `${name} added.`,
      archived: (name: string) => `${name} archived.`,
      removed: (name: string) => `${name} deleted.`,
      icons: {
        coins: 'Coins',
        gift: 'Gift',
        sparkles: 'Sparkles',
        building: 'Building',
        heart: 'Heart',
        dots: 'Dots',
        book: 'Book',
        users: 'People',
        home: 'Home',
        sun: 'Sun',
        star: 'Star',
        leaf: 'Leaf',
      },
    },
    branches: {
      proOnly:
        'Branches are part of Giving Pro. Each branch gets its own giving page, QR code and branch admins.',
      onLead:
        'Branches are on: givers choose a branch, and each branch has its own page and code.',
      offLead:
        'Branches are off: givers see one page for the whole organisation. Branches you add are kept.',
      turnOn: 'Turn branches on',
      turnOff: 'Turn branches off',
      empty: 'No branches yet.',
      closed: 'Closed',
      edit: 'Edit',
      editLabel: (name: string) => `Edit ${name}`,
      close: 'Close',
      closeLabel: (name: string) => `Close ${name}`,
      closeConfirm: (name: string) =>
        `Close ${name}? Its page and codes then lead to the organisation’s page. This can’t be undone.`,
      confirm: 'Yes, close it',
      name: 'Branch name',
      slug: 'Address',
      city: 'City',
      save: 'Save branch',
      addTitle: 'Add a branch',
      add: 'Add branch',
      added: (name: string) => `${name} added.`,
      closedDone: (name: string) => `${name} closed.`,
    },
    admins: {
      lead: 'The people who help run this organisation on TipMe. Each joins with their own account.',
      freeLimit:
        'Free has the owner and 1 admin. Giving Pro adds more admins, branch admins, and Finance and Viewer roles.',
      you: '(you)',
      atBranch: (branch: string) => `at ${branch}`,
      remove: 'Remove',
      removeLabel: (name: string) => `Remove ${name}`,
      removeConfirm: (name: string) =>
        `Remove ${name}? They lose access to this organisation at once.`,
      confirm: 'Yes, remove',
      removed: (name: string) => `${name} removed.`,
      // Task 14 fix 1: a seat a Giving Pro lapse suspended.
      paused: 'Paused: no access until Giving Pro is renewed.',
      invitationsTitle: 'Invitations',
      invitationByLink: 'By link',
      expires: (date: string) => `Open until ${date}`,
      withdraw: 'Withdraw',
      withdrawLabel: (who: string) => `Withdraw the invitation for ${who}`,
      withdrawn: 'Invitation withdrawn.',
      inviteTitle: 'Invite someone',
      role: 'Role',
      branch: 'Branch',
      how: 'How to invite them',
      byEmail: 'By email',
      byLink: 'By link',
      email: 'Their email',
      send: 'Send invitation',
      makeLink: 'Make invitation link',
      sent: (email: string) => `Invitation sent to ${email}.`,
      linkTitle: 'Share this link with them',
      linkBody: 'It works once, for 7 days, and it’s shown only now.',
      copy: 'Copy link',
      copied: 'Link copied.',
      roleHints: {
        hq_admin:
          'Everything but the plan, verification and the organisation’s name.',
        branch_admin: 'Only their branch’s categories and code.',
        finance: 'Gifts, reports and exports. Changes no setup.',
        viewer: 'Reads gifts and reports.',
      },
    },
    codes: {
      notVerified: (organisation: string) =>
        `Your codes can be printed once TipMe has verified ${organisation}, so no code goes up that leads nowhere.`,
      paused: (organisation: string) =>
        `TipMe has paused ${organisation}, so its codes can’t be printed right now.`,
      loading: 'Loading your codes',
      failed: 'Your codes didn’t load.',
      lead: 'Print these where people give. Each one opens your giving page at the right place, and never needs reprinting when you rename a category.',
      scanLine: 'Scan to give',
      orgLine: 'Choose what to give towards',
      download: (label: string) => `Download ${label} code`,
      print: (label: string) => `Print ${label} code`,
      printAll: 'Print every code',
      signLabel: (label: string, link: string) =>
        `Code for ${label}: QR code for ${link}`,
      printTitle: 'Print your codes',
      printLead: (organisation: string) =>
        `One code per printed page. Each one leads to ${organisation} on TipMe.`,
      format: 'Format',
      colour: 'Colour',
      black: 'Black',
      printButton: 'Print',
      back: 'Back',
      none: 'No codes to print.',
      formats: {
        sign: { name: 'Sign', size: 'Prints on A5' },
        tent: { name: 'Table tent', size: 'Prints on A6' },
      },
    },
    look: {
      lead: 'Your giving page wears one of TipMe’s finished styles. Free has Classic; Giving Pro unlocks the others.',
      style: 'Style',
      accent: 'Accent colour',
      accentDefault: 'The style’s own',
      pro: 'Giving Pro',
      proOnly: 'The other styles and accents are part of Giving Pro.',
      preview: 'Preview of your giving page',
      previewNote:
        'The top of your giving page as givers see it. Until TipMe has verified you, the public page shows it without your logo and cover.',
      save: 'Save look',
      waits: (organisation: string) =>
        `${organisation} isn’t taking gifts yet. Your giving page opens to givers once TipMe has verified it.`,
    },
    settings: {
      askName: 'Ask givers for their name',
      askNameHint:
        'Off by default. Givers may still leave it empty and give as a guest.',
      otherPurpose: 'Ask what an “Other” gift is for',
      otherPurposeHint: 'Givers who choose Other can add a short note.',
      quickPicks: 'Quick amounts',
      quickPicksHint: (minimum: string) =>
        `The three amounts givers can tap, in naira. Each is at least ${minimum}.`,
      quickPick: (n: string) => `Quick amount ${n}`,
      weekly: 'Weekly summary email',
      weeklyHint: 'An email each week about your giving. Part of Giving Pro.',
      save: 'Save settings',
    },
  },
  // Task 11: the organisation's dashboard (spec §6.5). Amounts arrive formatted (₦5,000). Successful
  // gifts only in totals. Paid out's words are GIVING_SETTLEMENT_COPY's. TODO(slice 4): refund wording.
  dashboard: {
    overviewTitle: 'Giving',
    period: 'Period',
    periods: {
      week: 'This week',
      month: 'This month',
      quarter: 'This quarter',
      custom: 'Custom',
    },
    from: 'From',
    to: 'To',
    show: 'Show',
    longRange:
      'Periods longer than 92 days are part of Giving Pro. Choose a shorter one.',
    loading: 'Loading your giving',
    loadFailed: 'Your giving didn’t load.',
    cards: {
      total: 'Total given',
      count: 'Number of gifts',
      average: 'Average gift',
    },
    countsOnly: 'Totals count confirmed gifts only.',
    noGifts: 'No confirmed gifts in this period yet.',
    trendTitle: 'Giving over the period',
    trendCaption: 'Confirmed gifts each day of the period',
    categoryTitle: 'By category',
    ringLabel: 'Share of giving by category',
    branchTitle: 'By branch',
    branchCaption: 'Confirmed gifts at each branch',
    howTitle: 'How people gave',
    sources: { qr: 'QR code', link: 'Link' },
    methods: { card: 'Card', bank_transfer: 'Bank transfer' },
    methodsPro: 'Card and bank transfer figures are part of Giving Pro.',
    giftCount: (count: number) => `${count} ${count === 1 ? 'gift' : 'gifts'}`,
    tally: (amount: string, count: number) =>
      `${amount} · ${count} ${count === 1 ? 'gift' : 'gifts'}`,
    share: (percent: string) => `${percent}%`,
    recentTitle: 'Recent gifts',
    recentEmpty: 'Confirmed gifts show here.',
    quickTitle: 'Quick actions',
    quick: {
      transactions: 'Transactions',
      audit: 'Audit log',
      categories: 'Categories',
      codes: 'My QR codes',
      branches: 'Branches',
      reports: 'Reports',
    },
    guest: 'Guest',
    status: {
      pending: 'Pending',
      successful: 'Successful',
      failed: 'Failed',
      refunded: 'Refunded',
    },
    back: 'Back to Giving',
    transactions: {
      title: 'Transactions',
      search: 'Search by reference',
      searchHint: 'All or part of a reference, like TMG-7K2Q.',
      category: 'Category',
      branch: 'Branch',
      status: 'Status',
      all: 'All',
      apply: 'Show gifts',
      clear: 'Clear filters',
      columns: {
        time: 'Time',
        reference: 'Reference',
        category: 'Category',
        branch: 'Branch',
        amount: 'Amount',
        status: 'Status',
        giver: 'Given by',
      },
      caption: 'Gifts, newest first',
      empty: 'No gifts match these filters.',
      none: 'No gifts yet. They show here as people give.',
      more: 'Show more',
      moreFailed: 'Those gifts didn’t load. Try again.',
      download: 'Download as CSV',
      preparing: 'Preparing your file…',
      downloaded:
        'Downloaded. Names appear only when the giver gave one, and emails only when the giver chose to share theirs.',
      downloadFailed: 'We couldn’t prepare the file. Please try again.',
    },
    gift: {
      title: 'Gift',
      loading: 'Loading the gift',
      notFound: 'We couldn’t find that gift.',
      backToTransactions: 'Back to transactions',
      amount: 'Amount',
      category: 'Category',
      branch: 'Branch',
      reference: 'Reference',
      status: 'Status',
      giver: 'Given by',
      method: 'Paid by',
      source: 'Came from',
      note: 'Note from the giver',
      purpose: 'What it is for',
      contact: 'Contact the giver shared',
      noContact: 'The giver didn’t share a contact.',
      timelineTitle: 'Timeline',
      received: 'Payment received',
      verified: 'Verified',
      verifiedPending: 'Not confirmed by our payment partner yet.',
      receivedPending: 'Not received yet.',
      failedStep: 'Gift not completed',
      startedAt: (time: string) => `Started ${time}. It didn’t go through.`,
      loadFailed: 'This gift didn’t load.',
      downloadReceipt: 'Download receipt',
    },
    receiptPage: {
      title: 'Gift receipt',
      print: 'Print or save as PDF',
      back: 'Back to the gift',
    },
    audit: {
      title: 'Audit log',
      lead: 'Who changed what on this organisation, and when.',
      empty: 'Nothing has changed yet.',
      more: 'Show more',
      moreFailed: 'Those changes didn’t load. Try again.',
      you: 'You',
      tipme: 'TipMe',
      someone: 'A TipMe user',
      actions: {
        'category.add': 'Added a category',
        'category.change': 'Changed a category',
        'category.archive': 'Archived a category',
        'category.delete': 'Deleted a category',
        'branch.add': 'Added a branch',
        'branch.change': 'Changed a branch',
        'branch.close': 'Closed a branch',
        'branches.on': 'Turned branches on',
        'branches.off': 'Turned branches off',
        'admin.invite': 'Invited an admin',
        'admin.join': 'An admin joined',
        'admin.remove': 'Removed an admin',
        'profile.change': 'Changed the profile',
        'verification.submit': 'Sent the verification',
        'verification.decided': 'Verification decided',
        'plan.change': 'Changed the plan',
        'export.csv': 'Downloaded gifts as CSV',
        'export.report': 'Downloaded a report',
        'look.change': 'Changed the look',
        'settings.change': 'Changed the giving page settings',
        ...GIVING_ROUTE_AUDIT_WORDS,
        ...GIVING_SETTLEMENT_AUDIT_WORDS,
      },
    },
    // Task 15 (spec §6.5): Giving Pro's reports, the page and the words inside the files.
    reports: {
      title: 'Reports',
      lead: 'Your giving as PDF or Excel, for your records and meetings. Confirmed gifts only.',
      branchLead: 'Your reports cover the branch you look after.',
      proOnly: 'PDF and Excel reports are part of Giving Pro.',
      proLink: 'See Giving Pro',
      noRole: 'Your role doesn’t include reports.',
      kinds: {
        summary: {
          title: 'Giving summary',
          hint: 'Totals, categories, branches, how people gave, and every confirmed gift.',
        },
        category: {
          title: 'Category report',
          hint: 'What was given to each category.',
        },
        branch: {
          title: 'Branch report',
          hint: 'What was given at each branch.',
        },
        settlement: {
          title: 'Settlement report',
          hint: 'What was given, the fees, what was paid out to your bank, what is still to come, and each withdrawal. For the owner, HQ admins and Finance.',
        },
      },
      branchesOff: 'Turn branches on to get the branch report.',
      pdf: 'Download PDF',
      xlsx: 'Download Excel',
      // The visible label first, so a spoken command matches what is on screen (WCAG 2.5.3).
      downloadLabel: (action: string, report: string) => `${action}, ${report}`,
      preparing: 'Preparing your report…',
      downloaded:
        'Downloaded. Names appear only when the giver gave one. Emails appear only in the Excel summary, and only when the giver chose to share theirs.',
      // A role without export (a Viewer): no giver contact in any report.
      downloadedNoContact:
        'Downloaded. Names appear only when the giver gave one. Reports for your role carry no giver contact.',
      failed: 'We couldn’t prepare the report. Please try again.',
      tooLong: 'Choose a period of up to three years.',
      file: {
        organisation: 'Organisation',
        branch: 'Branch',
        period: 'Period',
        made: 'Made',
        periodWords: (from: string, to: string) => `${from} to ${to}`,
        madeWords: (when: string) => `${when}, Lagos time`,
        total: 'Total given',
        count: 'Number of gifts',
        average: 'Average gift',
        confirmedOnly: 'Confirmed gifts only. Times are Lagos time.',
        footer: 'Made with TipMe Giving',
        limited: (count: string) =>
          `Only the newest ${count} gifts are listed. Choose a shorter period to list the rest.`,
        page: (page: number, of: number) => `Page ${page} of ${of}`,
        none: 'No confirmed gifts in this period.',
        sheets: {
          summary: 'Summary',
          category: 'By category',
          branch: 'By branch',
          how: 'How people gave',
          transactions: 'Transactions',
          withdrawals: 'Withdrawals',
        },
        // The settlement report's lines (the Settlement view's words, for the period).
        settlement: {
          given: 'Given',
          giftFees: 'Gift fees',
          withdrawalFees: 'Withdrawal fees',
          paidOut: 'Paid out',
          pendingTitle: 'Pending',
          opening: 'Start of the period',
          closing: 'End of the period',
          held: 'Waiting for release',
          inAccount: 'In your organisation’s account',
          inWithdrawal: 'On its way to your bank',
          note: 'Given is confirmed gifts, with their fee. Paid out is what reached your bank in the period. Given, less the fees, is Paid out plus the change in Pending between the start and the end of the period. A withdrawal that fails gives its fee back, so Withdrawal fees can be less than zero. Withdrawals are listed when they were asked for, paid or failed in the period. Times are Lagos time.',
          none: 'No withdrawals asked for in this period.',
          limited: (count: string) =>
            `Only the first ${count} withdrawals are listed. Choose a shorter period to list the rest.`,
          status: {
            on_the_way: 'On its way',
            paid: 'Paid',
            part_paid: 'Part paid',
            failed: 'Didn’t go through',
          },
        },
        columns: {
          asked: 'Asked (Lagos)',
          paid: 'Paid (Lagos)',
          fee: 'Fee',
          status: 'Status',
          what: 'What',
          value: 'Value',
          category: 'Category',
          branch: 'Branch',
          way: 'Way',
          gifts: 'Gifts',
          amount: 'Amount',
          share: 'Share',
          time: 'Time (Lagos)',
          reference: 'Reference',
          how: 'How they gave',
          name: 'Name',
          contact: 'Contact',
        },
      },
    },
  },
  // The API's answers to an organisation's admins (Task 3).
  errors: {
    organisationNotFound: 'That organisation does not exist.',
    slugTaken: 'That address is taken. Try another.',
    slugReserved: 'That address is kept for TipMe. Try another.',
    slugLocked:
      'The address can’t change once the organisation is verified, because printed codes use it.',
    nameLocked:
      'Your organisation’s name was checked by TipMe. To change it, contact TipMe.',
    typeLocked:
      'Your organisation’s type was checked by TipMe. To change it, contact TipMe.',
    quickPickTooSmall: (minimum: string) =>
      `Each quick amount must be at least ${minimum}.`,
    // Task 4: admins and invitations.
    adminLimit:
      'Your organisation has all the admins its plan allows. Remove one, or withdraw an invitation, first.',
    proRequired: 'This is part of Giving Pro.',
    organisationSuspended:
      'TipMe has paused this organisation, so its admins and categories can’t change for now. Contact TipMe.',
    ownerRequired:
      'The owner can’t be removed: every organisation keeps its owner.',
    // Task 5: verification (spec §6.2). The last three are what TipMe staff read in ops.
    documentsMissing:
      'Add every document asked for before you send your verification.',
    documentLimit:
      'This verification has as many documents as it can take. Contact TipMe if you need to send more.',
    documentNotFound: 'That document does not exist.',
    verificationClosed:
      'Your verification can’t change now: TipMe is checking it, or has already verified your organisation.',
    notWaiting: 'This organisation isn’t waiting for a decision.',
    // One code for staff's pause and restore and for buying Giving Pro (G-R39), so neutral words.
    notVerified:
      'TipMe hasn’t verified this organisation yet, so it can’t do this.',
    categoryLimit:
      'Free keeps up to 6 categories showing. Hide or archive one first, or upgrade to Giving Pro.',
    categoryHasGifts:
      'This category has gifts, so it can’t be deleted. Archive it instead.',
    categoryNotFound: 'That category does not exist.',
    branchNotFound: 'That branch does not exist.',
    // Task 13: no Giving Pro price is set yet (O3).
    proNotForSale: 'Giving Pro isn’t on sale yet.',
    // Task 18: starting a gift.
    notTakingGifts: 'This organisation isn’t taking gifts yet.',
    amountTooSmall: (minimum: string) => `The smallest gift is ${minimum}.`,
    amountTooLarge:
      'That gift is more than this organisation can take at once.',
    collectionNotChosen:
      'Giving online isn’t open here yet. No money was taken. Please try again later.',
    // Task 19: who pays the fee changed since the summary (a fee waiver); nothing was taken. The
    // summary shows the new total with it.
    totalChanged:
      'The total for this gift changed. No money was taken. Check the new total, then give again.',
  },
} as const;

/** Document previews, on the owner's setup page and in ops (spec 2026-12-10 document previews). */
export const DOCUMENT_PREVIEW_COPY = {
  previewOf: (kind: string) => `${kind}, preview`,
  openFullSize: 'Open full size',
  openFullSizeOf: (kind: string) => `Open full size: ${kind}`,
  pdfCard: 'PDF',
  noViewer: 'This browser can’t show a PDF here. Open it full size to read it.',
  loading: (kind: string) => `Loading ${kind}…`,
  failed: 'Couldn’t show this document.',
  tryAgain: 'Try again',
} as const;

/** Staff: Reveal details on a Giving verification in ops. */
export const OPS_GIVING_DETAILS_COPY = {
  reveal: 'Reveal details',
  field: 'Why do you need these details?',
  submit: 'Reveal',
  hint: 'Shows the full contact, the contact person, the note on authority and the documents. Recorded in the audit log with your name, the time and your reason; each document opened is its own entry.',
  shown: 'Shown because you gave a reason. Each is in the audit log.',
  needsPermission: 'Hidden. Revealing it needs the private details permission.',
  verificationHidden:
    'The contact person, the note on authority and the documents show when you reveal details.',
  contactPerson: 'Contact person',
  authorityNote: 'Note on authority',
  documents: 'Documents',
  noDocuments: 'No documents sent.',
} as const;

/**
 * Referral notices (spec 2026-12-10 referral-notifications): the kinds, how a referred person is
 * named, and the words. They follow the referral word rules in the plan's Global Constraints.
 * An ordinary referrer is never shown a name ("Someone"); a BRM sees a handle or business name
 * only; nobody sees amounts, emails or flags.
 */
export const REFERRAL_NOTIFICATION_KINDS = [
  'referral_brm_made',
  'referral_brm_ended',
  'referral_signed_up',
  'referral_page_live',
  'referral_first_tip',
  'referral_qualified',
] as const;
export type ReferralNotificationKind =
  (typeof REFERRAL_NOTIFICATION_KINDS)[number];

/** `@handle` for a person, the business name as it is, null when there is no name yet. */
export function referralWho(
  name: string | null,
  kind: 'person' | 'business',
): string | null {
  if (name === null) return null;
  return kind === 'person' ? `@${name}` : name;
}

export const REFERRAL_NOTICE_COPY = {
  seeReferrals: 'See your referrals',
  summaryPref: 'Email me a daily referral summary',
  brmMadeTitle: 'You’re now a TipMe Business Relationship Manager',
  brmMadeBody: (startsWords: string | null) =>
    `${startsWords ? `From ${startsWords}, everyone` : 'Everyone'} you bring in with your link shows on your Referrals page.`,
  brmEndedTitle: (ended: boolean, endsWords: string) =>
    ended ? 'Your BRM role has ended' : `Your BRM role ends on ${endsWords}`,
  brmEndedBody:
    'Your link still works, and your Referrals page still shows your counts.',
  signedUpTitle: 'Someone signed up with your link',
  signedUpBody: 'They’re on your Referrals page.',
  pageLiveTitle: (who: string | null) =>
    `${who ?? 'Someone you referred'} is live on TipMe`,
  pageLiveBody: 'Their page is live.',
  // First tip (owner, 18 Dec 2026): never an amount.
  firstTipTitle: (who: string | null) =>
    `${who ?? 'Someone you referred'} got their first tip`,
  firstTipBody: 'They got their first tip.',
  qualifiedTitle: (who: string | null) =>
    `${who ?? 'Someone you referred'} reached qualified`,
  qualifiedBody: 'They reached the qualified stage.',
  noName: 'Someone (no username yet)',
} as const;

/**
 * Fee waivers (spec 2026-11-23 §6, §7; W13, ruling R22): the in-app notices an account gets when TipMe
 * starts or stops paying one of its fees. An account waiver is told when it starts and when TipMe
 * stops paying that fee; a kind-wide waiver's start is told to nobody, and its end to each account
 * that used its cover. An ended notice names the fee that ended, so it is never false while TipMe
 * still pays the other one. `until` is put in already worded by `untilWords` ("until 31 Jan": the
 * last Lagos day covered). Never the payment partner's name.
 */
export const FEE_WAIVER_NOTICE_COPY = {
  startedTitle: 'TipMe is covering your fees',
  /** A business's notice names it: its owners may have pages of their own. */
  startedTitleFor: (business: string) => `TipMe is covering ${business}’s fees`,
  started: (fee: 'tip' | 'withdrawal', until: string | null) =>
    `${fee === 'tip' ? 'TipMe is covering the fee on your tips' : 'TipMe is covering your withdrawal fees'}${until === null ? '' : ` ${until}`}`,
  endedTitle: (fee: 'tip' | 'withdrawal') =>
    fee === 'tip'
      ? 'Your tip fee cover has ended'
      : 'Your withdrawal fee cover has ended',
  endedTitleFor: (business: string, fee: 'tip' | 'withdrawal') =>
    `${business}’s ${fee === 'tip' ? 'tip' : 'withdrawal'} fee cover has ended`,
  ended: (fee: 'tip' | 'withdrawal') =>
    fee === 'tip'
      ? 'TipMe has stopped covering the fee on your tips. The normal tip fee applies from now.'
      : 'TipMe has stopped covering your withdrawal fees. The normal withdrawal fees apply from now.',
} as const;

/**
 * Fee waivers (spec 2026-11-23 §7, W17): what a recipient reads while TipMe pays a fee. The
 * dashboard line is said only while a new tip would be waived; the tip's own line is past tense,
 * from what its quote recorded. `until` comes in worded by `untilWords` ("until 31 Jan"). Never the
 * payment partner's name.
 */
export const FEE_WAIVER_RECIPIENT_COPY = {
  /** The started notice's words, so the notice and the dashboard never drift apart. */
  tipsCovered: (until: string | null) =>
    FEE_WAIVER_NOTICE_COPY.started('tip', until),
  tipCovered: 'TipMe covered the fee on this tip.',
  /** A business's Money section, while TipMe pays its transfer fee; the amount follows. */
  businessTransferFree: 'Transfer fee: Free.',
  businessReceives: 'The business receives',
} as const;

/**
 * Who pays the fees, for staff (spec 2026-11-23 §6): the grid on Fees, its change dialog, the
 * Waivers list and the per-account control. Dates come in already worded by `untilWords` ("until 31
 * Jan"), amounts already formatted (₦12,350). These words reach components the provider-name rule
 * covers, so they say "the payment partner", never its name.
 */
export const FEE_WAIVER_STAFF_COPY = {
  title: 'Who pays the fees',
  hint: 'Today’s rules apply until staff set a waiver. A change applies to new tips and withdrawals only: a price already shown keeps its terms.',
  kinds: {
    individual: 'Individuals',
    business: 'Businesses',
    giving: 'Giving',
  },
  /** Giving isn't built: its rules are stored, and nothing reads them yet. */
  notLive: '(not live)',
  fees: { tip: 'Tip fee', withdrawal: 'Withdrawal fee' },
  monthCost: 'Cost so far this month',
  accountPays: 'Account pays',
  tipmePays: (until: string | null) =>
    until === null ? 'TipMe pays' : `TipMe pays · ${until}`,
  /** Businesses have no tip fee (spec §2). */
  noFee: '—',
  incomeGivenUp: 'Fee income given up',
  cashPaid: 'Cash paid by TipMe',
  paused: 'Paused (low balance)',
  pausedTitle: 'Tip fee waivers paused',
  pausedBody:
    'TipMe’s balance at the payment partner is low, so new tips are priced normally until it recovers. Tips already priced keep their terms. Fund the balance before approving a kind-wide tip waiver.',
  /** A grid cell's change set to start later: "From 1 Dec: TipMe pays · until 12 Dec". */
  upcomingChange: (from: string, words: string) =>
    `${from.charAt(0).toUpperCase()}${from.slice(1)}: ${words}`,
  seeAll: 'See every waiver',
  change: 'Change…',
  waiting: (count: number) =>
    count === 1
      ? 'A change is waiting in Approvals. Who pays hasn’t changed yet.'
      : `${count} changes are waiting in Approvals. Who pays hasn’t changed yet.`,

  // The change dialog (kind-wide).
  dialogTitle: 'Change who pays',
  forLabel: 'Who it’s for',
  feeLabel: 'Fee',
  businessTipNote:
    'Businesses have no tip fee: their staff’s own pages carry it.',
  payerLegend: 'Who pays',
  tipmePaysChoice: 'TipMe pays',
  tipmePaysHint:
    'The account keeps the whole tip, or pays no withdrawal fee. TipMe pays the partner’s fee itself.',
  normalChoice: 'Normal rules',
  normalHint: 'Today’s fees. Choosing this ends a waiver.',
  startLabel: 'First day (optional)',
  startHint: 'Lagos time. Leave it empty to start once approved.',
  endLabel: 'Last day (optional)',
  endHint:
    'The last day this applies, Lagos time. Leave it empty for no end. Up to 24 months ahead.',
  reasonLabel: 'Reason',
  reasonHint: 'Recorded in the audit log with your name and the time.',
  submit: 'Ask for approval',
  cancel: 'Cancel',
  monthlyCostTitle: 'What it would cost',
  confirmCost: (amount: string) =>
    `TipMe would pay about ${amount} a month, from the last 30 days’ fees. Tick the box to confirm it.`,
  estimateMoved: (amount: string) =>
    `The estimate changed to ${amount} since you opened this. Check it and confirm again.`,
  confirmBox: (amount: string) =>
    `I confirm TipMe pays about ${amount} a month`,
  confirmMissing: 'Tick the box to confirm the cost.',
  reasonShort: 'Please write a reason of at least 10 characters.',
  endBeforeStart: 'The last day can’t be before the first day.',
  endPast: 'The last day can’t be in the past.',
  startPast: 'The first day can’t be in the past.',
  outOfBounds:
    'Check the dates: the last day must be after the first, and within 24 months.',
  done: 'Who pays has changed, for new tips and withdrawals.',
  meanwhile: 'Who pays stays the same until then.',

  // The Waivers list.
  listTitle: 'Fee waivers',
  listHint:
    'Every rule in force or upcoming: who it is for, when it ends, who set and approved it, and what it has cost so far. Rows are never edited: a change is a new row.',
  backToFees: '← Fees',
  inForce: 'In force',
  upcoming: 'Upcoming',
  noneInForce: 'No waivers in force',
  noneUpcoming: 'Nothing upcoming',
  noneUpcomingBody: 'No change is set to start later.',
  columns: {
    who: 'For',
    fee: 'Fee',
    payer: 'Who pays',
    starts: 'Starts',
    ends: 'Ends',
    setBy: 'Set by',
    approvedBy: 'Approved by',
    cost: 'Cost so far',
    reason: 'Reason',
  },
  allOf: {
    individual: 'All individuals',
    business: 'All businesses',
    giving: 'All Giving accounts',
  },
  unknownAccount: 'An account no longer found',
  noEnd: 'No end date',
  /** An account's own `account` row: it keeps the normal rules while its kind is waived. */
  optedOut: 'Normal rules (opted out)',
  /** A row that only ends a waiver: an account's `inherit`, a kind-wide `account`. */
  endsWaiver: 'Ends the waiver',
  carriedOver: 'Carried over from the switch',
  alone: 'Alone (no second person)',

  // The per-account control.
  followGlobalNow: (now: string) => `Follows the global setting (now: ${now})`,
  normalOwn: 'Normal rules, whatever the global setting',
  accountChoices: {
    inherit: 'Follow the global setting',
    tipme: 'TipMe pays',
    account: 'Normal rules',
  },
  accountHints: {
    inherit: 'Whatever is set for all accounts of this kind on Fees.',
    tipme: 'TipMe pays this fee for this account.',
    account: 'Today’s fees, even while its kind is waived.',
  },
  changeFee: (fee: 'tip' | 'withdrawal') =>
    `Change the ${fee === 'tip' ? 'tip' : 'withdrawal'} fee…`,
  thisMonth: 'This month',
  sameSetting: 'Choose a setting different from the one in use now.',
} as const;
