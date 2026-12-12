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
// The inbox label for each issue kind above. Web spreads this into
// ISSUE_KIND_LABELS; a kind without a label fails typecheck. Plain words only: no names, messages or numbers.
export const GIVING_SETTLEMENT_ISSUE_LABELS = {
  giving_bank_name: 'An organisation’s bank name needs a check',
} as const satisfies Record<
  (typeof GIVING_SETTLEMENT_ISSUE_KINDS)[number],
  string
>;

// SEAM(slice 3): this slice's other words. Covered by giving-copy.test.mjs's ban.
export const GIVING_SETTLEMENT_COPY = {
  // The link under a bank decision's notice.
  bankLink: 'See your bank account',
  // The link under a withdrawal's notice.
  settlementLink: 'See your payouts',
  // In-app and email words when an organisation's withdrawal is paid or fails. The amount arrives
  // already written ("₦100,000"). No partner name, no promise beyond the money's place.
  withdrawalNotices: {
    paid: {
      title: (amount: string, last4: string) =>
        `${amount} is on its way to your bank ending ${last4}`,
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
