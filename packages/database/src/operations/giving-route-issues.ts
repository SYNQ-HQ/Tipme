import { GIVING_ROUTE_ISSUE_KINDS } from '@tipme/contracts';
import type { IssueSeverity } from '../schema.js';

// SEAM(slice 2): one severity per issue kind the slice adds to GIVING_ROUTE_ISSUE_KINDS.
export const GIVING_ROUTE_ISSUE_SEVERITY = {} satisfies Record<
  (typeof GIVING_ROUTE_ISSUE_KINDS)[number],
  IssueSeverity
>;
