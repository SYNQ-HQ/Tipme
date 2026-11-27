/*
 * Client-safe copy, exported on its own as `@tipme/contracts/copy`: no imports at all, so a public
 * page can use these words without shipping the contracts barrel (its zod schemas). The barrel
 * re-exports them too. apps/web/test/contracts-client-imports.test.mjs keeps both true.
 */

/**
 * The words a recipient and their supporters read about You collect: spec §10, word for word
 * (apps/web/test/collect-copy.test.mjs reads the spec's table against these). Never the partner's
 * name, and nothing that implies a wallet, a licence or a bank. The amounts and dates are put in
 * already formatted (₦50,000; 21 December).
 */
export const COLLECT_COPY = {
  dashboardNoBank:
    'You can take tips now. Add your bank details when you want to withdraw.',
  balanceNote: 'Kept for you until you add your bank details.',
  withdrawNoBank: 'Add bank details to withdraw',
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
  verified: 'You’re all set. Your tips are on their way to you.',
  onItsWay: 'On its way to you',
  reminder: (amount: string) =>
    `You have ${amount} in tips waiting. Add your bank details to withdraw it.`,
  reminderLast: (date: string) =>
    `Add your bank details by ${date}, or your page will pause new tips.`,
  pausedRecipient:
    'Your page has paused tips. Add your bank details to start taking tips again.',
  pausedSupporter: (name: string) =>
    `${name} can’t take tips right now. Please try again later.`,
  receipt: (name: string) => `Paid to TipMe for ${name}`,
  firstWithdrawalCap: (amount: string) =>
    `New accounts can withdraw up to ${amount} the first time.`,
  disputeHold: (amount: string) =>
    `A payment to you is being questioned. We’ve held ${amount} until it’s settled.`,
} as const;

/**
 * The recipient's words for what TipMe holds for them (spec §10; RM7 adds `refundHeld`). User
 * copy: never names the payment partner.
 */
export const COLLECT_HELD_WORDS = {
  kept: 'Kept for you until you add your bank details',
  onItsWay: 'On its way to you',
  refundHeld: 'Held while a refund is settled',
} as const;

/**
 * Home's note under the balance (owner, 22 Nov 2026, R5-M2): refund-held money is not in "Your
 * balance", so it is said on its own, below it, only while there is some. The amount is put in
 * already formatted (₦3,000).
 */
export const COLLECT_HELD_NOTE = {
  refundHeld: (amount: string) =>
    `${amount} is held while a refund is settled.`,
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
  newAccountDelay: (hours: string) =>
    `New accounts’ tips arrive ${hours} after they’re received.`,
} as const;

/**
 * The in-app notice after support changes a recipient's verified name (Task 15 fix round 1, I3):
 * their tips wait until our payment partner checks the new name with their bank details again.
 */
export const COLLECT_NAME_RECHECK_NOTICE = {
  title: 'Add your bank details again',
  body: 'Your verified name was changed. Add your bank details again so our payment partner can check the new name and send your tips.',
  /** Above the bank form on Withdraw and Get paid while they add it again (fix round 2). */
  formLine:
    'Your name was updated. Add your bank details again so we can check it.',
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
  bankTitle: 'Bank details needed',
  bank: 'Add your bank details again to withdraw all of your balance.',
  bankLink: 'Go to Get paid',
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
 * The same notices on a business's Money section (Task 9 fix round 1), in the business's words.
 * Never a provider's name, never the payment partner's.
 */
export const BUSINESS_SPLIT_COPY = {
  partialTitle: 'Some of the business’s balance is on hold',
  partial:
    'Some of the business’s balance can’t be withdrawn right now. Try again later.',
  bankTitle: 'Bank details needed',
  bank: 'Add the business’s bank details again to withdraw all of its balance.',
  bankLink: 'Add bank details again',
  heldTitle: 'Some tips can’t be paid out yet',
  held: 'Some of the business’s tips were paid in a way TipMe can’t pay out from yet. They’re safe, and stay in the business’s balance until withdrawals open.',
} as const;

/**
 * The words a giver and an organisation read in TipMe Giving (plan 2026-11-26-tipme-giving-phase1,
 * Global Constraints; spec §6.1 fixes the exact strings). Never the payment provider's name (always
 * "our payment partner"), and nothing implying a wallet, a licence, regulation, approval, insurance
 * or protection. packages/contracts/test/giving-copy.test.mjs checks both.
 */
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
    feeLine: 'Fee',
    totalLine: 'Total',
    giveNotOpen: 'Paying online opens here soon.',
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
    notVerified: 'Only a verified organisation can be paused or restored.',
    categoryLimit:
      'Free keeps up to 6 categories showing. Hide or archive one first, or upgrade to Giving Pro.',
    categoryHasGifts:
      'This category has gifts, so it can’t be deleted. Archive it instead.',
    categoryNotFound: 'That category does not exist.',
    branchNotFound: 'That branch does not exist.',
  },
} as const;
