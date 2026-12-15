import { bpsToPercent, percentToBps } from './fee-percent.ts';

// The plan fee form's checks, lifted out of the Fees page unchanged (plan
// 2026-12-14-ops-poster-money): today's page and the poster run these, in this order, before the
// request. The API checks everything again. Relative imports only: node --test reads this file.

// Matches PLAN_FEE_LARGE_CHANGE_BPS (contracts): the API refuses a bigger move without the flag.
export const LARGE_CHANGE_BPS = 200;

export type PlanFeesValues = {
  free: string;
  pro: string;
  reason: string;
  /** The "I confirm this big change" box, once it shows. */
  confirmBig: boolean;
};

export type PlanFeesBody = {
  freeBps: string;
  proBps: string;
  reason: string;
  confirmLargeChange?: true;
};

/**
 * What stops a fee change (`error`), whether it is a big move (`big`, null until the checks reach
 * that far: the box shows only then), and the request body once it may be sent.
 */
export function planFeesCheck(
  values: PlanFeesValues,
  current: { freeBps: number; proBps: number },
  { minBps, maxBps }: { minBps: number; maxBps: number },
):
  | { error: string; big: boolean | null }
  | { error: null; big: boolean; body: PlanFeesBody } {
  const freeBps = percentToBps(values.free);
  const proBps = percentToBps(values.pro);
  const reason = values.reason.trim();
  const limits = `${bpsToPercent(minBps)} to ${bpsToPercent(maxBps)}`;
  if (freeBps === null || proBps === null)
    return {
      error: `Write each fee as a percentage from ${limits}, for example 5 or 4.5.`,
      big: null,
    };
  if (
    freeBps < minBps ||
    freeBps > maxBps ||
    proBps < minBps ||
    proBps > maxBps
  )
    return { error: `Each fee must be from ${limits}.`, big: null };
  if (proBps > freeBps)
    return { error: 'Pro’s fee can’t be higher than Free’s.', big: null };
  if (freeBps === current.freeBps && proBps === current.proBps)
    return {
      error: 'Choose fees different from the ones in use now.',
      big: null,
    };
  if (reason.length < 10)
    return {
      error: 'Please write a reason of at least 10 characters.',
      big: null,
    };
  const big =
    Math.abs(freeBps - current.freeBps) > LARGE_CHANGE_BPS ||
    Math.abs(proBps - current.proBps) > LARGE_CHANGE_BPS;
  if (big && !values.confirmBig)
    return {
      error:
        'That moves a fee by more than 2 percentage points. Tick the box to confirm the big change.',
      big,
    };
  return {
    error: null,
    big,
    body: {
      freeBps: String(freeBps),
      proBps: String(proBps),
      reason,
      ...(big ? { confirmLargeChange: true as const } : {}),
    },
  };
}
