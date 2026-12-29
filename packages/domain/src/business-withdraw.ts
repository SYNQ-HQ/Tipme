// What a business may withdraw in a Lagos day (owner, 28 Dec 2026).

/** ₦2,000,000: every business's limit, unless staff raised its own. */
export const BUSINESS_DAILY_LIMIT_MINOR = 200_000_000n;
/** ₦50,000,000: the most staff can raise one business to, as for an organisation. */
export const BUSINESS_DAILY_LIMIT_MAX_MINOR = 5_000_000_000n;

/** Whether staff may give one business this limit: above everyone's, and no more than the most. */
export const businessDailyLimitAllowed = (minor: bigint): boolean =>
  minor > BUSINESS_DAILY_LIMIT_MINOR && minor <= BUSINESS_DAILY_LIMIT_MAX_MINOR;
