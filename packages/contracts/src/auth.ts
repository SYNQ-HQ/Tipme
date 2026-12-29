import { z } from 'zod';

/** The Turnstile action the web asks for and the API requires, so a token for anything else fails. */
export const SIGN_IN_CHECK_ACTION = 'sign-in-code';

/** By email. Phone is accepted only while messaging is pretend, until phone codes are built. */
const signInCheck = {
  /**
   * The Cloudflare Turnstile token (at most 2,048 characters), needed only while the
   * `sign_in_bot_check` switch is on and ignored while it is off.
   */
  checkToken: z.string().min(1).max(2048).optional(),
};
export const signInCodeRequestSchema = z.union([
  z.object({ email: z.string().min(3).max(254), ...signInCheck }).strict(),
  z.object({ phone: z.string().min(3).max(32), ...signInCheck }).strict(),
]);
export type SignInCodeRequest = z.infer<typeof signInCodeRequestSchema>;

const signInCode = {
  code: z.string().regex(/^\d{6}$/),
  deviceLabel: z.string().min(1).max(80).optional(),
  /** A typed referral code; the server trusts it only when there is no cookie or device mark. */
  referralCode: z.string().min(1).max(64).optional(),
  /**
   * The device signals (`DeviceSignals`). Accepted as anything here and checked by the API with
   * `deviceSignalsSchema`: a set it cannot use (a newer web build's extra field, too large) means
   * no signals, never a refused sign-in.
   */
  deviceSignals: z.unknown().optional(),
};
export const signInVerifySchema = z.union([
  z.object({ email: z.string().min(3).max(254), ...signInCode }).strict(),
  z.object({ phone: z.string().min(3).max(32), ...signInCode }).strict(),
]);

export const emailChangeCodeSchema = z
  .object({ email: z.email().max(254) })
  .strict();
export type EmailChangeCodeRequest = z.infer<typeof emailChangeCodeSchema>;

export const emailChangeConfirmSchema = z
  .object({
    email: z.email().max(254),
    /** From the new address. */
    code: z.string().regex(/^\d{6}$/),
    /** From the current address, when `signInCode` of the request's answer was true. */
    signInCode: z
      .string()
      .regex(/^\d{6}$/)
      .optional(),
  })
  .strict();
export interface EmailChangeCodesSent {
  sent: true;
  /** A code went to the current address too: both are needed. */
  signInCode: boolean;
}
export type EmailChangeConfirmRequest = z.infer<
  typeof emailChangeConfirmSchema
>;
export type SignInVerifyRequest = z.infer<typeof signInVerifySchema>;

export interface SignInVerified {
  userId: string;
  isNew: boolean;
  hasProfile: boolean;
  /**
   * The login manages a business (or has a manager invitation to its proven email). Always false
   * unless the business_signup switch is on: a login with no page then lands on its business, not /sign-up.
   */
  managesBusiness: boolean;
  /**
   * An invite to get a tip this browser came to sign in with. `joined`: it is now this account's.
   * Otherwise the account has a page already, and is asked on the invite itself. Absent when there was
   * none, or it can't be used any more.
   */
  tipInvite?: { code: string; joined: boolean };
}

export interface SessionView {
  id: string;
  deviceLabel: string;
  createdAt: string;
  lastSeenAt: string;
  current: boolean;
}

/** Development only: what the pretend messenger or mailbox would have delivered. */
export interface PretendMessage {
  id: string;
  channel: 'whatsapp' | 'sms' | 'email';
  to: string;
  subject: string | null;
  body: string;
  sentAt: string;
}

const sixDigits = z.string().regex(/^\d{6}$/);
const address = z.string().min(3).max(254);

export const recoveryEmailCodeSchema = z.object({ email: address }).strict();
export const recoveryEmailConfirmSchema = z
  .object({ email: address, code: sixDigits, signInCode: sixDigits.optional() })
  .strict();
export const recoveryEmailRemoveSchema = z
  .object({ signInCode: sixDigits })
  .strict();
export const emailRecoveryStartSchema = z.object({ email: address }).strict();
export const emailRecoveryProposeSchema = z
  .object({ email: address, code: sixDigits, newEmail: address })
  .strict();
export const emailRecoveryConfirmSchema = z
  .object({ email: address, newEmail: address, code: sixDigits })
  .strict();

export interface RecoveryEmailStatus {
  confirmed: boolean;
  /** Masked, once one is confirmed. */
  hint: string | null;
  /** Until when it can't be added, changed or removed (72 hours after the sign-in email changed). */
  changesFrom: string | null;
}

export interface PendingEmailRecovery {
  id: string;
  newEmailHint: string;
  effectiveAt: string;
  /** `self` can be cancelled by the person; `staff` only by TipMe. */
  startedBy: 'self' | 'staff';
}
