import { z } from 'zod';
import { PAYMENT_COUNTRY_CODES } from './payment-countries.js';

/**
 * `country` is needed only to create an account. Without it the request re-checks an account that
 * already exists (the return from the hosted setup page) and never creates one.
 */
export const bachsOnboardingRequestSchema = z
  .object({
    country: z.enum(PAYMENT_COUNTRY_CODES).optional(),
    entityType: z.enum(['individual', 'company']),
  })
  .strict();
export type BachsOnboardingRequest = z.infer<
  typeof bachsOnboardingRequestSchema
>;

export type BachsPaymentAccountStatus = {
  enabled: boolean;
  environment: 'sandbox' | 'live' | null;
  status:
    | 'CREATING'
    | 'UNKNOWN'
    | 'ONBOARDING'
    | 'ACTIVE'
    | 'RESTRICTED'
    | 'FAILED'
    | null;
  chargesEnabled: boolean;
  payoutsEnabled: boolean;
  feeCollector: 'platform' | 'connected_account' | 'unknown' | null;
  requirementsDue: string[];
  lastSyncedAt: string | null;
  /**
   * You collect (plan Task 14): TipMe takes this recipient's tips on its own account, so there is
   * no payment account of their own to set up. False for everyone else (undecided reads as direct).
   */
  collecting: boolean;
  /**
   * You collect (S4): the recipient's page has paused new tips (the holding cap) until a bank is
   * verified. False for everyone not collecting. Optional for an API from before it.
   */
  paused?: boolean;
  /**
   * You collect (S4): a bank account is on file (verified, or saved and being checked), as
   * `GET /v1/me/collect` reads it. Null for everyone not collecting. Optional for an API from before it.
   */
  bank?: boolean | null;
  /**
   * You collect (owner, 18 Dec 2026): sign-ups are paused, so this undecided recipient, shown You
   * collect, can't take tips yet; they start once the pause lifts. False for everyone else. Optional
   * for an API from before it.
   */
  tipsStartSoon?: boolean;
};

export type BachsOnboardingResponse =
  | { status: 'CREATING' | 'UNKNOWN' }
  | { status: 'ACTIVE'; chargesEnabled: true }
  | {
      status: 'ONBOARDING' | 'RESTRICTED';
      onboardingUrl: string;
      requirementsDue: string[];
    };

/** A bank's code and a ten-digit account number (NUBAN), as the bank forms send them. */
export const bankCodeSchema = z.string().regex(/^[\w-]{1,20}$/);
export const accountNumberSchema = z.string().regex(/^\d{10}$/);

/** The six-digit code sent to the account's own verified address before a bank is added. */
export const emailCodeSchema = z.string().regex(/^\d{6}$/);

export const payoutBankResolveSchema = z
  .object({ bankCode: bankCodeSchema, accountNumber: accountNumberSchema })
  .strict();
export type PayoutBankResolveRequest = z.infer<typeof payoutBankResolveSchema>;

/**
 * `POST .../payout-destination/code` and Giving's `POST .../bank/code`: the account the code is for.
 * The email names its bank and last four digits, and the code saves that account only.
 */
export const payoutDestinationCodeSchema = payoutBankResolveSchema;
export type PayoutDestinationCodeRequest = PayoutBankResolveRequest;

export const payoutDestinationUpdateSchema = z
  .object({
    bankCode: bankCodeSchema,
    accountNumber: accountNumberSchema,
    accountName: z.string().trim().min(1).max(100),
    emailCode: emailCodeSchema,
  })
  .strict();
export type PayoutDestinationUpdateRequest = z.infer<
  typeof payoutDestinationUpdateSchema
>;

export type PayoutBank = { code: string; name: string };

export type PayoutBankResolveResponse =
  { resolved: true; accountName: string } | { resolved: false };

/** All a recipient ever sees of their bank account: never the number or a provider reference. */
export type PayoutDestinationView = {
  status: 'usable' | 'pending_review' | 'rejected';
  bankName: string;
  last4: string;
};

export type PayoutDestinationState = {
  destination: PayoutDestinationView | null;
  /** ISO time a bank can next be added or changed, after a sign-in email change; null if now. */
  bankChangesFrom: string | null;
};

/**
 * A person's own bank (`/v1/me/payout-destination`), with the account holder's name as the bank
 * gave it (owner, 13 Dec 2026): theirs alone, never in a business, staff or public read. Null until
 * it is known.
 */
export type OwnPayoutDestinationView = PayoutDestinationView & {
  accountName: string | null;
};

export type OwnPayoutDestinationState = {
  destination: OwnPayoutDestinationView | null;
  /** ISO time a bank can next be added or changed, after a sign-in email change; null if now. */
  bankChangesFrom: string | null;
};
