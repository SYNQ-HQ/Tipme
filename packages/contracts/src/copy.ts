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
    // Task 18: starting the gift. Nothing is taken until our payment partner's page is paid.
    giving: 'Opening our payment partner…',
    giveFailedTitle: 'Your gift hasn’t started',
    giveNetwork:
      'We couldn’t reach TipMe. Check your connection, then try again. No money was taken.',
    giveRateLimited:
      'Too many tries from this device. Wait a minute, then try again.',
    giveOther:
      'Something went wrong, and no money was taken. Please try again.',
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
  // Task 10: the organisation's setup screens in the dashboard (spec §6.2–§6.4, §9a). Neutral about
  // verification (ruling G-R38): the screens say where it stands, never how it will happen.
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
    verification: {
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
      upLabel: (name: string) => `Move ${name} up`,
      down: 'Down',
      downLabel: (name: string) => `Move ${name} down`,
      hide: 'Hide',
      hideLabel: (name: string) => `Hide ${name}`,
      show: 'Show',
      showLabel: (name: string) => `Show ${name}`,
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
  // gifts only in totals. TODO(O1): no Paid out card, step or refund wording until O1 is decided.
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
      },
    },
    // Task 15 (spec §6.5): Giving Pro's reports, the page and the words inside the files.
    // TODO(O1): the settlement report joins these once O1 decides how organisations are paid.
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
        },
        columns: {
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
  },
} as const;
