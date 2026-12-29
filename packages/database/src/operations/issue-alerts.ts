import { and, asc, eq, gt, notInArray } from 'drizzle-orm';
import type { Database } from '../client.js';
import { issues, type IssueKind } from '../schema.js';
import { guarded } from './errors.js';

/**
 * How far back an open money issue is still told to staff, so a stopped worker or a refused message
 * is caught up. An older one is in the inbox, and says nothing new.
 */
export const ISSUE_ALERT_WINDOW_MS = 48 * 60 * 60 * 1000;

/** These post their own alert as they open (the reserve, freeze, refusal and fee-waiver alerts). */
const TOLD_ELSEWHERE: IssueKind[] = [
  'account_takeover_reported',
  'reserve_empty',
  'provider_key_refused',
  'collect_own_money_wait',
  'collect_in_debt',
  'collect_reserve_low',
  'collect_invariant_broken',
  'collect_auto_payout_on',
  'fee_waivers_paused',
];

/** A flood is counted up to this many; the inbox has them all. */
const MOST = 1000;

/** Open money issues staff may not have been told about, oldest first. Ids and kinds only. */
export function moneyIssuesToTell(
  db: Database,
  input: { now: Date },
): Promise<{ id: string; kind: IssueKind }[]> {
  return guarded(async () => {
    const rows = await db
      .select({ id: issues.id, kind: issues.kind })
      .from(issues)
      .where(
        and(
          eq(issues.status, 'open'),
          gt(
            issues.openedAt,
            new Date(input.now.getTime() - ISSUE_ALERT_WINDOW_MS),
          ),
          eq(issues.severity, 'money'),
          eq(issues.rehearsal, false),
          notInArray(issues.kind, TOLD_ELSEWHERE),
        ),
      )
      .orderBy(asc(issues.openedAt), asc(issues.id))
      .limit(MOST);
    return rows.map((row) => ({ id: row.id, kind: row.kind as IssueKind }));
  });
}
