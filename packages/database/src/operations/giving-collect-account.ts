import type { Database, Tx } from '../client.js';

/**
 * Whether an organisation is ready to be paid through TipMe's own account (§5.2: You collect): its
 * receive-only partner account and its bank.
 * SEAM(slice 3); slice 1 Q1: slice 3 replaces this body. Until then every organisation answers
 * ready, and slice 1's staging-only "You collect without a bank" keeps holding.
 */
/* eslint-disable @typescript-eslint/no-unused-vars -- a stub: the slice that fills it in reads both */
export async function collectAccountReady(
  _db: Database | Tx,
  _input: { organisationId: string; provider: string },
): Promise<boolean> {
  return true;
}
