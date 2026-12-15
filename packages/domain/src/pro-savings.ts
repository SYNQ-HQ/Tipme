import { mondayOfDate } from './earnings.js';
import {
  FEE_POLICY_V2_FREE,
  FEE_POLICY_V2_PRO,
  basisPointsOf,
  type FeePlan,
} from './fees.js';

/*
 * What Pro kept, or would have kept, in the last 12 weeks (owner, 13 Dec 2026; SCREENS §14). Read only
 * from what each tip recorded: its quote's fee version, its gross and the fee it took (TipMe's share,
 * processing included). A tip that does not say what is needed is left out, never estimated.
 */

/** A version a plan alone priced: no staff deal, fee-free reward or fee waiver changed it. */
export interface PlanPricedVersion {
  plan: FeePlan;
  bps: bigint;
  era: 'v2' | 'v3';
}

const V3_PLAIN = /^v3-(free|pro)-([1-9][0-9]{0,4})bps$/;

/**
 * The plan and rate a quote's version records, or null for anything else: a suffix (a staff deal
 * "-custom-…", a reward "-fee-free", a waiver "-waived-…"), and v1, whose 10% named no plan.
 */
export function planPricedVersion(version: string): PlanPricedVersion | null {
  const v3 = V3_PLAIN.exec(version);
  if (v3) return { plan: v3[1] as FeePlan, bps: BigInt(v3[2]!), era: 'v3' };
  if (version === FEE_POLICY_V2_FREE.version)
    return { plan: 'free', bps: FEE_POLICY_V2_FREE.tipmeShareBps, era: 'v2' };
  if (version === FEE_POLICY_V2_PRO.version)
    return { plan: 'pro', bps: FEE_POLICY_V2_PRO.tipmeShareBps, era: 'v2' };
  return null;
}

export interface ProSavingsTipInput {
  /** The account's plan now: Pro counts what Pro kept, Free what Pro would have kept. */
  basis: FeePlan;
  version: string;
  grossMinor: bigint;
  /** The fee the tip took: its quote's TipMe fee plus processing. */
  takenMinor: bigint;
  /** The stored plan rates in force when the tip was quoted (plan_fee_rates), if any. */
  freeBpsThen: bigint | null;
  proBpsThen: bigint | null;
  /** Pro's rate today, for a Free account. */
  currentProBps: bigint;
}

export type ProSavingsOfTip =
  | { kind: 'counted'; savedMinor: bigint }
  /** Priced on the other plan: not part of this number, and nothing is missing. */
  | { kind: 'other_plan' }
  /** Can't be worked out from what was stored. */
  | { kind: 'left_out' };

/**
 * One tip's part. Pro: what the Free rate in force then would have taken, less the fee taken (v3:
 * the stored rate row in force then, which must agree with the tip's own Pro rate; v2: Free's 7%,
 * named by the version). Free: the fee taken, less what today's Pro rate would take. Rounded as a
 * quote rounds (basisPointsOf). The fee taken must be exactly what the recorded rate takes.
 */
export function proSavingsOfTip(input: ProSavingsTipInput): ProSavingsOfTip {
  const priced = planPricedVersion(input.version);
  if (!priced) return { kind: 'left_out' };
  if (priced.plan !== input.basis) return { kind: 'other_plan' };
  if (basisPointsOf(input.grossMinor, priced.bps) !== input.takenMinor)
    return { kind: 'left_out' };
  if (input.basis === 'free')
    return {
      kind: 'counted',
      savedMinor:
        input.takenMinor - basisPointsOf(input.grossMinor, input.currentProBps),
    };
  const freeBps =
    priced.era === 'v2'
      ? FEE_POLICY_V2_FREE.tipmeShareBps
      : input.proBpsThen === priced.bps
        ? input.freeBpsThen
        : null;
  if (freeBps === null) return { kind: 'left_out' };
  return {
    kind: 'counted',
    savedMinor: basisPointsOf(input.grossMinor, freeBps) - input.takenMinor,
  };
}

/** The sum of the counted tips (never below nothing), and how many were counted and left out. */
export function proSavingsTotal(tips: readonly ProSavingsOfTip[]): {
  savedMinor: bigint;
  counted: number;
  leftOut: number;
} {
  let saved = 0n;
  let counted = 0;
  let leftOut = 0;
  for (const tip of tips) {
    if (tip.kind === 'counted') {
      saved += tip.savedMinor;
      counted += 1;
    } else if (tip.kind === 'left_out') leftOut += 1;
  }
  return { savedMinor: saved > 0n ? saved : 0n, counted, leftOut };
}

const DAY_MS = 86_400_000;

/**
 * "The last 12 weeks", as the earnings trend counts them: this Lagos week (from Monday, so far)
 * and the 11 before it. Null for a malformed date.
 */
export function lastTwelveWeeks(
  today: string,
): { from: string; to: string } | null {
  const monday = mondayOfDate(today);
  if (!monday) return null;
  const from = new Date(Date.parse(`${monday}T00:00:00Z`) - 77 * DAY_MS)
    .toISOString()
    .slice(0, 10);
  return { from, to: today };
}
