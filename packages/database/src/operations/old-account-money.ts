import {
  buildOldBalancePosting,
  buildOldBalanceTakenBackPosting,
} from '@tipme/domain';
import { sql } from 'drizzle-orm';
import type { Database, Tx } from '../client.js';
import { onOldAccountSql } from './balance.js';
import { activeTraceId } from './ids.js';
import { postLedgerTransaction } from './ledger.js';

/*
 * The money of someone who moved to You collect from an account of their own (ADR-0016's amendment, owner
 * 1 Jan 2027: take it out of the old account, through TipMe's, to the new one). What they are owed never
 * changes here, only where it is: on the old account (`on_old_account`), then held by TipMe
 * (`held_for_recipients`, a `sweep`), then on their new account (`moved`), where a withdrawal starts.
 */

/** What is theirs on the old account now. */
export async function oldBalanceMinor(
  tx: Database | Tx,
  profileId: string,
): Promise<bigint> {
  const { rows } = await tx.execute<{ moving: string }>(
    sql`SELECT ${onOldAccountSql(profileId)}::text AS moving`,
  );
  return BigInt(rows[0]?.moving ?? '0');
}

/** What they could withdraw as they moved: still theirs, and on the old account. Once per move. */
export async function bookOldBalance(
  tx: Tx,
  i: { profileId: string; amountMinor: bigint; key: string },
): Promise<void> {
  await postLedgerTransaction(tx, {
    operationType: 'collect_move',
    operationKey: `collect_move.${i.key}`,
    currency: 'NGN',
    traceId: activeTraceId(),
    lines: buildOldBalancePosting(i),
  });
}
void buildOldBalanceTakenBackPosting;
