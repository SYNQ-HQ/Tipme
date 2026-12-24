import type { AmountChoice, AnalyticsChannel } from '@tipme/contracts';
import type { Tx } from '../client.js';
import { tipMeasures } from '../schema.js';

/*
 * Measurement kept beside a tip, as tip_link_tags is. No stored id links it to a visit (what the
 * database could still show is said at `tipMeasures` in schema.ts). Read by nothing an owner,
 * business or app can see.
 */

export interface TipMeasure {
  amountChoice?: AmountChoice;
  channel?: AnalyticsChannel;
  device: 'mobile' | 'desktop';
}

/** Records the measure of a new tip, in the tip's own transaction. A device alone records nothing. */
export async function recordTipMeasure(
  tx: Tx,
  input: TipMeasure & { tipId: string },
): Promise<void> {
  const { tipId, amountChoice, channel, device } = input;
  if (amountChoice || channel)
    await tx
      .insert(tipMeasures)
      .values({ tipId, amountChoice, channel, device });
}
