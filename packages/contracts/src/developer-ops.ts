import { z } from 'zod';
import { opsReasonSchema } from './ops.js';
import type { ApiKeyKind, ApiKeyMode } from './public-api/keys.js';
import {
  DEVELOPER_LIMIT_BOUNDS,
  DEVELOPER_LIMIT_NAMES,
  DEVELOPER_PLANS,
  type DeveloperLimitName,
  type DeveloperPlan,
} from './public-api/limits.js';
import type { PublicApiScope } from './public-api/scopes.js';

/*
 * Public API step 10: Ops → Developers (boards O1–O4). Overview, key lookup and staff revoke,
 * limits per plan (serious action `developer_limits.change`, words in developer-ops-copy.ts) and
 * key-leak alerts. Staff never see or send a whole key: the lookup takes how a key starts and its
 * last four, or its public id, and the page refuses to send anything shaped like a key.
 */

/** How a key starts, as the lookup's picker offers it (decision 4). */
export const KEY_LOOKUP_STARTS = [
  'tm_live_sk_',
  'tm_live_pk_',
  'tm_test_sk_',
  'tm_test_pk_',
] as const;
export type KeyLookupStart = (typeof KEY_LOOKUP_STARTS)[number];

/** A key's public id: `key_` and 24 base62 characters. */
export const API_KEY_PUBLIC_ID_PATTERN = /^key_[0-9A-Za-z]{24}$/;

/**
 * `GET v1/ops/developers/keys`: a start and last four (case-sensitive), or a key id, never both.
 * At most 20 keys come back, newest first.
 */
export const opsKeyLookupQuerySchema = z.union([
  z
    .object({
      start: z.enum(KEY_LOOKUP_STARTS),
      last4: z.string().regex(/^[0-9A-Za-z]{4}$/),
    })
    .strict(),
  z.object({ keyId: z.string().regex(API_KEY_PUBLIC_ID_PATTERN) }).strict(),
]);
export type OpsKeyLookupQuery = z.infer<typeof opsKeyLookupQuerySchema>;
export const OPS_KEY_LOOKUP_MAX = 20;

const WHOLE_KEY = /tm_(test|live)_(sk|pk)_[0-9A-Za-z]{10,}/;

/**
 * True for text holding a key, or most of one (a start and 10 or more characters after it), broken
 * checksum or not. The lookup page clears such input and sends nothing (decision 4).
 */
export const looksLikeWholeKey = (text: string): boolean =>
  WHOLE_KEY.test(text);

export const OPS_KEY_REVOKE_REASONS = ['leaked', 'abuse', 'other'] as const;
export type OpsKeyRevokeReason = (typeof OPS_KEY_REVOKE_REASONS)[number];

/**
 * Why a key was revoked by someone other than its owner: staff's words, GitHub's report, or the
 * account was recovered.
 */
export const API_KEY_REVOKED_REASONS = [
  ...OPS_KEY_REVOKE_REASONS,
  'github',
  'recovered',
] as const;
export type ApiKeyRevokedReason = (typeof API_KEY_REVOKED_REASONS)[number];

export const OPS_KEY_NOTE_MAX = 500;

/** `POST v1/ops/developers/keys/:keyId/revoke` (decision 3): one person, a reason, a fresh code. */
export const opsKeyRevokeSchema = z
  .object({
    reason: z.enum(OPS_KEY_REVOKE_REASONS),
    note: z.string().trim().min(1).max(OPS_KEY_NOTE_MAX),
  })
  .strict();
export type OpsKeyRevokeRequest = z.infer<typeof opsKeyRevokeSchema>;

export const OPS_OVERVIEW_WINDOWS = ['24h', '7d'] as const;
export type OpsOverviewWindow = (typeof OPS_OVERVIEW_WINDOWS)[number];

