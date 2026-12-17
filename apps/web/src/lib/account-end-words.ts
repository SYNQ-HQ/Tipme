// The words of the form that ends an account (DELETE /v1/me/account). Today's Settings says
// "delete"; the poster Settings says "close" throughout (owner, 13 Dec 2026), so each passes its own.
// Relative imports only: node --test reads this file.

/** A refusal the server can answer with, or any other failure. */
export type AccountEndRefusal =
  'HAS_BALANCE' | 'STAFF_CANNOT_DELETE' | 'BUSINESS_LAST_OWNER' | 'other';

export type AccountEndWords = {
  heading: string;
  body: string;
  /** The word the person types to confirm. The API's own confirm value stays `DELETE`. */
  word: string;
  label: string;
  mismatch: string;
  submit: string;
  refusals: Record<AccountEndRefusal, string>;
};

/** Today's Settings' words, unchanged. */
export const DELETE_PAGE_WORDS: AccountEndWords = {
  heading: 'Delete page',
  body: 'This removes your page and your details. Records of past tips are kept, as the law requires, without your details. Your username is held for 90 days.',
  word: 'DELETE',
  label: 'Type DELETE to confirm',
  mismatch: 'Type DELETE to confirm.',
  submit: 'Delete my page and account',
  refusals: {
    HAS_BALANCE:
      'You can’t delete your page while money is still confirming or in your balance.',
    STAFF_CANNOT_DELETE:
      'Staff accounts can’t be deleted. Ask an owner to remove your staff access first.',
    BUSINESS_LAST_OWNER:
      'You’re the only owner of a business on TipMe. Make someone else an owner of it first.',
    other: 'We couldn’t delete your page. Please try again.',
  },
};
