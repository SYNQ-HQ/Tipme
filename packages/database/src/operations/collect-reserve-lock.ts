import { sql } from 'drizzle-orm';
import type { Tx } from '../client.js';

/**
 * The reserve check's lock for one provider (transaction-scoped). The check writes its readings and
 * opens `collect_invariant_broken` under it, and the auto-close re-reads them under it, so a broken
 * reading is never committed between that re-read and the close.
 */
export async function lockCollectReserve(
  tx: Tx,
  provider: string,
): Promise<void> {
  await tx.execute(
    sql`SELECT pg_advisory_xact_lock(hashtext(${`collect_reserve:${provider}`}::text))`,
  );
}
