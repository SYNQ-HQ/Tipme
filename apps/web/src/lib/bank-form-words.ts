import {
  CODE_EXPIRED_WORDS,
  lockedWords,
  tooManyCodesWords,
} from './email-code-words.ts';

/**
 * A bank form's refusal in words: the Get paid card and the You collect form
 * (withdraw/collect-bank-form.tsx) share them. Never a code, and the partner is "our payment partner".
 * `retryAfterSeconds`: a code request's wait, when it sent nothing (18 Dec 2026).
 */
export function bankFormMessage(
  code: string,
  retryAfterSeconds?: number,
): string {
  switch (code) {
    case 'CODE_INVALID':
      return 'That code isn’t right or has expired. Please check it, or ask for a new one.';
    case 'CODE_EXPIRED':
      return CODE_EXPIRED_WORDS;
    case 'SIGN_IN_LOCKED':
      return lockedWords(retryAfterSeconds);
    case 'TOO_MANY_CODES':
      return tooManyCodesWords(retryAfterSeconds);
    case 'RATE_LIMITED':
      return 'Too many tries. Please wait a while and try again.';
    case 'EMAIL_VERIFICATION_REQUIRED':
      return 'Confirm your email first: we send a code there before saving a bank account.';
    case 'BANK_CHANGE_HELD':
      return 'Your sign-in email changed recently, so your bank account can’t be added or changed yet.';
    case 'BUSINESS_SUSPENDED':
      return 'TipMe has paused this business, so its bank account can’t be changed for now. Questions: support@usetipme.xyz';
    case 'PAYOUT_SETUP_NEEDED':
      return 'Set up your payment account first, then add your bank account.';
    case 'PAYOUT_DESTINATION_REFUSED':
      return 'Our payment partner couldn’t accept this bank account. Please check the details.';
    case 'BANK_NAME_UNKNOWN':
      return 'The bank didn’t give a name for this account. Please check the bank and account number.';
    // A reset archived the payment setup the bank was being added to (spec 2026-11-27 §4.6).
    case 'ACCOUNT_CHANGED':
      return 'Your payment setup changed while you were saving. Please add your bank account again.';
    default:
      return 'We couldn’t reach our payment partner. Please try again in a moment.';
  }
}
