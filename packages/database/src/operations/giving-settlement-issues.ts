import { GIVING_SETTLEMENT_ISSUE_KINDS } from '@tipme/contracts';
import type { IssueSeverity } from '../schema.js';
import type { GivingIssueSummaryInput } from './giving-issue-summary.js';

// SEAM(slice 3): one severity per issue kind the slice adds to GIVING_SETTLEMENT_ISSUE_KINDS.
export const GIVING_SETTLEMENT_ISSUE_SEVERITY = {} satisfies Record<
  (typeof GIVING_SETTLEMENT_ISSUE_KINDS)[number],
  IssueSeverity
>;

// SEAM(slice 3): one inbox summary per issue kind above. `summaryOf` (issues.ts) delegates here;
// a kind without a summary fails typecheck. Ids and the public handle only: never names, messages or numbers.
export const GIVING_SETTLEMENT_ISSUE_SUMMARY = {} satisfies Record<
  (typeof GIVING_SETTLEMENT_ISSUE_KINDS)[number],
  (input: GivingIssueSummaryInput) => string
>;
