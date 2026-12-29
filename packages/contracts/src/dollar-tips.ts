import { z } from 'zod';
import { opsReasonSchema } from './ops.js';

/**
 * Tips from abroad (ADR-0018; spec 2026-12-28-tips-from-abroad-design). The supporter pays in dollars;
 * the tip, its fees and the creator's share stay in naira. Amounts are decimal strings of cents or
 * kobo, and each field says which.
 */

/** What the supporter's card is charged, on a tip from abroad. Every amount in cents. */
export interface DollarCharge {
  currency: 'USD';
  tipMinor: string;
  cardFeeMinor: string;
  /** `tipMinor` + `cardFeeMinor`: exactly what the card is charged. */
  totalMinor: string;
}

/** What a tip page offers in dollars, in cents. The amounts are suggestions; any from `minMinor` up. */
export interface PublicDollarTips {
  minMinor: string;
  amountsMinor: string[];
}

/** Cents as a string of digits, no leading zeros. */
const cents = z.string().regex(/^(0|[1-9][0-9]{0,7})$/);

/** One stored setting, for staff. Nobody types a rate: it is read from the payment partner. */
export interface OpsDollarTipsRow {
  id: string;
  /** What the partner takes from a dollar card: a share (bps) and a fixed part (cents). */
  cardRateBps: number;
  cardFixedMinor: string;
  /** The smallest dollar tip, in cents. */
  minMinor: string;
  /** Taken off the partner's rate before a tip is converted, 0 to 500 bps. */
  cushionBps: number;
  effectiveFrom: string;
  setBy: string | null;
  approvedBy: string | null;
  reason: string;
  createdAt: string;
}

/** `GET /v1/ops/dollar-tips`. */
export interface OpsDollarTips {
  /** Null: not set, so dollar tips are closed and `dollar_tips` can't be turned on. */
  current: OpsDollarTipsRow | null;
  history: OpsDollarTipsRow[];
  /** A change waiting for a second person. */
  waitingRequestId: string | null;
  switchOn: boolean;
  /** The last rate read, in kobo for one dollar, before the cushion. `used` false: it had jumped. */
  latestRate: { rateMinor: string; readAt: string; used: boolean } | null;
}

/** `POST /v1/ops/dollar-tips` (`dollar_tips.change`): new settings from now, with a reason. */
export const opsDollarTipsChangeSchema = opsReasonSchema
  .extend({
    cardRateBps: z.number().int().min(0).max(3000),
    cardFixedMinor: cents,
    minMinor: z.string().regex(/^[1-9][0-9]{0,7}$/),
    cushionBps: z.number().int().min(0).max(500),
  })
  .strict();
export type OpsDollarTipsChangeRequest = z.infer<
  typeof opsDollarTipsChangeSchema
>;

/** `GET /v1/ops/tips/:tipId/dollars`: the dollar side of one tip, for staff. Null on a naira tip. */
export interface OpsDollarTipView {
  charge: DollarCharge;
  /** The rate it was converted at, after the cushion, and the partner's own; kobo for one dollar. */
  rateMinor: string;
  readingMinor: string;
  /** Null while its dollars wait for their exchange. */
  exchangedAt: string | null;
  exchangeReference: string | null;
  /** Dollars refunded or lost to a dispute so far, in cents. */
  returnedMinor: string;
}
