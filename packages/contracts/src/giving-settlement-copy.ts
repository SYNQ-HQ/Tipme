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
  // The owner's in-app notice of a staff decision on the bank's name. No partner name, no promise.
  bankNotices: {
    approved: {
      title: (organisation: string) =>
        `${organisation}’s bank details are checked`,
      body: 'We checked the name on your bank account against your registered name. You can withdraw again.',
    },
    refused: {
      title: (organisation: string) => `Add a bank account for ${organisation}`,
      body: 'We couldn’t match the name on this bank account to your registered name, so we removed it. Add an account in your registered name to withdraw.',
    },
  },
} as const;
