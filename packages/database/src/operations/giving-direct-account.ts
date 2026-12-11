import type { Database, Tx } from '../client.js';

/**
 * Whether an organisation's partner account is ready to take gifts straight to it (§5.1: Direct).
 * SEAM(slice 2): slice 2 replaces this body (the organisation's merchant account on `provider` is
 * active and can take charges). Until then every organisation answers ready, so behaviour is
 * unchanged.
 */
/* eslint-disable @typescript-eslint/no-unused-vars -- a stub: the slice that fills it in reads both */
export async function directAccountReady(
  _db: Database | Tx,
  _input: { organisationId: string; provider: string },
): Promise<boolean> {
  return true;
}
