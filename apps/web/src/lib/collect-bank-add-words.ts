/**
 * Refusals of the You collect add whose cause leaves the email code unspent, or may leave it either
 * way, so the form must not tell the person a new code is needed: BANK_NAME_UNKNOWN and a 503 from
 * the lookup come before the code is spent, a 503 from a later call after it; the others are the
 * server's own words or a pending answer. Every other refusal comes after the code is spent.
 */
const NO_CODE_SAID = new Set([
  'BANK_NAME_UNKNOWN',
  'PAYOUT_PROVIDER_UNAVAILABLE',
  'PROVIDER_OUTCOME_UNKNOWN',
  'BANK_RECHECK_LATER',
  'NAME_LOCKED',
  'WITHDRAWALS_PAUSED',
]);

/** What the add's failure says: `text`, and that a new code is needed only when it surely is. */
export function addFailureWords(code: string, text: string): string {
  return NO_CODE_SAID.has(code)
    ? text
    : `${text} You’ll need a new code to try again.`;
}
