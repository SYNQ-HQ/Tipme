// What the provider's own documentation says each refusal means. A code it doesn't explain has no
// words here: staff see the code alone rather than a guess.
const WORDS = new Map([
  ['ORGANIZATION_IN_DEBT', 'A balance on this account is below zero'],
  ['DESTINATION_NOT_FOUND', 'This bank account isn’t saved on the account'],
  ['DESTINATION_PENDING_REVIEW', 'The bank account isn’t approved yet'],
  [
    'DESTINATION_REJECTED',
    'The bank account was turned down for good; a new one is needed',
  ],
  // TipMe's own check before it sends a withdrawal, not the provider's word.
  [
    'BANK_NOT_IN_NAIRA',
    'The provider holds this bank account in another currency and wouldn’t correct it, so nothing was sent',
  ],
  // The provider's pages we read don't explain this one (2 Jan 2027): the words go no further than its name.
  [
    'BANK_ROUTING_DETAILS_INVALID',
    'Our payment partner didn’t accept this bank account’s details',
  ],
  ['INSUFFICIENT_BALANCE', 'The balance doesn’t cover the amount and the fee'],
  ['VALIDATION_ERROR', 'Something in the request wasn’t accepted'],
  [
    'PAYOUT_CURRENCY_NOT_ENABLED',
    'This kind of payout is switched off for the account',
  ],
  [
    'PAYOUT_SOURCE_CURRENCY_UNSUPPORTED',
    'This balance can’t pay for this kind of payout',
  ],
  [
    'PAYOUT_RECIPIENT_INCOMPLETE',
    'Treated as a payout outside Nigeria, and a name, email or address is missing',
  ],
]);

/** The same without the code, for a list: the words alone, or the code when it has none. */
export const payoutAnswerReason = (
  code: string | null | undefined,
): string | null => (code ? (WORDS.get(code) ?? code) : null);

/** Why the provider refused a withdrawal, in plain words with its code to quote. */
export function payoutAnswerWords(
  code: string | null | undefined,
): string | null {
  if (!code) return null;
  const words = WORDS.get(code);
  return words ? `${words} (${code})` : code;
}
