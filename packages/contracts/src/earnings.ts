import { z } from 'zod';

// Earnings analytics (Pro; the ProEarnings board, approved 11 Nov 2026). Counted only from what
// TipMe holds about each confirmed tip: its net amount (after the TipMe fee it recorded) and when it was
// confirmed. Lagos calendar dates; weeks start on Monday. Amounts are kobo as decimal strings.

export const EARNINGS_PERIODS = ['week', 'month', 'year'] as const;
export type EarningsPeriod = (typeof EARNINGS_PERIODS)[number];

export const earningsPeriodQuerySchema = z
  .object({
    period: z.enum(EARNINGS_PERIODS),
    /** Any Lagos date inside the period; today when absent. */
    at: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .optional(),
  })
  .strict();
export type EarningsPeriodQuery = z.infer<typeof earningsPeriodQuerySchema>;

export const earningsTrendQuerySchema = z
  .object({ unit: z.enum(['week', 'month', 'year']) })
  .strict();
export type EarningsTrendQuery = z.infer<typeof earningsTrendQuerySchema>;

/**
 * The span the figures cover: the trend's 12 weeks, 12 months, or the years that have tips (Pro);
 * `all`, every tip so far, is the one span a Free page can read.
 */
export const earningsFiguresQuerySchema = z
  .object({ unit: z.enum(['week', 'month', 'year', 'all']) })
  .strict();
export type EarningsFiguresQuery = z.infer<typeof earningsFiguresQuerySchema>;

export interface EarningsTotal {
  netMinor: string;
  tips: number;
}

/** The basics everyone gets, Free and Pro alike (nothing is taken away from today's dashboard). */
export interface EarningsSummary {
  currency: 'NGN';
  today: string;
  /** Monday to today, against the same days last week. */
  thisWeek: EarningsTotal & { previous: EarningsTotal };
  /** The 1st to today, against the same days last month. */
  thisMonth: EarningsTotal & { from: string; previous: EarningsTotal };
  thisYear: EarningsTotal & { from: string };
  allTime: EarningsTotal;
  /** When the page was made (YYYY-MM-DD, Lagos), for "since you joined in March". */
  joinedOn: string;
}

/** One week, month or year (Pro). */
export interface EarningsPeriodView {
  currency: 'NGN';
  period: EarningsPeriod;
  from: string;
  /** The last day counted: the period's end, or today while it isn't over. */
  to: string;
  complete: boolean;
  netMinor: string;
  tips: number;
  /** Rounded half up to the kobo; null with no tips. */
  averageMinor: string | null;
  previous: EarningsTotal & {
    from: string;
    to: string;
    averageMinor: string | null;
  };
  /** Whole percent; null when the previous period had nothing. */
  changePct: number | null;
  /** Paid tips by weekday, Monday first (7 numbers). */
  byWeekday: number[];
  /** 0 = Monday; shown only with 30+ tips, when the day stands out from the week (`dayStandsOut`). */
  bestDay: { weekday: number; tips: number } | null;
  /** Opted-in supporters with 2+ paid tips in the period. Never names. */
  repeatSupporters: number;
  /** Plain facts; empty under 10 tips. */
  notes: string[];
  /** Whether an earlier period has any tips or the page existed then. */
  hasEarlier: boolean;
}

export interface EarningsTrendPoint {
  /** The first day of the week or month. */
  from: string;
  netMinor: string;
  tips: number;
  /** False for the current week or month (drawn open). */
  complete: boolean;
}

export interface EarningsTrend {
  currency: 'NGN';
  unit: 'week' | 'month' | 'year';
  /**
   * Oldest first, the last one the current week, month or year. 12 points for weeks and months;
   * for years, one per year from the first year with a tip to this one (at most 12).
   */
  points: EarningsTrendPoint[];
}

/**
 * Where a tip came from, as far as TipMe can tell it apart: a campaign link (by its name), a tip made
 * through a business, a tip added to a celebration, or the page itself (no campaign, business or
 * celebration recorded: the link, QR code and page search are not told apart).
 */
export interface EarningsSource {
  kind: 'campaign' | 'business' | 'celebration' | 'page';
  /** The campaign's name; null for the other kinds. */
  name: string | null;
  /** What was kept from these tips, after fees (the share is of this). */
  netMinor: string;
  tips: number;
}

/** What Pro kept over the span. Left out: tips whose fee can't be worked out, and shared tips. */
export interface EarningsProKept {
  /** The page's plan: Pro reads what Pro kept, Free what Pro would have kept. */
  basis: 'free' | 'pro';
  amountMinor: string;
  counted: number;
  leftOut: number;
  /** The plan rates in force now, in basis points, for the words under the figure. */
  freeBps: number;
  proBps: number;
}

/** The figures under the Earnings chart (Pro): the span, from the same tips the chart counts. */
export interface EarningsFigures {
  currency: 'NGN';
  unit: 'week' | 'month' | 'year' | 'all';
  from: string;
  to: string;
  tips: number;
  /** After fees: the chart's total. */
  netMinor: string;
  /** What supporters gave, before any fee. */
  grossMinor: string;
  /** TipMe's fee plus processing. */
  feesMinor: string;
  /** Gross over tips, rounded half up to the kobo; null with no tips. */
  averageGrossMinor: string | null;
  /** Biggest first; only the sources that have tips. */
  sources: EarningsSource[];
  /** The month that kept most, for `all` only (the other spans have the chart's own best); else null. */
  best: { from: string; netMinor: string; tips: number } | null;
  /** Null when no tip could be counted. */
  proKept: EarningsProKept | null;
}

// ---- Monthly recap (Pro; ProAdditions §5, approved 5 Nov 2026) ----

/**
 * What a month's recap holds, by type: counts and the private total only. No supporter name,
 * label, message or tip id. The total is shown privately, and on the share card only when the
 * person switches it on.
 */
export interface MonthlyRecapData {
  /** YYYY-MM, Lagos. */
  month: string;
  tipCount: number;
  totalNetMinor: string;
  averageMinor: string | null;
  /** The month before, for "up from". */
  previousNetMinor: string;
  /** The Monday-started week (clipped to the month) with the most paid tips. */
  bestWeek: { from: string; to: string; tips: number } | null;
  bestDay: { weekday: number; tips: number } | null;
  /** Notes on paid tips in the month the person can read (not hidden or reported). */
  notes: number;
}

export interface MonthlyRecapListItem {
  month: string;
  tipCount: number;
  createdAt: string;
}

export const RECAP_MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;
