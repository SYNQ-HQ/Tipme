import { z } from 'zod';
import { RETURN_URLS_PER_KEY } from './checkouts.js';
import {
  API_KEY_KINDS,
  API_KEY_MODES,
  type ApiKeyKind,
  type ApiKeyMode,
} from './keys.js';
import type { DeveloperLimits, DeveloperPlan } from './limits.js';
import { PUBLIC_API_SCOPES, PUBLISHABLE_SCOPES } from './scopes.js';

/**
 * The developer dashboard's own routes (public API step 6a; spec "Developer dashboard screens"):
 * signed-in app API routes under `/v1/me/developer/…`, never on the public host (spec "Stays
 * internal": keys are managed only in the dashboard in v1). Pure code: no Node or browser runtime.
 */

/**
 * After a roll, the old key keeps working this long unless it is stopped now (owner, 18 Dec 2026). One
 * such key at a time per account, mode and kind (review of #542, I1).
 */
export const API_KEY_ROLL_OVERLAP_MS = 24 * 3_600_000;

const emailCode = z.string().regex(/^\d{6}$/);
const modeQuery = z.object({ mode: z.enum(API_KEY_MODES) }).strict();

/** `GET /v1/me/developer/keys?mode=`, and the other reads that take only a mode. */
export const developerModeQuerySchema = modeQuery;

/**
 * `POST /v1/me/developer/keys`. A live key needs the code emailed by `POST …/keys/code` (owner, 18 Dec
 * 2026); a test key takes none. Publishable keys may only have the publishable scopes, and only they
 * list websites.
 */
export const apiKeyCreateSchema = z
  .object({
    name: z.string().trim().min(1).max(60),
    mode: z.enum(API_KEY_MODES),
    kind: z.enum(API_KEY_KINDS),
    scopes: z
      .array(z.enum(PUBLIC_API_SCOPES))
      .min(1)
      .max(PUBLIC_API_SCOPES.length),
    allowedOrigins: z.array(z.string().max(255)).max(20).optional(),
    returnUrls: z.array(z.string()).max(RETURN_URLS_PER_KEY).optional(),
    emailCode: emailCode.optional(),
  })
  .strict()
  .superRefine((body, ctx) => {
    if (body.mode === 'live' && body.emailCode === undefined)
      ctx.addIssue({ code: 'custom', path: ['emailCode'], message: 'needed' });
    if (body.mode === 'test' && body.emailCode !== undefined)
      ctx.addIssue({ code: 'custom', path: ['emailCode'], message: 'unused' });
    if (
      body.kind === 'publishable' &&
      !body.scopes.every((s) =>
        (PUBLISHABLE_SCOPES as readonly string[]).includes(s),
      )
    )
      ctx.addIssue({ code: 'custom', path: ['scopes'], message: 'kind' });
    if (body.kind === 'secret' && (body.allowedOrigins?.length ?? 0) > 0)
      ctx.addIssue({
        code: 'custom',
        path: ['allowedOrigins'],
        message: 'kind',
      });
  });
export type ApiKeyCreateRequest = z.input<typeof apiKeyCreateSchema>;

/** What happens to the old key on a roll (board D2.10). */
export const API_KEY_ROLL_OLD = ['keep_24h', 'stop_now'] as const;
export type ApiKeyRollOld = (typeof API_KEY_ROLL_OLD)[number];

/** `POST /v1/me/developer/keys/:id/roll`. Rolling a live key makes a live key, so it needs the code. */
export const apiKeyRollSchema = z
  .object({
    old: z.enum(API_KEY_ROLL_OLD).default('keep_24h'),
    emailCode: emailCode.optional(),
  })
  .strict();
export type ApiKeyRollRequest = z.input<typeof apiKeyRollSchema>;

export const API_KEY_STATUSES = ['active', 'expiring', 'revoked'] as const;
export type ApiKeyStatus = (typeof API_KEY_STATUSES)[number];

/** A key as the dashboard shows it: never the key, never its hash. */
export interface ApiKeyView {
  /** `key_…`. */
  id: string;
  name: string;
  mode: ApiKeyMode;
  kind: ApiKeyKind;
  /** `tm_live_sk_` and the like: with `last4`, all of a key the dashboard ever shows again. */
  prefix: string;
  last4: string;
  scopes: string[];
  allowedOrigins: string[];
  returnUrls: string[];
  status: ApiKeyStatus;
  createdAt: string;
  lastUsedAt: string | null;
  /** Card testing: until when it starts no live checkout; null once passed. */
  pausedUntil: string | null;
  /** A rolled-out key still working: when it stops. */
  expiresAt: string | null;
  /** When it stopped: revoked, or a rolled-out key's end. */
  revokedAt: string | null;
}

/** Made or rolled: the whole key, answered this once. */
export interface ApiKeyWithSecret extends ApiKeyView {
  key: string;
}

