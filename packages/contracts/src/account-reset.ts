import { z } from 'zod';
import { opsReasonSchema } from './ops.js';

/**
 * Account reset (spec 2026-11-27): staff start it from ops (permission `accounts.reset`), the person
 * confirms it from a one-time emailed link while signed in, and the page starts again.
 */

/** Every code a start or a confirm can refuse with; a refused confirm records it for staff. */
export const ACCOUNT_RESET_REFUSALS = [
  'HAS_BALANCE',
  'PAYMENT_IN_PROGRESS',
  'PAYOUT_IN_PROGRESS',
  'SHARE_IN_PROGRESS',
  'PRO_PAYMENT_IN_PROGRESS',
  'WITHDRAWAL_HOLD',
  'PAYMENT_SETUP_IN_PROGRESS',
  'BANK_CHANGE_IN_PROGRESS',
  'RECOVERY_OPEN',
  'PAGE_SUSPENDED',
  'EMAIL_VERIFICATION_REQUIRED',
  'CANNOT_RESET_SELF',
  'PROFILE_NOT_FOUND',
  'INVALID_INPUT',
  'FORBIDDEN',
] as const;
export type AccountResetRefusal = (typeof ACCOUNT_RESET_REFUSALS)[number];

/** The answer to staff starting a reset. The link itself only ever goes to the person's inbox. */
export interface OpsAccountResetStarted {
  resetId: string;
  expiresAt: string;
  maskedEmail: string;
  paymentSetup: 'clear' | 'keep';
}

/** The ops Pages screen's Reset card (spec §5.8). */
export interface OpsAccountResetCard {
  /** What a reset would do with the payment setup now. */
  paymentSetup: 'clear' | 'keep';
  open: {
    resetId: string;
    maskedEmail: string;
    /** The staff member who sent it, masked as the approvals list shows staff. */
    requestedBy: string;
    createdAt: string;
    expiresAt: string;
    lastRefusal: AccountResetRefusal | null;
  } | null;
}

/**
 * What the person's link shows before they choose (spec §5.4). `invalid` is one neutral answer for an
 * unknown or used link, another account's link, and a link whose address no longer matches theirs.
 * Open means now is before `expiresAt`. `refusal` is why a confirm would be refused now.
 */
export interface AccountResetPreview {
  state: 'open' | 'expired' | 'cancelled' | 'invalid';
  handle?: string;
  expiresAt?: string;
  paymentSetup?: 'clear' | 'keep';
  refusal?: AccountResetRefusal;
}

/** The person confirmed (spec §5.5). A refusal leaves the link open, to try again before it lapses. */
export interface AccountResetConfirmResult {
  state: 'done' | 'refused' | 'expired' | 'cancelled' | 'invalid';
  handle?: string;
  refusal?: AccountResetRefusal;
}

/** The person chose not to reset (spec §5.4). */
export interface AccountResetDeclineResult {
  state: 'declined' | 'expired' | 'cancelled' | 'invalid';
}

/** A reset link's token: 32 random bytes in base64url. Sent in a POST body, never a query string. */
export const accountResetTokenSchema = z
  .object({ token: z.string().regex(/^[A-Za-z0-9_-]{43}$/) })
  .strict();

/**
 * Staff cancelling a reset: the reset they saw on the card, so a newer link someone else sent
 * meanwhile is never cancelled by mistake, and the staff reason.
 */
export const opsAccountResetCancelSchema = opsReasonSchema
  .extend({ resetId: z.uuid() })
  .strict();
export type OpsAccountResetCancelRequest = z.infer<
  typeof opsAccountResetCancelSchema
>;