/** `GET v1/ops/developers/overview` (decision 10). */
export const opsDeveloperOverviewQuerySchema = z
  .object({
    window: z.enum(OPS_OVERVIEW_WINDOWS).default('24h'),
    mode: z.enum(['live', 'test']).default('live'),
  })
  .strict();
export type OpsDeveloperOverviewQuery = z.infer<
  typeof opsDeveloperOverviewQuerySchema
>;

export const OPS_KEY_STATES = [
  'working',
  'paused',
  'revoked',
  'expired',
] as const;
export type OpsKeyState = (typeof OPS_KEY_STATES)[number];

/** One key as staff see it: never the key, only how it starts and its last four. */
export interface OpsKeyRow {
  keyId: string;
  name: string;
  start: KeyLookupStart;
  last4: string;
  mode: ApiKeyMode;
  kind: ApiKeyKind;
  ownerHandle: string | null;
  /** The owner's account, for People and its audited email reveal (board O2 "Reveal…"). */
  ownerUserId: string;
  /** The owner's sign-in email, masked ("a•••@example.com"); null when there is none. */
  ownerEmail: string | null;
  /** Calls, errors (4xx and 5xx), checkouts made and paid: the overview's window, else 24 hours. */
  calls: number;
  errors: number;
  checkouts: number;
  paid: number;
  paused: boolean;
  pausedUntil: string | null;
  state: OpsKeyState;
  scopes: PublicApiScope[];
  madeAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
  /** Set when staff or GitHub revoked it; null when its owner did (or it was rolled out). */
  revokedReason: ApiKeyRevokedReason | null;
  /** The staff member who revoked it, masked ("Staff" without an email); null when its owner or GitHub's report did. */
  revokedBy: string | null;
  /** While paused: the staff issue its pause opened, if any (board O2 "Open the issue"). */
  issueId: string | null;
  /** A staff revoke's note, as the audit log keeps it; null otherwise. */
  revokedNote: string | null;
  /** The owner was emailed about a staff revoke. */
  revokeEmailed: boolean;
}

/** A connected app by calls (from step 8's tables). */
export interface OpsOverviewAppRow {
  clientId: string;
  name: string;
  ownerHandle: string | null;
  reviewed: boolean;
  calls: number;
  errors: number;
}

/** A live webhook endpoint whose last deliveries failed, or which TipMe turned off. */
export interface OpsEndpointRow {
  url: string;
  ownerHandle: string | null;
  mode: ApiKeyMode;
  failingSince: string | null;
  disabledAt: string | null;
  disabledReason: string | null;
  /** The last delivery attempt's HTTP status, or TipMe's own word for it (`timeout`…). */
  lastStatusCode: number | null;
  lastError: string | null;
}

export interface OpsDeveloperOverview {
  window: OpsOverviewWindow;
  mode: ApiKeyMode;
  calls: number;
  errors: number;
  /** Errors per 10,000 calls (0 when there were no calls). */
  errorRateBps: number;
  liveKeysWorking: number;
  topKeys: OpsKeyRow[];
  topApps: OpsOverviewAppRow[];
  failingEndpoints: OpsEndpointRow[];
  alerts: {
    notHandled: number;
    last30Days: number;
    github: number;
    browser: number;
    alreadyRevoked: number;
  };
  /** Whether the switch for this mode is on (`developer_api` for live, `developer_test_mode` for test). */
  open: boolean;
  countedAt: string;
}

/** `POST v1/ops/developers/limits` (decision 5): one limit; `value: null` goes back to the default. */
export const opsDeveloperLimitsChangeSchema = opsReasonSchema
  .extend({
    plan: z.enum(DEVELOPER_PLANS),
    name: z.enum(DEVELOPER_LIMIT_NAMES),
    value: z
      .number()
      .int()
      .min(DEVELOPER_LIMIT_BOUNDS.min)
      .max(DEVELOPER_LIMIT_BOUNDS.max)
      .nullable(),
    confirmLargeChange: z.literal(true).optional(),
  })
  .strict();
