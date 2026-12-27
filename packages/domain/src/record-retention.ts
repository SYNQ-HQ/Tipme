/**
 * How long records are kept (owner, 27 Dec 2026). Neither period is confirmed by a lawyer yet (D-07
 * is open), so nothing uses them until staff turn on `delete_expired_records`.
 *
 * Payments: at least six years after the year of assessment the income relates to (Nigeria Tax
 * Administration Act 2025, s.31(5)). Income of one year is assessed in the next, so a payment is kept
 * to the end of the seventh year after its own. Bank and identity checks: five years after the
 * account closes (Money Laundering (Prevention and Prohibition) Act 2022, s.8).
 */
export const PAYMENT_RECORD_YEARS_AFTER_ASSESSMENT = 6;
export const BANK_CHECK_YEARS_AFTER_CLOSING = 5;

/** Lagos is UTC+1 all year. */
const LAGOS_OFFSET_MS = 3_600_000;

/** Payments made before this moment, the start of a Lagos year, are past their time. */
export function paymentRecordsExpireBefore(now: Date): Date {
  const year = new Date(now.getTime() + LAGOS_OFFSET_MS).getUTCFullYear();
  return new Date(
    Date.UTC(year - PAYMENT_RECORD_YEARS_AFTER_ASSESSMENT - 1, 0, 1) -
      LAGOS_OFFSET_MS,
  );
}

/** Accounts closed at or before this moment are past the time their bank checks are kept. */
export function bankChecksExpireBefore(now: Date): Date {
  const at = new Date(now.getTime());
  at.setUTCFullYear(at.getUTCFullYear() - BANK_CHECK_YEARS_AFTER_CLOSING);
  // 29 February has no match five years back and rolls on to 1 March: step back, never early.
  if (at.getUTCMonth() !== now.getUTCMonth()) at.setUTCDate(0);
  return at;
}
