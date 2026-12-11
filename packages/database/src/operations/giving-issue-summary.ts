import type { IssueSubject } from '../schema.js';

/** What `summaryOf` (issues.ts) hands a slice's issue summary: the same values it has for every kind. */
export type GivingIssueSummaryInput = {
  /** `@handle`, or "a recipient". */
  page: string;
  handle: string | null;
  subject: IssueSubject;
  otherHandle: string | null;
};
