/**
 * Words for the email-code steps (sign-in, bank, payout and Giving codes). Since 18 Dec 2026 a code
 * request that sends nothing answers 429 SIGN_IN_LOCKED (five wrong codes) or TOO_MANY_CODES (three
 * in the last hour) with `retryAfterSeconds`, and a right code past its 10 minutes is CODE_EXPIRED.
 */

import type { CheckCause } from './sign-in-check/turnstile.ts';

/** A refusal as the session client reads it: the code and, on a 429 from a code request, the wait. */
export interface CodeRefusal {
  code: string;
  retryAfterSeconds?: number;
}

/** The lock's full length: the wait when the answer gave none (a lock met when checking a code). */
const LOCK_MINUTES = 15;
/** The hour the three codes are counted in: the longest wait for the next one. */
const CODE_HOUR_MINUTES = 60;

/** Whole minutes from the API's seconds, rounded up and never under one. */
export function minutesToWait(
  seconds: number | undefined,
  fallback = LOCK_MINUTES,
): number {
  if (seconds === undefined || !Number.isFinite(seconds) || seconds <= 0)
    return fallback;
  return Math.max(1, Math.ceil(seconds / 60));
}

const minutes = (n: number) => `${n} ${n === 1 ? 'minute' : 'minutes'}`;

export const CODE_EXPIRED_WORDS = 'That code has expired. Send a new one.';

/** The lock, said with when a new code can be asked for. */
export const lockedWords = (seconds?: number) =>
  `Too many wrong codes. You can ask for a new code in ${minutes(minutesToWait(seconds))}.`;

/** Three codes in the hour: the newest email still works, or wait for the oldest to age out. */
export const tooManyCodesWords = (seconds?: number) =>
  `You’ve asked for 3 codes in the last hour. Use the newest email, or try again in ${minutes(
    minutesToWait(seconds, CODE_HOUR_MINUTES),
  )}.`;

/** A code request that sent nothing because of the lock or the hourly limit; null for anything else. */
export function codeRequestRefusal(result: CodeRefusal): string | null {
  if (result.code === 'SIGN_IN_LOCKED')
    return lockedWords(result.retryAfterSeconds);
  if (result.code === 'TOO_MANY_CODES')
    return tooManyCodesWords(result.retryAfterSeconds);
  return null;
}

/** The bot check never gave a token: what this person can do about it. */
const NO_CHECK_WORDS: Record<CheckCause, string> = {
  blocked:
    'We couldn’t run a quick security check, so we didn’t send a code. Refresh the page and try again. If you block ads or scripts, allow challenges.cloudflare.com.',
  failed:
    'The security check didn’t pass, so we didn’t send a code. Try again, or try another browser or network. A VPN or an ad blocker can get in the way.',
  clock:
    'We couldn’t run a quick security check, so we didn’t send a code. Check that your device’s date and time are right, then refresh the page and try again.',
  slow: 'The security check took too long, so we didn’t send a code. Check your connection, and that your device’s date and time are right, then try again.',
  unfinished:
    'The security check wasn’t finished in time, so we didn’t send a code. Please try again.',
  unsupported:
    'This browser can’t run our security check, so we didn’t send a code. Update it, or open this page in another one.',
  'our-side':
    'Our security check isn’t working right now, so we didn’t send a code. Please try again later, or write to support@usetipme.xyz.',
};

/** The bot check on sign-in codes (22 Dec 2026): it said no, or this browser had no token. */
function botCheckWords(code: string, why: CheckCause): string | null {
  if (code === 'SIGN_IN_CHECK_FAILED')
    return 'The security check didn’t pass, so we didn’t send a code. Please try again.';
  if (code === 'SIGN_IN_CHECK_REQUIRED') return NO_CHECK_WORDS[why];
  return null;
}

/** Sign-in's "Send code" refused (use-email-code.ts); `why` when the bot check gave no token. */
export function signInCodeWords(
  result: CodeRefusal,
  why: CheckCause = 'blocked',
): string {
  return (
    codeRequestRefusal(result) ??
    botCheckWords(result.code, why) ??
    (result.code === 'RATE_LIMITED'
      ? 'Too many codes were requested. Please wait a while and try again.'
      : 'We couldn’t send a code. Check your connection and try again.')
  );
}

/** Sign-in's code check refused, for the codes it words itself; null leaves it to the caller. */
export function signInVerifyWords(result: CodeRefusal): string | null {
  switch (result.code) {
    case 'CODE_EXPIRED':
      return CODE_EXPIRED_WORDS;
    case 'SIGN_IN_LOCKED':
      return lockedWords(result.retryAfterSeconds);
    case 'CODE_INVALID':
      return 'That code isn’t right or has expired. Check it, or send a new one.';
    default:
      return null;
  }
}

/** Settings: while a recent sign-in email change keeps the recovery email as it is. */
export const recoveryHeldWords = (from: string) =>
  `Your sign-in email changed recently. For your safety, you can add, change or remove a recovery email from ${from}.`;

/** Settings, recovery email: asking for a code (to the new address or the sign-in one). */
export function recoveryCodeRequestWords(result: CodeRefusal): string {
  return (
    codeRequestRefusal(result) ??
    (result.code === 'SAME_AS_SIGN_IN_EMAIL'
      ? 'Use a different address from your sign-in email.'
      : result.code === 'EMAIL_INVALID'
        ? 'Check the address and try again.'
        : result.code === 'RECOVERY_EMAIL_HELD'
          ? 'Your sign-in email changed recently. Your recovery email stays as it is for 72 hours after that.'
          : result.code === 'NO_SIGN_IN_EMAIL'
            ? 'Add a sign-in email first.'
            : 'We couldn’t send a code. Try again in a while.')
  );
}

/** Two codes were asked for and one was refused: nothing says which. */
export const TWO_CODES_WRONG_WORDS =
  'One of those codes isn’t right or has expired. After 5 wrong tries, wait 15 minutes.';

/** Settings, recovery email: a code refused when confirming or removing. `two`: both codes asked. */
export function recoveryCheckWords(
  result: CodeRefusal,
  options: { two?: boolean } = {},
): string {
  if (result.code === 'CODE_EXPIRED') return CODE_EXPIRED_WORDS;
  if (result.code === 'SIGN_IN_LOCKED')
    return lockedWords(result.retryAfterSeconds);
  return options.two
    ? TWO_CODES_WRONG_WORDS
    : 'That code isn’t right or has expired. After 5 wrong tries, wait 15 minutes.';
}

/** /recover has no resend on either step, so a late code sends the person back to the start (review of #550, m1). */
export const RECOVER_CODE_EXPIRED_WORDS =
  'That code has expired. Start again to get a new one.';

/**
 * /recover, signed out: only a late code is told apart. A lock answers there as a wrong code, so
 * nothing says whether the address has an account (review of #550, I1).
 */
export function signedOutRecoveryWords(code: string): string {
  return code === 'CODE_EXPIRED'
    ? RECOVER_CODE_EXPIRED_WORDS
    : 'That code isn’t right or has expired. Check it, or wait 15 minutes and send a new one.';
}
