/**
 * Public API limits by plan (spec "Limits by plan", Claude's proposal; admin-settable). These are the
 * defaults: a stored `developer_limits` row wins. Steps 1 and 2 enforce the request limits and open
 * checkouts; the other rows of the spec's table arrive with the steps that need them.
 */
export const DEVELOPER_PLANS = ['free', 'pro', 'business_pro'] as const;
export type DeveloperPlan = (typeof DEVELOPER_PLANS)[number];

export const DEVELOPER_LIMIT_NAMES = [
  'requests_per_minute',
  'requests_per_day',
  // Unpaid, unexpired checkouts one key may hold at once (spec "Limits by plan"; step 2).
  'open_checkouts',
] as const;
export type DeveloperLimitName = (typeof DEVELOPER_LIMIT_NAMES)[number];

export type DeveloperLimits = Record<DeveloperLimitName, number>;

export const DEVELOPER_LIMIT_DEFAULTS: Record<DeveloperPlan, DeveloperLimits> =
  {
    free: {
      requests_per_minute: 60,
      requests_per_day: 5_000,
      open_checkouts: 100,
    },
    pro: {
      requests_per_minute: 300,
      requests_per_day: 50_000,
      open_checkouts: 1_000,
    },
    business_pro: {
      requests_per_minute: 600,
      requests_per_day: 200_000,
      open_checkouts: 2_000,
    },
  };

/** Test mode: the same for everyone, so a Free developer can build everything first. */
export const TEST_MODE_REQUESTS_PER_MINUTE = 60;

/**
 * Calls one address may make a minute, counted before any key is looked up, so made-up keys can't
 * turn into database reads. Twice the highest plan's minute limit: one server calling for a Business
 * Pro account, with its publishable traffic beside it, stays under it.
 */
export const PUBLIC_API_REQUESTS_PER_IP_PER_MINUTE = 1_200;

/** What a stored limit may be. */
export const DEVELOPER_LIMIT_BOUNDS = { min: 1, max: 1_000_000 } as const;
