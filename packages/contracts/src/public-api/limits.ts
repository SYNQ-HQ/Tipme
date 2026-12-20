/**
 * Public API limits by plan (spec "Limits by plan", Claude's proposal; admin-settable). These are the
 * defaults: a stored `developer_limits` row wins. Steps 1 to 3 enforce the request limits, open checkouts,
 * live checkouts per hour and the card-testing pause; step 4 the live secret keys per account; step 5
 * the live webhook endpoints; the other rows of the spec's table arrive with the steps that need them.
 */
export const DEVELOPER_PLANS = ['free', 'pro', 'business_pro'] as const;
export type DeveloperPlan = (typeof DEVELOPER_PLANS)[number];

export const DEVELOPER_LIMIT_NAMES = [
  'requests_per_minute',
  'requests_per_day',
  // Unpaid, unexpired checkouts one key may hold at once (spec "Limits by plan"; step 2), counted over
  // the key's roll chain (step 6a).
  'open_checkouts',
  // Live checkouts one account may make in an hour (spec "Limits by plan": the row isn't per key;
  // step 6a, review of #542).
  'checkouts_per_hour',
  // Card testing (spec "Abuse and security"; step 3): failed payments from one key's live checkouts in
  // an hour, counted over its roll chain (step 6a), before the key is paused. The spec gives no number: Claude's proposal, admin-settable.
  'failed_payments_per_hour',
  // Live secret keys one account may hold, revoked ones not counted (spec "Limits by plan"; owner,
  // 17 Dec 2026): so new keys can't be made to dodge the card-testing pause.
  'live_secret_keys',
  // Live publishable keys one account may hold, counted apart from secret keys (review of #542, I1):
  // publishable keys make checkouts too, so more of them would multiply the per-key budgets.
  'live_publishable_keys',
  // Live webhook endpoints one account may have (spec "Limits by plan"; owner, 16 Dec 2026: Free 1).
  'webhook_endpoints',
  // OAuth apps one account may own, deleted ones not counted (spec "Limits by plan"; step 8).
  'oauth_apps',
] as const;
export type DeveloperLimitName = (typeof DEVELOPER_LIMIT_NAMES)[number];

export type DeveloperLimits = Record<DeveloperLimitName, number>;

export const DEVELOPER_LIMIT_DEFAULTS: Record<DeveloperPlan, DeveloperLimits> =
  {
    free: {
      requests_per_minute: 60,
      requests_per_day: 5_000,
      open_checkouts: 100,
      checkouts_per_hour: 60,
      failed_payments_per_hour: 10,
      live_secret_keys: 2,
      live_publishable_keys: 2,
      webhook_endpoints: 1,
      oauth_apps: 1,
    },
    pro: {
      requests_per_minute: 300,
      requests_per_day: 50_000,
      open_checkouts: 1_000,
      checkouts_per_hour: 600,
      failed_payments_per_hour: 25,
      live_secret_keys: 10,
      live_publishable_keys: 10,
      webhook_endpoints: 5,
      oauth_apps: 5,
    },
    business_pro: {
      requests_per_minute: 600,
      requests_per_day: 200_000,
      open_checkouts: 2_000,
      checkouts_per_hour: 1_200,
      failed_payments_per_hour: 50,
      live_secret_keys: 20,
      live_publishable_keys: 20,
      webhook_endpoints: 10,
      oauth_apps: 10,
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
