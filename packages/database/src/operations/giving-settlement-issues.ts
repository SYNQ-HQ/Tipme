import { GIVING_SETTLEMENT_ISSUE_KINDS } from '@tipme/contracts';
import type { IssueSeverity } from '../schema.js';

// SEAM(slice 3): one severity per issue kind the slice adds to GIVING_SETTLEMENT_ISSUE_KINDS.
export const GIVING_SETTLEMENT_ISSUE_SEVERITY = {} satisfies Record<
  (typeof GIVING_SETTLEMENT_ISSUE_KINDS)[number],
  IssueSeverity
>;
