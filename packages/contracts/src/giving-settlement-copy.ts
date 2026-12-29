/*
 * Slice 3's home for Giving list values and words (Giving phase 2 foundation). Slice 3 adds its
 * values here and nowhere else, so the shared lists (`SERIOUS_ACTIONS`, `GIVING_AUDIT_ACTIONS`,
 * `GIVING_NOTIFICATION_KINDS`, `ISSUE_KINDS`) are never edited by two slices. No zod: this file is
 * re-exported from copy.ts, which client pages import on its own.
 *
 * Each record is typed against its list, so a value added without its words or permission fails
 * typecheck.
 */
import type { OpsPermission } from './ops-catalogue.js';

// Slice 3's serious actions.
export const GIVING_SETTLEMENT_SERIOUS_ACTIONS = [
  'giving_bank_name.approve',
  'giving_fees.change',
  'giving_fee.set',
  'giving_limits.change',
] as const;
export const GIVING_SETTLEMENT_SERIOUS_ACTION_WORDS = {
  'giving_bank_name.approve':
    'Approve an organisation’s bank account for its bank-name check',
  'giving_fees.change': 'Change the Giving fee rates',
  'giving_fee.set': 'Set or clear one organisation’s Giving fee',
  'giving_limits.change': 'Change the Giving limits and release wait',
} as const satisfies Record<
  (typeof GIVING_SETTLEMENT_SERIOUS_ACTIONS)[number],
  string
>;
export const GIVING_SETTLEMENT_SERIOUS_ACTION_PERMISSIONS = {
  'giving_bank_name.approve': 'bank_names.review',
  'giving_fees.change': 'giving.fees',
  'giving_fee.set': 'giving.fees',
  'giving_limits.change': 'giving.fees',
} as const satisfies Record<
  (typeof GIVING_SETTLEMENT_SERIOUS_ACTIONS)[number],
  OpsPermission
>;

// Audit actions for an organisation's trail, with the words staff and admins read.
export const GIVING_SETTLEMENT_AUDIT_ACTIONS = [
  'giving.bank_saved',
  'giving.bank_review_decided',
  'giving.withdrawal_requested',
  'giving.may_withdraw_changed',
] as const;
export const GIVING_SETTLEMENT_AUDIT_WORDS = {
  'giving.bank_saved': 'Saved the organisation’s bank account',
  'giving.bank_review_decided': 'A bank name check was decided',
  'giving.withdrawal_requested': 'Asked to withdraw',
  'giving.may_withdraw_changed': 'Changed who may withdraw',
} as const satisfies Record<
  (typeof GIVING_SETTLEMENT_AUDIT_ACTIONS)[number],
  string
>;

// Notification kinds (these join the notifications table's kind check).
export const GIVING_SETTLEMENT_NOTIFICATION_KINDS = [
  'giving_withdrawal_paid',
  'giving_withdrawal_failed',
  'giving_bank_approved',
  'giving_bank_refused',
] as const;

// Ops issue kinds (their severities live in the database package).
export const GIVING_SETTLEMENT_ISSUE_KINDS = ['giving_bank_name'] as const;
// The inbox label for each issue kind above. issue-labels.ts spreads this into
// ISSUE_KIND_LABELS; a kind without a label fails typecheck. Plain words only: no names, messages or numbers.
export const GIVING_SETTLEMENT_ISSUE_LABELS = {
  giving_bank_name: 'An organisation’s bank name needs a check',
} as const satisfies Record<
  (typeof GIVING_SETTLEMENT_ISSUE_KINDS)[number],
  string
>;

// Slice 3's Giving report kind: the Pro settlement report (owner, HQ admin and Finance only).
export const GIVING_SETTLEMENT_REPORT_KINDS = ['settlement'] as const;

