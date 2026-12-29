// The words of the form that ends an account (DELETE /v1/me/account). Today's Settings says
// "delete"; the poster Settings says "close" throughout (owner, 13 Dec 2026), so each passes its own.
// Relative imports only: node --test reads this file.
import {
  codeRequestRefusal,
  signInVerifyWords,
  type CodeRefusal,
} from './email-code-words.ts';

/** Money still moving: what to wait for, in the same words on every screen that ends an account. */
export const MONEY_MOVING_REFUSALS = {
  PAYMENT_IN_PROGRESS:
    'A tip to you is still being paid. Try again in about an hour.',
  PAYOUT_IN_PROGRESS:
    'Your withdrawal is on its way to your bank. Try again once it arrives.',
  SHARE_IN_PROGRESS:
    'Some of your money is still moving. Try again in a little while.',
  PRO_PAYMENT_IN_PROGRESS:
    'Your Pro payment isn’t settled yet. Try again once it is.',
  OAUTH_APP_HAS_EARNINGS:
    'One of your apps still has money in it, or on its way to it. Withdraw it first.',
  GIVING_ORG_HAS_MONEY:
    'Your Giving organisation still has money in it, or on its way. Withdraw it first.',
};

/** A refusal the server can answer with, or any other failure. */
export type AccountEndRefusal =
  | 'HAS_BALANCE'
  | 'STAFF_CANNOT_DELETE'
  | 'BUSINESS_LAST_OWNER'
  | keyof typeof MONEY_MOVING_REFUSALS
  | 'other';

export type AccountEndWords = {
  heading: string;
  body: string;
  /** The word the person types to confirm. The API's own confirm value stays `DELETE`. */
  word: string;
  label: string;
  mismatch: string;
  submit: string;
  /** Under the emailed code's step. */
  codeNote: string;
  refusals: Record<AccountEndRefusal, string>;
};

/** What to say for the server's code: its own words, or the fallback for one not known here. */
export function accountEndRefusal(
  words: AccountEndWords,
  code: string | undefined,
): string {
  return code !== undefined && Object.hasOwn(words.refusals, code)
    ? words.refusals[code as AccountEndRefusal]
    : words.refusals.other;
}

/** Today's Settings' words, unchanged. */
export const DELETE_PAGE_WORDS: AccountEndWords = {
  heading: 'Delete page',
  body: 'This removes your page and your details. Records of past tips are kept, as the law requires, without your details. Your username is held for 90 days.',
  word: 'DELETE',
  label: 'Type DELETE to confirm',
  mismatch: 'Type DELETE to confirm.',
  submit: 'Delete my page and account',
  codeNote:
    'We’ve sent a code to your email. Enter it to delete your page and account.',
  refusals: {
    HAS_BALANCE:
      'You can’t delete your page while money is still confirming or in your balance.',
    STAFF_CANNOT_DELETE:
      'Staff accounts can’t be deleted. Ask an owner to remove your staff access first.',
    BUSINESS_LAST_OWNER:
      'You’re the only owner of a business on TipMe. Make someone else an owner of it first.',
    ...MONEY_MOVING_REFUSALS,
    other: 'We couldn’t delete your page. Please try again.',
  },
};

/** Why the account is still open: the emailed code's own words, then the server's refusal. */
export function accountEndProblem(
  words: AccountEndWords,
  result: CodeRefusal,
): string {
  return (
    codeRequestRefusal(result) ??
    signInVerifyWords(result) ??
    accountEndRefusal(words, result.code)
  );
}
