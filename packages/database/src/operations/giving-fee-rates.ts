import type { GiftFeeRates } from '@tipme/domain';
import type { Database, Tx } from '../client.js';
import {
  givingFeeRatesInForce,
  organisationCustomFee,
} from './giving-fee-settings.js';

/**
 * The fee rates a gift is priced with: the staff rates in force at `now` (the coded defaults when
 * none is stored) and the organisation's own fee, if it has one. This is the one place a gift's rate
 * is decided; the snapshot stored on the gift stays the truth after the gift starts.
 */
export async function giftFeeRatesFor(
  db: Database | Tx,
  input: { organisationId: string; now: Date },
): Promise<GiftFeeRates> {
  const [rates, customBps] = await Promise.all([
    givingFeeRatesInForce(db, input.now),
    organisationCustomFee(db, input.organisationId),
  ]);
  return { freeBps: rates.freeBps, proBps: rates.proBps, customBps };
}