export type OpsDeveloperLimitsChangeRequest = z.infer<
  typeof opsDeveloperLimitsChangeSchema
>;

export interface OpsDeveloperLimitRow {
  name: DeveloperLimitName;
  value: number;
  default: number;
  changed: boolean;
}

export interface OpsDeveloperLimitChange {
  at: string;
  plan: DeveloperPlan;
  name: DeveloperLimitName;
  from: number;
  to: number;
  /** Who: staff emails, masked (as step 8's app history shows staff). */
  changedBy: string | null;
  approvedBy: string | null;
  reason: string;
}

/** A limit change waiting for a second person. */
export interface OpsDeveloperLimitWaiting {
  requestId: string;
  plan: DeveloperPlan;
  name: DeveloperLimitName;
  from: number;
  to: number;
  reason: string;
  requestedBy: string;
  requestedAt: string;
  /** The reader asked for it: they may cancel it, and someone else approves it. */
  mine: boolean;
}

/** `GET v1/ops/developers/limits`. */
export interface OpsDeveloperLimits {
  plans: Record<DeveloperPlan, OpsDeveloperLimitRow[]>;
  history: OpsDeveloperLimitChange[];
  waiting: OpsDeveloperLimitWaiting[];
  bounds: { min: number; max: number };
}

export const KEY_ALERT_KINDS = ['github', 'browser'] as const;
export type KeyAlertKind = (typeof KEY_ALERT_KINDS)[number];

export const KEY_ALERT_OUTCOMES = [
  'revoked',
  'kept_test',
  'already_revoked',
  'refused_browser',
] as const;
export type KeyAlertOutcome = (typeof KEY_ALERT_OUTCOMES)[number];

/** One leaked key: where it was found and what TipMe did (board O4). */
export interface OpsKeyAlert {
  id: string;
  kind: KeyAlertKind;
  outcome: KeyAlertOutcome;
  /** GitHub's `source` (`commit`, `content`, `gist_content`…); null for a browser call. */
  source: string | null;
  /** The public address GitHub sent; shown as text, never fetched. */
  url: string | null;
  key: {
    keyId: string;
    name: string;
    start: KeyLookupStart;
    last4: string;
    mode: ApiKeyMode;
    kind: ApiKeyKind;
    ownerHandle: string | null;
    /** For People and its audited email reveal (board O4 "Reveal…"). */
    ownerUserId: string;
    /** Masked ("a•••@example.com"); null when there is none. */
    ownerEmail: string | null;
  };
  ownerEmailed: boolean;
  foundAt: string;
  handledAt: string | null;
  handledBy: string | null;
  handledNote: string | null;
}

export const OPS_KEY_ALERT_PAGE = 50;

/**
 * Where the next page of alerts starts: the last alert's time (to the microsecond) and id, as
 * `nextBefore` gives it. Alerts from one GitHub batch share a time, so the id breaks the tie.
 */
export const OPS_KEY_ALERT_CURSOR =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** `GET v1/ops/developers/alerts`: all or only those not handled, newest first, 50 a page. */
export const opsKeyAlertListQuerySchema = z
  .object({
    show: z.enum(['all', 'not_handled']).default('all'),
    before: z.string().regex(OPS_KEY_ALERT_CURSOR).optional(),
  })
  .strict();
export type OpsKeyAlertListQuery = z.infer<typeof opsKeyAlertListQuerySchema>;

export interface OpsKeyAlertList {
  alerts: OpsKeyAlert[];
  notHandled: number;
  /** Pass as `before` for the next page; null on the last. */
  nextBefore: string | null;
}

/** `POST v1/ops/developers/alerts/:id/handled` (decision 9): an optional note. */
export const opsKeyAlertHandledSchema = z
  .object({ note: z.string().trim().max(OPS_KEY_NOTE_MAX).optional() })
  .strict();
export type OpsKeyAlertHandledRequest = z.infer<
  typeof opsKeyAlertHandledSchema
>;
