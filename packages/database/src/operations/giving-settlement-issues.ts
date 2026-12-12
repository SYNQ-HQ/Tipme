import { GIVING_SETTLEMENT_ISSUE_KINDS } from '@tipme/contracts';
import type { IssueSeverity } from '../schema.js';
import type { GivingIssueSummaryInput } from './giving-issue-summary.js';

// One severity per issue kind the slice adds to GIVING_SETTLEMENT_ISSUE_KINDS.
export const GIVING_SETTLEMENT_ISSUE_SEVERITY = {
  // As collect_bank_name, the person's version of the same check.
  giving_bank_name: 'account',
} satisfies Record<
  (typeof GIVING_SETTLEMENT_ISSUE_KINDS)[number],
  IssueSeverity
>;

// One inbox summary per issue kind above. `summaryOf` (issues.ts) delegates here;
// a kind without a summary fails typecheck. Ids and the public handle only: never names, messages or numbers.
export const GIVING_SETTLEMENT_ISSUE_SUMMARY = {
  giving_bank_name: () =>
    'An organisation’s bank account name didn’t clearly match its registered name. Its withdrawals wait until staff approve or refuse it.',
} satisfies Record<
  (typeof GIVING_SETTLEMENT_ISSUE_KINDS)[number],
  (input: GivingIssueSummaryInput) => string
>;
