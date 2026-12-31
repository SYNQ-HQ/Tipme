import type { BrowserLockView } from '@tipme/contracts';
import { signInCodeWords, signInVerifyWords } from './email-code-words.ts';
import { wrongPinWords } from './redesign-withdraw.ts';

/** What a refused unlock changes: the words under the field, or whether a PIN can open it at all. */
export type UnlockRefusal =
  { error: string } | { pin: Exclude<BrowserLockView['pin'], 'ready'> };

export const LOCK_DROPPED_WORDS = 'The connection dropped. Try again.';

/** The locked page's PIN, its code, or its request for a code, refused. */
export function unlockRefusal(result: {
  status: number;
  code: string;
  triesLeft?: number;
  retryAfterSeconds?: number;
}): UnlockRefusal {
  switch (result.code) {
    case 'WITHDRAWAL_PIN_WRONG':
      return { error: wrongPinWords(result.triesLeft) };
    case 'WITHDRAWAL_PIN_LOCKED':
      return { pin: 'locked' };
    case 'WITHDRAWAL_PIN_REQUIRED':
      return { pin: 'none' };
    case 'RATE_LIMITED':
      return { error: 'Too many tries. Wait a minute, then try again.' };
    case 'TOO_MANY_CODES':
      return { error: signInCodeWords(result) };
    case 'EMAIL_VERIFICATION_REQUIRED':
      return {
        error:
          'This account has no confirmed email, so we can’t send a code. Sign out, then sign in again.',
      };
  }
  return {
    error:
      signInVerifyWords(result) ??
      (result.status === 0
        ? LOCK_DROPPED_WORDS
        : 'That didn’t work. Try again.'),
  };
}