// Slice 3's other words. Covered by giving-copy.test.mjs's ban, and none says "safe" or "protected".
export const GIVING_SETTLEMENT_COPY = {
  // The Giving page's link to the Settlement view, next to Plan (owner, HQ admin, Finance, branch admins).
  nav: 'Settlement',
  navLead:
    'What was given, the fees, what was paid out to your bank and what is still to come.',
  navLink: 'Open Settlement',
  // The Settlement view (spec §11). "Paid out" here is money paid to the organisation's bank (call
  // S18). Amounts arrive from the API; the web never adds a fee up.
  settlement: {
    title: 'Settlement',
    lead: 'All time, from your first gift. Given less fees is what was paid out to your bank and what is still to come.',
    branchLead:
      'Your branch’s gifts and their fees, all time. Payouts to the bank are for the owner, HQ admins and Finance.',
    loading: 'Loading Settlement',
    loadFailed: 'Settlement didn’t load.',
    notAllowed:
      'Settlement is for the owner, HQ admins, Finance and branch admins.',
    totalsTitle: 'Totals',
    rows: {
      given: 'Given',
      fees: 'Fees',
      giftFees: 'Gift fees',
      withdrawalFees: 'Withdrawal fees',
      paidOut: 'Paid out',
      paidOutHint: 'Paid to your bank',
      pending: 'Pending',
      held: 'Waiting for release',
      heldHint: 'Gifts on You collect, waiting out their release time',
      inAccount: 'In your organisation’s account',
      inWithdrawal: 'On its way to your bank',
      inWithdrawalHint: 'Its withdrawal fee is in Withdrawal fees',
    },
    differencesTitle: 'A difference we’re checking',
    differences:
      'We’re checking a difference between our records. We’ll tell you when it’s sorted.',
    withdraw: 'Withdraw',
  },
  // The organisation's withdrawals, newest first.
  withdrawals: {
    title: 'Withdrawals',
    empty: 'No withdrawals yet.',
    loadFailed: 'The withdrawals didn’t load.',
    more: 'Show more',
    columns: {
      reference: 'Reference',
      date: 'Date',
      amount: 'Amount',
      fee: 'Fee',
      status: 'Status',
    },
    part: (n: string) => `Part ${n}`,
    status: {
      on_the_way: 'On its way',
      paid: 'Paid',
      part_paid: 'Part paid, part back in your balance',
      failed: 'Didn’t go through, back in your balance',
    },
    partStatus: {
      requested: 'On its way',
      processing: 'On its way',
      paid: 'Paid',
      failed: 'Didn’t go through, back in your balance',
    },
  },
  // The withdraw sheet, after a person's and a business's withdraw flow. The amounts arrive
  // formatted ("₦50"), from the quote.
  withdraw: {
    title: 'Withdraw to your bank',
    close: 'Close',
    loading: 'Checking what can be withdrawn',
    amountLabel: 'Amount (NGN)',
    amountMissing: 'Enter an amount, like 1000 or 1,000.50.',
    everything: 'Everything',
    feeLine: (fee: string) => `Fee ${fee}`,
    tipmePays: (fee: string) => `Fee ₦0. TipMe pays the ${fee} withdrawal fee.`,
    tipmePaysNoFee: 'Fee ₦0. TipMe pays the withdrawal fee.',
    reaches: (amount: string) => `Reaches your bank ${amount}`,
    limits:
      'An organisation’s first withdrawal and each day’s withdrawals have a limit. The amount you can withdraw now already keeps to them.',
    cannotCancel: 'Once sent, a withdrawal can’t be cancelled.',
    continue: 'Continue',
    sending: 'Sending…',
    codeSent: (amount: string) =>
      `We’ve sent a code to your email. Enter it to withdraw ${amount}.`,
    codeTitle: 'Check your email',
    codeLabel: '6-digit code',
    codeShort: 'Enter the 6-digit code from your email.',
    sendNewCode: 'Send a new code',
    newCode: 'We’ve sent a new code.',
    back: 'Change the amount',
    confirm: (amount: string) => `Withdraw ${amount}`,
    withdrawing: 'Withdrawing…',
    doneTitle: 'Withdrawal requested',
    done: (amount: string, account: string) =>
      `${amount} is on its way to ${account}.`,
    doneParts: (n: string) =>
      `It may arrive as ${n} payments. Each shows in Withdrawals.`,
    doneClose: 'Done',
    refusedTitle: 'You can’t withdraw for this organisation',
    notSent: 'Not sent',
    inReview: 'A withdrawal is being checked by our payment partner.',
    // What the sheet says before anything can be asked for, by the quote's state.
    states: {
      readyTitle: 'Ready to withdraw',
      ready: (amount: string, account: string) =>
        `You can withdraw ${amount} to ${account}.`,
      nothingTitle: 'Nothing to withdraw right now',
      nothing: 'Your organisation has nothing it can withdraw yet.',
      belowFee: (amount: string, fee: string) =>
        `Your organisation’s ${amount} isn’t more than the ${fee} withdrawal fee, so it stays in your balance for now.`,
      noBankTitle: 'Add your organisation’s bank account',
      noBank:
        'Add your organisation’s bank account first. Withdrawals go to it.',
      bankCheckTitle: 'Your bank account is being checked',
      bankCheck:
        'Withdrawals start once your organisation’s bank account is checked.',
      setUpTitle: 'Your account is still being set up',
      setUp:
        'Our payment partner hasn’t finished setting up your organisation’s account yet. Withdrawals start once it has.',
      pausedTitle: 'Withdrawals are paused',
      paused: 'Withdrawals are paused for now. Please try again later.',
      pausedReview:
        'Withdrawals are paused while TipMe checks something. Questions: support@usetipme.xyz',
      unavailableTitle: 'We can’t check the balance',
      unavailable:
        'We can’t check your organisation’s balance with our payment partner right now. Try again in a few minutes.',
    },
    // A refusal, by its code. `firstCap` and `dailyLimit` carry the limit the API gave.
    firstCap: (amount: string) =>
      `Your organisation’s first withdrawal can be up to ${amount}. Choose a smaller amount.`,
    dailyLimit: (amount: string) =>
      `Your organisation can withdraw up to ${amount} a day. Choose a smaller amount, or try again tomorrow.`,
    refusals: {
      GIVING_WITHDRAW_NOT_ALLOWED:
        'Only the owner, and HQ admins the owner allows, can withdraw.',
      GIVING_BANK_NEEDED: 'Add your organisation’s bank account first.',
      WITHDRAWAL_FIRST_CAP:
        'That’s more than your organisation’s first withdrawal can be. Choose a smaller amount.',
      WITHDRAWAL_DAILY_LIMIT:
        'That’s more than your organisation can withdraw today. Choose a smaller amount, or try again tomorrow.',
      INSUFFICIENT_BALANCE:
        'That’s more than your organisation can withdraw now.',
      WITHDRAWAL_TOO_SMALL: 'That amount is below the smallest withdrawal.',
      WITHDRAWAL_BELOW_FEE:
        'That amount isn’t more than the withdrawal fee, so nothing would reach your bank.',
      WITHDRAWAL_FEE_CHANGED:
        'The withdrawal fee changed since this was shown. Check the new fee and try again.',
      WITHDRAWALS_PAUSED: 'Withdrawals are paused for now.',
      WITHDRAWALS_SWITCHED_OFF: 'Withdrawals are paused for now.',
      PAYOUT_DESTINATION_NEEDED:
        'Your organisation’s bank account isn’t ready for withdrawals yet.',
      PAYOUT_SETUP_NEEDED:
        'Your organisation’s account is still being set up. Withdrawals start once it is.',
      PAYOUT_PROVIDER_UNAVAILABLE:
        'We can’t reach our payment partner just now. Try again in a few minutes.',
      CODE_INVALID:
        'That code isn’t right or has expired. Check it, or ask for a new one.',
      CODE_EXPIRED: 'That code has expired. Send a new one.',
      SIGN_IN_LOCKED: 'Too many wrong codes. Wait 15 minutes and try again.',
      TOO_MANY_CODES: 'Too many codes asked for. Wait a while and try again.',
      EMAIL_VERIFICATION_REQUIRED:
        'Confirm your email first: we send a code there before a withdrawal.',
      IDEMPOTENCY_CONFLICT:
        'This withdrawal may already be on its way. Check your withdrawals before asking again.',
      RATE_LIMITED: 'Too many tries. Wait a while and try again.',
      fallback:
        'We couldn’t confirm your withdrawal. Check your withdrawals before trying again.',
    },
  },
  // The Giving view's Paid out card: money paid to the bank in the period, never mixed with the
  // gift totals.
  paidOut: {
    title: 'Paid out',
    hint: 'Paid to your bank in this period. Not part of the gift totals.',
    loading: 'Loading Paid out',
    loadFailed: 'Paid out didn’t load.',
    link: 'See Settlement',
  },
  // A gift's Paid out step and fee line (call S18: the words say where the money went).
  gift: {
    paidOut: 'Paid out',
    paidOutToAccount: 'Sent to your organisation’s account',
    paidOutToBank: 'Paid to your bank',
    notPaidOut: 'Not paid out yet.',
    feeLine: (fee: string, organisation: string) =>
      `Fee ${fee} · To your organisation ${organisation}`,
    fee: 'Fee',
  },
  // The owner's "Can withdraw" switch on each HQ admin (spec §8).
  admins: {
    canWithdraw: 'Can withdraw',
    allowed: (name: string) => `${name} can withdraw now.`,
    stopped: (name: string) => `${name} can no longer withdraw.`,
    notSaved: 'That didn’t save. Please try again.',
  },
  // The link under a bank decision's notice.
  bankLink: 'See your bank account',
  // The link under a withdrawal's notice.
  settlementLink: 'See your payouts',
  // In-app and email words when an organisation's withdrawal is paid or fails. The amount arrives
  // already written ("₦100,000"). No partner name, no promise beyond the money's place.
  withdrawalNotices: {
    paid: {
      // The last four digits only when they are known: never made up.
      title: (amount: string, last4?: string) =>
        `${amount} is on its way to your bank${last4 ? ` ending ${last4}` : ''}`,
      body: (organisation: string) =>
        `${organisation}’s withdrawal was confirmed by our payment partner.`,
    },
    failed: {
      title: (amount: string) => `A withdrawal of ${amount} didn’t go through`,
      body: (organisation: string) =>
        `It’s back in ${organisation}’s balance. You can try again.`,
    },
  },
  // The owner's in-app notices while TipMe pays an organisation's withdrawal fee (the existing
  // fee waiver controls). No partner name, no promise beyond the fee.
  waiver: {
    startedTitle: (organisation: string) =>
      `TipMe is covering ${organisation}’s withdrawal fee`,
    started: (until: string | null) =>
      `TipMe is covering your organisation’s withdrawal fee${until === null ? '' : ` ${until}`}`,
    endedTitle: (organisation: string) =>
      `${organisation}’s withdrawal fee cover has ended`,
    ended:
      'TipMe has stopped covering your organisation’s withdrawal fee. The normal withdrawal fee applies from now.',
  },
  // The owner's in-app notice of a staff decision on the bank's name. No partner name, no promise.
  bankNotices: {
    approved: {
      title: (organisation: string) =>
        `${organisation}’s bank details are checked`,
      body: 'We checked the name on your bank account against your registered name and accepted it. The hold for this check is lifted.',
    },
    refused: {
      title: (organisation: string) => `Add a bank account for ${organisation}`,
      body: 'We couldn’t match the name on this bank account to your registered name, so we removed it. Add an account in your registered name to withdraw.',
    },
  },
  // The get-ready step for the organisation's bank (the owner's checklist, after "Verified").
  getReady: {
    bank: 'Add your organisation’s bank account',
    bankHint:
      'Gifts are paid out to this account. Use one in your registered name: we check the name.',
    bankCheckingHint:
      'We’re checking this bank’s name. You can keep setting up while we do.',
    bankLink: 'Go to your bank account',
  },
  // The owner's "Your organisation's bank" card (spec 2026-12-09 §8). No partner name, and nothing
  // that says a check is more than it is.
  bank: {
    title: 'Your organisation’s bank',
    lead: 'The account your organisation’s gifts are paid out to. The name on it should match your registered name.',
    loading: 'Loading your bank account',
    loadFailed: 'Your bank account didn’t load.',
    tryAgain: 'Try again',
    // The six states.
    none: {
      title: 'No bank account yet',
      body: 'Add an account in your registered name. Gifts are paid out to it.',
    },
    checking: {
      title: 'We’re checking this bank’s name',
      body: 'The name on this account is close to your registered name, so we’re taking a closer look. Withdrawals wait until we’re done. We’ll tell you here.',
    },
    ready: {
      title: 'Ready',
      body: 'The name on this account matches your registered name.',
      // When staff looked at a name that only partly matched and accepted it.
      acceptedBody:
        'We checked the name on this account against your registered name and accepted it.',
    },
    // The name is checked, but our payment partner hasn't finished with the bank or the
    // organisation's account there yet.
    settingUp: {
      title: 'We’re still setting up this bank account',
      body: 'Our payment partner hasn’t finished setting up this account yet. Gifts through TipMe start once it has. We keep checking, and this card updates when it’s done.',
    },
    held: {
      title: 'Withdrawals start soon',
      body: (until: string) =>
        `A new bank account waits 24 hours before withdrawals go to it, in case it wasn’t you who changed it. Withdrawals to it start ${until}. Your gifts keep coming in.`,
    },
    refused: {
      title: 'That bank account wasn’t added',
      body: 'The name on that account didn’t match your registered name. Try another account in your registered name.',
    },
    // The roles that may look but not change (HQ admin, Finance, Viewer).
    readOnly: {
      none: 'No bank account has been added yet.',
      ownerOnly: 'Only the owner can add or change the bank account.',
    },
    account: (bankName: string, last4: string) => `${bankName} ••${last4}`,
    // The form.
    change: 'Change bank account',
    cancel: 'Cancel',
    bankLabel: 'Bank',
    numberLabel: 'Account number',
    numberShort: 'Enter the 10-digit account number.',
    numberCount: (typed: number) => `${typed} of 10`,
    chooseBank: 'Choose the bank.',
    nameLabel: 'Name on the account',
    checkingName: 'Checking the name at the bank…',
    notFound:
      'We couldn’t find a name for this account. Check the bank and number.',
    sendCode: 'Email me a code',
    sendingCode: 'Sending…',
    codeSent:
      'We’ve sent a code to your email. Enter it to save this bank account.',
    codeLabel: '6-digit code',
    newCode: 'We’ve sent a new code.',
    sendNewCode: 'Send a new code',
    save: 'Save bank account',
    saving: 'Saving…',
    notSaved: 'Not saved',
    needNewCode: 'You’ll need a new code to try again.',
    checkAgain: 'Check again',
    // A refusal, by its code.
    refusals: {
      GIVING_BANK_NAME_MISMATCH:
        'The name on that account didn’t match your registered name. Try another account in your registered name.',
      GIVING_REGISTERED_NAME_MISSING:
        'Your registered name isn’t on file yet. You can add a bank once your details are verified.',
      GIVING_NOT_VERIFIED:
        'Your organisation needs to be verified before you add a bank account.',
      GIVING_SETTLEMENT_NOT_ALLOWED:
        'Only the owner can add or change the bank account.',
      WITHDRAWALS_PAUSED:
        'Your page is paused for a security check, so the bank account can’t be changed yet. Please contact TipMe.',
      BANK_NAME_UNKNOWN:
        'The bank didn’t give a name for this account. Check the bank and number.',
      CODE_INVALID:
        'That code isn’t right or has expired. Check it, or ask for a new one.',
      CODE_EXPIRED: 'That code has expired. Send a new one.',
      SIGN_IN_LOCKED: 'Too many wrong codes. Wait 15 minutes and try again.',
      TOO_MANY_CODES: 'Too many codes asked for. Wait a while and try again.',
      RATE_LIMITED: 'Too many tries. Wait a while and try again.',
      EMAIL_VERIFICATION_REQUIRED:
        'Confirm your email first: we send a code there before saving a bank account.',
      BANK_CHANGE_HELD:
        'Your sign-in email changed recently, so the bank account can’t be changed yet.',
      PAYOUT_DESTINATION_REFUSED:
        'We couldn’t accept this bank account. Check the details, or try another.',
      fallback: 'We couldn’t save that just now. Please try again in a moment.',
    },
  },
} as const;
