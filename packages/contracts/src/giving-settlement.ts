// Slice 3's DTOs and schemas live here (Giving phase 2 foundation). Its words and list values are in
// giving-settlement-copy.ts, which may not import zod.
import { z } from 'zod';
import { opsReasonSchema } from './ops.js';

/** The bounds of a Giving gift fee, in basis points (the table and `givingFeeBpsProblem` agree). */
export const GIVING_FEE_MIN_BPS = 150;
export const GIVING_FEE_MAX_BPS = 1000;

// Whole basis points as a string of digits, 150 to 1000 (150 to 999 or 1000).
const feeBps = z
  .string()
  .regex(/^[1-9][0-9]{2,3}$/)
  .refine(
    (value) =>
      Number(value) >= GIVING_FEE_MIN_BPS &&
      Number(value) <= GIVING_FEE_MAX_BPS,
  );

/** One stored pair of Giving gift fee rates, for staff. */
export interface GivingFeeRatesRow {
  id: string;
  freeBps: number;
  proBps: number;
  effectiveFrom: string;
  setBy: string | null;
  approvedBy: string | null;
  reason: string;
  createdAt: string;
}

/**
 * `GET /v1/ops/giving/fees`: the gift fee rates in force (from the setting, or the coded defaults
 * when none is stored), their history, and a change waiting for a second person, if any. An
 * organisation's own fee is on its own detail; it overrides these on Free and Pro alike.
 */
export interface GivingFeeSettings {
  current: {
    freeBps: number;
    proBps: number;
    source: 'setting' | 'default';
    effectiveFrom: string | null;
  };
  history: GivingFeeRatesRow[];
  limits: { minBps: number; maxBps: number };
  waitingRequestId: string | null;
}

/** `POST /v1/ops/giving/fees`: new rates for new gifts, with a reason. */
export const givingFeeChangeSchema = opsReasonSchema
  .extend({ freeBps: feeBps, proBps: feeBps })
  .strict();
export type GivingFeeChangeRequest = z.infer<typeof givingFeeChangeSchema>;

/**
 * `POST /v1/ops/giving/organisations/:organisationId/fee`: one organisation's own fee, in basis
 * points as a string, or `null` to clear it (back to the plan rate).
 */
export const organisationFeeSetSchema = opsReasonSchema
  .extend({ customBps: feeBps.nullable() })
  .strict();
export type OrganisationFeeSetRequest = z.infer<
  typeof organisationFeeSetSchema
>;

/** The answer to setting or clearing one organisation's fee. */
export interface OrganisationFee {
  organisationId: string;
  customBps: string | null;
}
