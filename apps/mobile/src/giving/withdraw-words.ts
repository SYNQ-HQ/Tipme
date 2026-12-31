import { GIVING_SETTLEMENT_COPY } from '@tipme/contracts/copy';

const REFUSALS = GIVING_SETTLEMENT_COPY.withdraw.refusals;

/** What the shared words say when no answer came; about a code, that would be untrue. */
export const codeWords = (words: string) =>
  words === REFUSALS.fallback
    ? 'We couldn’t send your code. Check your connection and try again.'
    : words;

/** Whether a withdrawal was asked for and nobody can say if it went. */
export const neverAnswered = ({
  unsure,
  codeError,
}: {
  unsure: boolean;
  codeError: string;
}) =>
  unsure &&
  (codeError === REFUSALS.fallback ||
    codeError === REFUSALS.IDEMPOTENCY_CONFLICT);
