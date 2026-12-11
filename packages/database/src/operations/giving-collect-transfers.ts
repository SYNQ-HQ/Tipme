import { bachsEnvironment, recordedProviderName } from '@tipme/contracts';
import { sql } from 'drizzle-orm';
import type { Tx } from '../client.js';
import { collectTransfers } from '../schema.js';
import { newId } from './ids.js';
import { giftAllowanceUsedMinor, giftWaitHours } from './giving-limit-trust.js';
import { givingLimitsInForce } from './giving-limit-settings.js';

/** A gift's transfer key, which is also its `transfer_group` at the partner (§5.2). */
export const giftTransferKey = (giftId: string) =>
  `tipme-gift-transfer-${giftId}`;

/**
 * Schedules what a booked You collect gift owes its organisation (§5.2). Called on every collect
 * booking, repeats included, so it is idempotent per gift: the key and the one-share index make a
 * repeat insert nothing.
 *
 * Its `release_after` is fixed here, once, as a tip's is (collect-transfers.ts) but with the
 * organisation's values: the gift's `verified_at` while what the organisation has been given so far
 * plus this gift stays within the allowance; otherwise `verified_at` plus the organisation's wait
 * (halved per clean gift day). The totals are read under the organisation's row lock, so two gifts
 * confirmed at once are counted one after the other.
 *
 * The gift row names its provider as recorded ('bachs' for both Bachs environments) and no
 * environment: a Bachs gift takes the environment of the organisation's receive-only account on that
 * provider (a copy runs one environment; none or both throws), the pretend provider's is `sandbox`.
 */
export async function scheduleGiftTransfer(
  tx: Tx,
  gift: {
    id: string;
    organisationId: string;
    organisationMinor: bigint;
    currency: string;
  },
): Promise<void> {
  if (gift.organisationMinor <= 0n) return;
  const read = await tx.execute<{
    provider: string;
    charge_reference: string | null;
    verified_ms: string | null;
    amount_minor: string;
  }>(sql`
    SELECT provider, charge_reference, amount_minor::text AS amount_minor,
           floor(extract(epoch FROM verified_at) * 1000)::bigint::text AS verified_ms
      FROM giving_gifts WHERE id = ${gift.id}`);
  const row = read.rows[0];
  if (!row) throw new Error(`gift ${gift.id} not found`);
  if (row.verified_ms === null)
    throw new Error('a gift transfer needs its verified time');
  const verifiedAt = new Date(Number(row.verified_ms));
  const locked = await tx.execute(
    sql`SELECT 1 FROM giving_organisations WHERE id = ${gift.organisationId} FOR UPDATE`,
  );
  if (locked.rows.length === 0)
    throw new Error('a gift transfer needs its organisation');
  const existing = await tx.execute(
    sql`SELECT 1 FROM collect_transfers WHERE idempotency_key = ${giftTransferKey(gift.id)}`,
  );
  if (existing.rows.length > 0) return;

  const limits = await givingLimitsInForce(tx, verifiedAt);
  const amountMinor = BigInt(row.amount_minor);
  const used = await giftAllowanceUsedMinor(tx, gift.organisationId);
  const hours =
    used + amountMinor <= limits.allowanceMinor
      ? 0
      : await giftWaitHours(tx, gift.organisationId, verifiedAt, limits);
  const provider = recordedProviderName(row.provider);
  await tx
    .insert(collectTransfers)
    .values({
      id: newId(),
      kind: 'share',
      giftId: gift.id,
      organisationId: gift.organisationId,
      provider,
      environment: await environmentOf(
        tx,
        row.provider,
        provider,
        gift.organisationId,
      ),
      amountMinor: gift.organisationMinor,
      currency: gift.currency,
      status: 'waiting',
      idempotencyKey: giftTransferKey(gift.id),
      chargeReference: row.charge_reference,
      releaseAfter: new Date(verifiedAt.getTime() + hours * 3_600_000),
      // Due from the gift's confirmation, on its own clock.
      nextTryAt: verifiedAt,
    })
    .onConflictDoNothing();
}

/**
 * The environment a gift's share is sent in: from a Bachs name that carries it, `sandbox` for the
 * pretend provider, else the one environment the organisation's receive-only account on that
 * provider is in. None, or accounts in both, can't be decided: it throws rather than guess (a guess
 * could send a live gift's money from the sandbox, or the other way round), as a collect tip on
 * Bachs without its environment does (`collectEnvironment`, provider-events.ts).
 */
async function environmentOf(
  tx: Tx,
  named: string,
  recorded: string,
  organisationId: string,
): Promise<'sandbox' | 'live'> {
  const fromName = bachsEnvironment(named);
  if (fromName) return fromName;
  if (recorded === 'mock') return 'sandbox';
  const result = await tx.execute<{ environment: 'sandbox' | 'live' }>(sql`
    SELECT DISTINCT environment FROM payment_accounts
     WHERE organisation_id = ${organisationId} AND provider = ${recorded} AND receive_only`);
  const [only, ...others] = result.rows;
  if (!only || others.length > 0)
    throw new Error(
      `a ${recorded} gift's transfer needs one receive-only account environment, found ${result.rows.length}`,
    );
  return only.environment;
}
