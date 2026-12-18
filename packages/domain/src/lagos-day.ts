const LONG_MONTHS = [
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

/**
 * "20 December": the Lagos calendar day of `at` (Lagos is UTC+1 all year). The one place the date
 * a recipient is given to add their bank by is worded, so the reminder email and Home agree.
 */
export function lagosDayWords(at: Date): string {
  const local = new Date(at.getTime() + 3_600_000);
  return `${local.getUTCDate()} ${LONG_MONTHS[local.getUTCMonth()]}`;
}
