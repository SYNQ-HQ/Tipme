import { z } from 'zod';
import type { BusinessNoteTag, Shown, ShownOrHidden } from './business.js';

// Business Pro's reports (owner, 1 Jan 2027, board batch 49), behind `business_pro_extras`. A report
// adds up only naira the week page already gives (`BusinessWeek`), so it can't give away anyone
// the week page doesn't; what one person got is never in it.

export const REPORT_PERIODS = ['month', 'quarter', 'year'] as const;
export type ReportPeriod = (typeof REPORT_PERIODS)[number];
/** YYYY-MM, a Lagos month. */
export const reportMonthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);

export const businessReportQuerySchema = z
  .object({
    period: z.enum(REPORT_PERIODS).default('month'),
    /** The last month it covers; the newest finished one when it isn't said. */
    month: reportMonthSchema.optional(),
  })
  .strict();
export type BusinessReportQuery = z.infer<typeof businessReportQuerySchema>;

export const businessReportEmailSchema = z.object({ on: z.boolean() }).strict();
export type BusinessReportEmail = z.infer<typeof businessReportEmailSchema>;

/**
 * What staff kept, in kobo. `missing` says how many tips aren't in it, because their day was too quiet
 * to add without giving someone away: null for none, `few` for one or two.
 */
export type ReportAmount =
  | {
      totalMinor: string;
      missing: null | 'few' | { counted: number; all: number };
    }
  | { hidden: true };

export interface ReportPerson {
  memberId: string;
  shownName: string;
  /** How many tips, never how much. */
  tips: ShownOrHidden;
  /** The same in the period before; null when there is none to compare with. */
  before: ShownOrHidden | null;
}

export interface ReportBusiest {
  /** 0 is Sunday, as getDay. */
  day: 0 | 1 | 2 | 3 | 4 | 5 | 6;
  fromHour: number;
  toHour: number;
}

export interface ReportPlace {
  locationId: string;
  name: string;
  tips: Shown;
  before: Shown | null;
  amount: ReportAmount;
  /** Tips on each day of the week, Monday first. */
  byDay: Shown[];
  busiest: ReportBusiest | null;
  praised: { tag: BusinessNoteTag; n: number }[];
  people: ReportPerson[];
  /** Nobody's row can be shown without giving someone's count away: only the place's total is. */
  peopleHidden: boolean;
}

/** Days added up together, as the week page does: never one tip's amount. */
export interface ReportDays {
  /** YYYY-MM-DD, Lagos; the same day twice for one day by itself. */
  from: string;
  to: string;
  tips: number;
  totalMinor: string;
}

export interface BusinessReport {
  period: ReportPeriod;
  /** YYYY-MM, the first and the last month in it. */
  from: string;
  to: string;
  /** A year still going on. */
  soFar: boolean;
  /** The period it is compared with; null when there were no tips then. */
  before: { from: string; to: string } | null;
  tips: Shown;
  tipsBefore: Shown | null;
  amount: ReportAmount;
  /** Only when both amounts have every tip in them. */
  amountBefore: string | null;
  places: ReportPlace[];
  busiest: ReportBusiest | null;
  /**
   * How busy each part of the week was, Monday first: morning, lunch, afternoon, night, from 0 (few
   * tips or none) to 4 (the most). Null with too few tips to say.
   */
  grid: number[][] | null;
  praised: { tag: BusinessNoteTag; n: number }[];
  days: ReportDays[];
  /**
   * Some tips here were shared with the business under an agreement, and the amounts are from before
   * that: they aren't what staff kept, and nobody may call them so.
   */
  shared: boolean;
  /** The `month` to ask for to see the one before, or after; null when there is none. */
  older: string | null;
  newer: string | null;
}

/** The one email outside the business that its reports open for (ADR-0028). */
export interface BusinessAccountant {
  email: string;
  /** They turned the monthly email off. Their link still opens the reports. */
  stopped: boolean;
}

export const businessAccountantSchema = z
  .object({ email: z.string().trim().toLowerCase().max(254).pipe(z.email()) })
  .strict();
export type BusinessAccountantInput = z.infer<typeof businessAccountantSchema>;

/** `GET /v1/report-links/:link`: what an accountant's link shows. */
export interface AccountantView {
  business: string;
  /** Partly hidden: whoever holds the link isn't told whose it is. */
  email: string;
  /** Newest first. Null until this browser has proved the email with a code. */
  months: { month: string; tips: Shown }[] | null;
}

export const accountantCodeSchema = z
  .object({ code: z.string().regex(/^\d{6}$/) })
  .strict();
export type AccountantCode = z.infer<typeof accountantCodeSchema>;

export const accountantFileQuerySchema = z
  .object({ month: reportMonthSchema })
  .strict();
export type AccountantFileQuery = z.infer<typeof accountantFileQuerySchema>;

