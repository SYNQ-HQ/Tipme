import { Suspense, type ReactNode } from 'react';
import {
  DEFAULT_PLAN_FEE_PERCENTS,
  type PlanFeePercents,
} from '@/lib/fee-share';

/** The plan rates, or the cached server read of them (lib/plan-fees-api) still on its way. */
export type FeesInput = PlanFeePercents | Promise<PlanFeePercents>;

async function Resolved({
  fees,
  children,
}: {
  fees: Promise<PlanFeePercents>;
  children: (f: PlanFeePercents) => ReactNode;
}) {
  return children(await fees);
}

/**
 * Renders `children` with the plan rates. Given the live read (a promise), only this region waits
 * for it, behind a boundary whose fallback states the starting rates: the read's short cache life
 * keeps it out of the page's shared shell, and the rest of the page must not wait on it. Given the
 * rates themselves, renders straight away.
 */
export function WithFees({
  fees,
  children,
}: {
  fees: FeesInput;
  children: (f: PlanFeePercents) => ReactNode;
}) {
  if (!(fees instanceof Promise)) return children(fees);
  return (
    <Suspense fallback={children(DEFAULT_PLAN_FEE_PERCENTS)}>
      <Resolved fees={fees}>{children}</Resolved>
    </Suspense>
  );
}
