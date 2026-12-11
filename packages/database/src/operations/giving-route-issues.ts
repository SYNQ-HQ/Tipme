import { GIVING_ROUTE_ISSUE_KINDS } from '@tipme/contracts';
import type { IssueSeverity } from '../schema.js';
import type { GivingIssueSummaryInput } from './giving-issue-summary.js';

// One severity per issue kind in GIVING_ROUTE_ISSUE_KINDS (none yet: slice 2 adds no issue kinds, S17).
export const GIVING_ROUTE_ISSUE_SEVERITY = {} satisfies Record<
  (typeof GIVING_ROUTE_ISSUE_KINDS)[number],
  IssueSeverity
>;

// One inbox summary per issue kind above. `summaryOf` (issues.ts) delegates here;
// a kind without a summary fails typecheck. Ids and the public handle only: never names, messages or numbers.
export const GIVING_ROUTE_ISSUE_SUMMARY = {} satisfies Record<
  (typeof GIVING_ROUTE_ISSUE_KINDS)[number],
  (input: GivingIssueSummaryInput) => string
>;
