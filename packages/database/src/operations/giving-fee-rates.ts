import { GIVING_FEE_DEFAULTS, type GiftFeeRates } from '@tipme/domain';
import type { Database, Tx } from '../client.js';

// SEAM(slice 3): staff settings giving_fee_free_bps / giving_fee_pro_bps and organisations.custom_fee_bps

/**
 * The fee rates a gift is priced with. This is the one place a gift's rate is decided; the snapshot
 * stored on the gift stays the truth after the gift starts. Slice 3 replaces only this body. Today:
 * the defaults, and no per-organisation fee.
 */
export async function giftFeeRatesFor(
  db: Database | Tx,
  input: { organisationId: string; now: Date },
): Promise<GiftFeeRates> {
  void db;
  void input;
  return { ...GIVING_FEE_DEFAULTS, customBps: null };
}
