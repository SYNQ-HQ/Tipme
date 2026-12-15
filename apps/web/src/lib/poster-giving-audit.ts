import { emphasis } from './poster-giving-settlement.ts';

// The poster Audit log's decisions as pure functions (the Giving board's G9, 15 Dec 2026: L0 dense,
// a quiet list on the base scene, light and dark). Relative imports only: node --test reads this
// file. Every word and every row is today's (GIVING_COPY.dashboard.audit, the audit read).

/** The audit log itself. Next keeps a hidden earlier route mounted (cacheComponents). */
export const isGivingAuditPath = (pathname: string): boolean =>
  pathname === '/dashboard/giving/audit' ||
  pathname === '/dashboard/giving/audit/';

/** Today's lead, with the board's highlight (G9's say: "and when"). */
export const auditSay = (lead: string) => emphasis(lead, 'and when');
