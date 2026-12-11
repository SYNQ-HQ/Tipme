// The play section's money: the four example currencies, how an amount is written, and the
// fee illustration. Display only: no tip is ever made here, and the non-naira amounts are
// examples. Port of the reference's CUR / fmt / calc.
import {
  DEFAULT_PLAN_FEE_PERCENTS,
  type PlanFeePercents,
} from '../fee-share.ts';
import type { Cur } from './context.ts';

export interface CurInfo {
  /** The symbol. */
  s: string;
  /** Smallest example tip, and the slider's bounds and step. */
  min: number;
  max: number;
  step: number;
  /** The slider's starting amount. */
  def: number;
  /** The most a long hold reaches, and the hold's step. */
  hmax: number;
  hstep: number;
}

export const CUR: Record<Cur, CurInfo> = {
  NGN: {
    s: '₦',
    min: 2000,
    max: 50000,
    step: 500,
    def: 5000,
    hmax: 10000,
    hstep: 500,
  },
  USD: { s: '$', min: 1, max: 100, step: 1, def: 10, hmax: 25, hstep: 1 },
  EUR: { s: '€', min: 1, max: 100, step: 1, def: 10, hmax: 25, hstep: 1 },
  GBP: { s: '£', min: 1, max: 100, step: 1, def: 10, hmax: 25, hstep: 1 },
};

export const CURRENCIES = Object.keys(CUR) as Cur[];

/** The three example amounts on the note stack, per currency. */
export const STACK_AMOUNTS: Record<Cur, [string, string, string]> = {
  NGN: ['₦2,000', '₦5,000', '₦10,000'],
  USD: ['$5', '$10', '$20'],
  EUR: ['€5', '€10', '€20'],
  GBP: ['£5', '£10', '£20'],
};

/** "₦5,000", "$10.50": symbol, thousands commas, pence only when there are some. */
export function fmtMoney(n: number, c: Cur): string {
  const v = Math.round(n * 100) / 100;
  const s = v % 1 ? v.toFixed(2) : String(v);
  return CUR[c].s + s.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/** The same with a bare symbol (the phone mock knows only the symbol of the amount it shows). */
export function fmtWithSymbol(n: number, symbol: string): string {
  return symbol + String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/** What TipMe keeps and what the person gets, for the illustration, at the plan's live rate. */
export function feeSplit(
  amount: number,
  plan: 'free' | 'pro',
  fees: PlanFeePercents = DEFAULT_PLAN_FEE_PERCENTS,
): { fee: number; keep: number } {
  const pct = feePercent(plan, fees);
  const keep = (amount * (100 - pct)) / 100;
  return { fee: amount - keep, keep };
}

/** The share TipMe keeps, as a percent (the starting rates unless the live ones are passed). */
export function feePercent(
  plan: 'free' | 'pro',
  fees: PlanFeePercents = DEFAULT_PLAN_FEE_PERCENTS,
): number {
  return plan === 'pro' ? fees.proPercent : fees.freePercent;
}