/** `GET /v1/me/businesses/:id/report` */
export type BusinessReportAnswer = {
  /** Whether this owner gets the email on the 1st; null for a manager of one place, who never does. */
  emailMe: boolean | null;
  /** Who does this business's books; null for nobody, and for a manager of one place, who isn't told. */
  accountant: BusinessAccountant | null;
} & (
  | { report: BusinessReport }
  /** No month has finished yet: when the first comes, and the month it covers. */
  | { report: null; first: { on: string; month: string } }
);

// ---- Words the screen, the files and the email share ----

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];
const DAYS = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];
/** "November" */
export const reportMonthName = (month: string): string =>
  MONTHS[Number(month.slice(5, 7)) - 1] ?? '';

/** YYYY-MM, `by` months on. */
export const monthAfter = (month: string, by: number): string =>
  new Date(
    Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1 + by, 1),
  )
    .toISOString()
    .slice(0, 7);

/** "November 2026", "September to November 2026", "November 2026 to January 2027", "2026 so far". */
export function reportName(
  r: Pick<BusinessReport, 'period' | 'from' | 'to' | 'soFar'>,
): string {
  const year = r.to.slice(0, 4);
  if (r.period === 'year') return r.soFar ? `${year} so far` : year;
  const last = `${reportMonthName(r.to)} ${year}`;
  if (r.from === r.to) return last;
  const first = reportMonthName(r.from);
  return r.from.slice(0, 4) === year
    ? `${first} to ${last}`
    : `${first} ${r.from.slice(0, 4)} to ${last}`;
}

/** What it is compared with, short: "October", "June to August". */
export const reportBeforeName = (before: {
  from: string;
  to: string;
}): string =>
  before.from === before.to
    ? reportMonthName(before.to)
    : `${reportMonthName(before.from)} to ${reportMonthName(before.to)}`;

/** "Friday, 19:00 to 22:00" */
export const busiestWords = (b: ReportBusiest): string =>
  `${DAYS[b.day]}, ${String(b.fromHour).padStart(2, '0')}:00 to ${String(b.toHour % 24).padStart(2, '0')}:00`;

/** "1,163": every count a report writes as words. */
export const reportCount = (n: number | bigint): string =>
  String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');

/** "17 more", "7 fewer", "The same"; null when either isn't a number anyone may see. */
export function countChange(
  now: ShownOrHidden,
  before: ShownOrHidden | null,
): string | null {
  if (!before || !('n' in now) || !('n' in before)) return null;
  const by = now.n - before.n;
  return by === 0
    ? 'The same'
    : `${reportCount(Math.abs(by))} ${by > 0 ? 'more' : 'fewer'}`;
}

/** Under an agreement some of it went to the business, so nobody may say staff kept it. */
export const amountLabel = (report: Pick<BusinessReport, 'shared'>): string =>
  report.shared ? 'After TipMe’s fee' : 'Kept by your staff';

/** Why there is no amount, or what it leaves out; null when every tip is in it. */
export function missingWords(amount: ReportAmount): string | null {
  if ('hidden' in amount)
    return 'Amounts show once at least 3 of your staff are tipped. That keeps each person’s tips private.';
  if (amount.missing === null) return null;
  if (amount.missing === 'few')
    return 'A few tips from quiet days aren’t in it. That keeps each person’s tips private.';
  return `From ${reportCount(amount.missing.counted)} of ${reportCount(amount.missing.all)} tips. The rest came on quiet days, and leaving them out keeps each person’s tips private.`;
}

/** Whole naira as the screen shows it: no kobo when there is none. */
export function reportNaira(minor: string): string {
  const kobo = BigInt(minor);
  const whole = reportCount(kobo / BigInt(100));
  const rest = kobo % BigInt(100);
  return `₦${whole}${Number(rest) ? `.${String(rest).padStart(2, '0')}` : ''}`;
}

/** "₦28,150 more", "The same"; null when there is nothing fair to compare. */
export function amountChange(
  now: ReportAmount,
  before: string | null,
): string | null {
  if (before === null || !('totalMinor' in now) || now.missing !== null)
    return null;
  const by = BigInt(now.totalMinor) - BigInt(before);
  if (by === BigInt(0)) return 'The same';
  return by > BigInt(0)
    ? `${reportNaira(String(by))} more`
    : `${reportNaira(String(-by))} less`;
}

/** "10 more than October", "The same as October". */
export const thanBefore = (
  change: string | null,
  report: Pick<BusinessReport, 'before'>,
): string | null =>
  change && report.before
    ? `${change} ${change === 'The same' ? 'as' : 'than'} ${reportBeforeName(report.before)}`
    : null;

/** "tipme-mama-put-2026-11.pdf", "tipme-mama-put-2026-09-to-2026-11.xlsx" */
export function reportFileName(
  business: string,
  { from, to }: Pick<BusinessReport, 'from' | 'to'>,
  kind: 'pdf' | 'xlsx',
): string {
  const name =
    business
      .normalize('NFD')
      .toLowerCase()
      .replace(/\p{M}/gu, '')
      .replace(/[^a-z0-9]+/g, '-')
      .slice(0, 40)
      .replace(/^-|-$/g, '') || 'business';
  return `tipme-${name}-${from === to ? to : `${from}-to-${to}`}.${kind}`;
}