/** A roll's answer: the new key (once) and the old key as it now stands. */
export interface ApiKeyRolled extends ApiKeyWithSecret {
  previous: ApiKeyView;
}

/**
 * The routes the request log can hold: the public app's own, as `request.route.path` writes them
 * (`/v1/pages/:handle`). Health is never logged (no key). A test keeps this equal to the public
 * OpenAPI file.
 */
export const PUBLIC_API_LOGGED_ROUTES = [
  '/v1/me',
  '/v1/pages/:handle',
  '/v1/checkouts',
  '/v1/checkouts/:id',
  '/v1/tips',
  '/v1/tips/:id',
  '/v1/balance',
  '/v1/payouts',
  '/v1/events',
  '/v1/events/:id',
] as const;

export const REQUEST_LOG_STATUS_CLASSES = ['2xx', '4xx', '5xx'] as const;
export type RequestLogStatusClass = (typeof REQUEST_LOG_STATUS_CLASSES)[number];

/**
 * `today` is the UTC day (from 1:00 am Lagos), the day the daily limit counts (review of #542, M1);
 * the others are the last 7 or 30 days.
 */
export const REQUEST_LOG_WINDOWS = ['today', '7d', '30d'] as const;
export type RequestLogWindow = (typeof REQUEST_LOG_WINDOWS)[number];

/** `GET /v1/me/developer/requests`. */
export const requestLogQuerySchema = z
  .object({
    mode: z.enum(API_KEY_MODES),
    key: z
      .string()
      .regex(/^key_[0-9A-Za-z]{24}$/)
      .optional(),
    status: z.enum(REQUEST_LOG_STATUS_CLASSES).optional(),
    route: z.enum(PUBLIC_API_LOGGED_ROUTES).optional(),
    window: z.enum(REQUEST_LOG_WINDOWS).default('7d'),
    requestId: z
      .string()
      .regex(/^req_[0-9A-Za-z]{24}$/)
      .optional(),
    /** The page before's `nextCursor`: its last row's time (microseconds since 1970) and id. */
    cursor: z
      .string()
      .regex(/^\d{1,17}_\d{1,18}$/)
      .optional(),
    limit: z.coerce.number().int().min(1).max(100).default(50),
  })
  .strict();
export type RequestLogQuery = z.input<typeof requestLogQuerySchema>;

export interface RequestLogRow {
  at: string;
  method: string;
  /** The route pattern, never the URL. */
  route: string;
  status: number;
  requestId: string;
  durationMs: number;
  /** The key that called; null for an OAuth app's call (step 8), which shows the app instead. */
  key: { id: string; name: string; kind: ApiKeyKind; last4: string } | null;
  /** The app (its client id and name) that called for this account, or null for a key's call. */
  app: { id: string; name: string } | null;
}

export interface RequestLogPage {
  requests: RequestLogRow[];
  nextCursor: string | null;
}

/** The last 30 days in one mode (board D4's stamps). */
export interface RequestLogSummary {
  calls: number;
  refused: number;
  errors: number;
}

/** Board D1's getting-started steps, from real data. */
export interface DeveloperOverview {
  /** Which modes answer now: test while `developer_test_mode` is on, live while `developer_api` is. */
  modes: Record<ApiKeyMode, boolean>;
  /** Connect with TipMe (step 8): Developers → Apps shows while the `oauth_apps` switch is on. */
  oauthApps: boolean;
  steps: {
    testKey: boolean;
    testCall: boolean;
    testCheckoutPaid: boolean;
    testEndpoint: boolean;
    liveKey: boolean;
  };
}

/** Calls counted by the public app for one kind of key; null when the counter can't be read. */
export type KindCounts = Record<ApiKeyKind, number> | null;

/** Board D5. */
export interface DeveloperUsage {
  mode: ApiKeyMode;
  plan: DeveloperPlan;
  /** Every plan's limits, stored rows winning (the board's table). */
  plans: Record<DeveloperPlan, DeveloperLimits>;
  /** Test mode's minute limit, the same for every plan. */
  testRequestsPerMinute: number;
  testWebhookEndpoints: number;
  thisMinute: KindCounts;
  /** Live only: today's (UTC day) calls; null in test mode or when unreadable. */
  today: KindCounts;
  /** Live only: when today's count starts again. */
  todayResetsAt: string | null;
  /** Live only: the account's live checkouts in the last hour (the `checkouts_per_hour` limit). */
  checkoutsThisHour: number;
  /** Working live keys counted against the plan (a key in its last 24 hours after a roll isn't). */
  liveSecretKeys: number;
  livePublishableKeys: number;
  /** In this mode, not deleted. */
  webhookEndpoints: number;
  /** This UTC month's rows in the request log for this mode (refusals sampled; 30 days kept). */
  monthCalls: number;
}
