/*
 * Public API step 10's list values and words (Ops → Developers, boards O1–O4), kept apart from the
 * shared lists as giving-route-copy.ts is: its serious action joins `SERIOUS_ACTIONS` by a spread in
 * ops-catalogue.ts. No zod: client pages import it.
 *
 * Each record is typed against its list, so a value added without its words or permission fails
 * typecheck.
 */
import type { OpsPermission } from './ops-catalogue.js';
import type { DeveloperLimitName, DeveloperPlan } from './public-api/limits.js';

/** Changing one plan's API limit (decision 5): two people, like `plan_fees.change`. */
export const DEVELOPER_LIMITS_CHANGE = 'developer_limits.change';

export const DEVELOPER_OPS_SERIOUS_ACTIONS = [DEVELOPER_LIMITS_CHANGE] as const;
export const DEVELOPER_OPS_SERIOUS_ACTION_WORDS = {
  'developer_limits.change': 'Change an API limit for a plan',
} as const satisfies Record<
  (typeof DEVELOPER_OPS_SERIOUS_ACTIONS)[number],
  string
>;
export const DEVELOPER_OPS_SERIOUS_ACTION_PERMISSIONS = {
  'developer_limits.change': 'developers.manage',
} as const satisfies Record<
  (typeof DEVELOPER_OPS_SERIOUS_ACTIONS)[number],
  OpsPermission
>;

/** The plans as the Limits page names them. */
export const DEVELOPER_PLAN_LABELS: Record<DeveloperPlan, string> = {
  free: 'Free',
  pro: 'Pro',
  business_pro: 'Business Pro',
};

/** Each limit as the Limits page (board O3) and the approval's words name it. */
export const DEVELOPER_LIMIT_LABELS: Record<DeveloperLimitName, string> = {
  requests_per_minute: 'Calls a minute (live)',
  requests_per_day: 'Calls a day (live)',
  checkouts_per_hour: 'Live checkouts an hour, per account',
  open_checkouts: 'Unpaid checkouts open at once, per key',
  failed_payments_per_hour: 'Failed payments an hour before a key pauses',
  live_secret_keys: 'Live secret keys',
  live_publishable_keys: 'Live publishable keys',
  webhook_endpoints: 'Live webhook endpoints',
  // Step 8's limit, after the board was drawn: shown as one more row.
  oauth_apps: 'Connected apps a developer may own',
};

/** The board's order of rows (O3), then step 8's. */
export const DEVELOPER_LIMIT_ORDER: readonly DeveloperLimitName[] = [
  'requests_per_minute',
  'requests_per_day',
  'checkouts_per_hour',
  'open_checkouts',
  'failed_payments_per_hour',
  'live_secret_keys',
  'live_publishable_keys',
  'webhook_endpoints',
  'oauth_apps',
];
