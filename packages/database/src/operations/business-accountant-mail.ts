import type { BusinessAccountant } from '@tipme/contracts';
import { eq, sql } from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import { businessAccountants } from '../schema.js';

// Who a business's accountant is, and whether they still want the monthly email (ADR-0028). Apart from
// business-accountants.ts, so the report and the mail sender can ask without needing each other.

/**
 * Mail to someone with no account: the link in it, not a user, says whose it is. The id in its "stop"
 * token is the link's.
 */
export const ACCOUNTANT_MAIL = 'accountant_report_ready';
export const ACCOUNTANT_LINK_ID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** What the business's owners see; null for nobody. */
export async function accountantOf(
  db: Database | Tx,
  businessId: string,
): Promise<BusinessAccountant | null> {
  const [row] = await db
    .select({
      email: businessAccountants.email,
      stoppedAt: businessAccountants.stoppedAt,
    })
    .from(businessAccountants)
    .where(eq(businessAccountants.businessId, businessId));
  return row ? { email: row.email, stopped: row.stoppedAt !== null } : null;
}

/** "Stop these emails". The reports still open. */
export async function stopAccountantEmails(
  db: Database,
  linkId: string,
): Promise<void> {
  if (!ACCOUNTANT_LINK_ID.test(linkId)) return;
  await db
    .update(businessAccountants)
    .set({ stoppedAt: sql`COALESCE(stopped_at, now())` })
    .where(eq(businessAccountants.linkId, linkId));
}

/** Whether a link's monthly email may still go: it is theirs, and they haven't stopped it. */
export async function accountantWantsEmail(
  db: Database,
  linkId: string,
): Promise<boolean> {
  if (!ACCOUNTANT_LINK_ID.test(linkId)) return false;
  const [row] = await db
    .select({ stoppedAt: businessAccountants.stoppedAt })
    .from(businessAccountants)
    .where(eq(businessAccountants.linkId, linkId));
  return row !== undefined && row.stoppedAt === null;
}
