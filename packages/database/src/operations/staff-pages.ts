import { sql, type SQL } from 'drizzle-orm';

// Staff test their own pages, so Ops and the daily totals leave them out. Staff means everyone
// ever in `staff`, revoked or not. Stuck payments, issues, money controls and a creator's own
// figures keep them.

/** Accounts that are or were staff. */
export const staffUserIds: SQL = sql`(SELECT user_id FROM staff)`;

/**
 * The usernames of staff pages, current and old: events keep the name they were recorded under.
 * It can't catch a name that no longer leads to a staff page: events recorded under the name of a
 * page since deleted, or of a username since taken back, count again.
 */
export const staffHandles: SQL = sql`(
  SELECT sp.handle_lower FROM profiles sp WHERE sp.user_id IN ${staffUserIds}
  UNION
  SELECT sa.handle_lower FROM handle_aliases sa
    JOIN profiles sp ON sp.id = sa.profile_id WHERE sp.user_id IN ${staffUserIds})`;

/** True unless the account in `column` is staff; no account (null) is not. */
export const notStaffUser = (column: string): SQL =>
  sql`(${sql.raw(column)} IS NULL OR ${sql.raw(column)} NOT IN ${staffUserIds})`;

/** True unless the username in `column` is a staff page's; no username (null) is not. */
export const notStaffHandle = (column: string): SQL =>
  sql`(${sql.raw(column)} IS NULL OR ${sql.raw(column)} NOT IN ${staffHandles})`;
