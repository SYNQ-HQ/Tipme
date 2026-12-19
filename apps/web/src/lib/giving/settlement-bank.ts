import type { OrganisationBankView } from '@tipme/contracts';
import { GIVING_SETTLEMENT_COPY } from '@tipme/contracts/copy';
import { codeRequestRefusal } from '../email-code-words.ts';

// TipMe Giving, slice 3a: what the owner's bank card shows, decided from the server's answer alone
// (pure, so it is tested without React). The server owns the name check and the 24 hours.

export type BankCardState =
  /** No bank yet, or the last one was taken away (staff refused its name): the add form. */
  | { kind: 'none' }
  /** The name is close to the registered name and TipMe is looking at it: withdrawals wait. */
  | { kind: 'checking'; bankName: string; last4: string }
  /** The name is checked, but the payment partner hasn't finished setting the bank up. */
  | { kind: 'settingUp'; bankName: string; last4: string }
  /** The name matches (or staff accepted it: `accepted`) and withdrawals go to it. */
  | { kind: 'ready'; bankName: string; last4: string; accepted: boolean }
  /** The name matches, but the bank replaced another: withdrawals go to it from `until`. */
  | { kind: 'held'; bankName: string; last4: string; until: string };

/** `now` is when the card was read; a hold that has run out reads as ready. */
export function bankCardState(
  bank: OrganisationBankView | null,
  now: number = Date.now(),
): BankCardState {
  if (!bank) return { kind: 'none' };
  const { bankName, last4 } = bank;
  if (bank.nameCheck === 'review') return { kind: 'checking', bankName, last4 };
  if (bank.settingUp) return { kind: 'settingUp', bankName, last4 };
  if (bank.heldUntil !== null && Date.parse(bank.heldUntil) > now)
    return { kind: 'held', bankName, last4, until: bank.heldUntil };
  return {
    kind: 'ready',
    bankName,
    last4,
    accepted: bank.nameCheck === 'approved',
  };
}

const REFUSALS: Readonly<Record<string, string>> =
  GIVING_SETTLEMENT_COPY.bank.refusals;

/** A refusal in words: never the code, never the partner's name. */
export function bankRefusal(code: string, retryAfterSeconds?: number): string {
  return (
    codeRequestRefusal({
      code,
      ...(retryAfterSeconds === undefined ? {} : { retryAfterSeconds }),
    }) ??
    REFUSALS[code] ??
    GIVING_SETTLEMENT_COPY.bank.refusals.fallback
  );
}

/**
 * Whether a refusal means the name on the account was not the organisation's: said as a state of
 * its own (the owner can try another account), not as a failure to retry.
 */
export const isNameRefusal = (code: string): boolean =>
  code === 'GIVING_BANK_NAME_MISMATCH';

/**
 * After a refusal the code was spent, unless it was the code itself that was wrong or the owner is
 * locked out: another try needs a new one.
 */
export const spentCode = (code: string): boolean =>
  code !== 'CODE_INVALID' &&
  code !== 'CODE_EXPIRED' &&
  code !== 'SIGN_IN_LOCKED';

/** Spec §8: the owner, HQ admins, Finance and Viewers see the bank; branch admins do not. */
export const mayReadBank = (role: string): boolean =>
  role === 'owner' ||
  role === 'hq_admin' ||
  role === 'finance' ||
  role === 'viewer';

/** Only the owner adds or changes it. */
export const mayChangeBank = (role: string): boolean => role === 'owner';
