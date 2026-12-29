import { z } from 'zod';
import { API_KEY_MODES, type ApiKeyMode } from './keys.js';

/**
 * Outgoing webhooks (spec 2026-12-16-public-api-design, "Webhooks (outgoing, new)"; step 5). An
 * endpoint belongs to one account and one mode: test endpoints get test events only, live endpoints
 * live events only. Endpoints are managed in the dashboard (signed in), never through the public API
 * in v1 (spec "Stays internal"). Pure code: no Node or browser runtime needed.
 */

/** The header every delivery carries: `t=<unix seconds>,v1=<hex HMAC-SHA256 of "<t>.<raw body>">`. */
export const WEBHOOK_SIGNATURE_HEADER = 'TipMe-Signature';
/**
 * The body's version, on every delivery (resends and pings too), so a later change to the body's
 * shape can be told apart (owner, 18 Dec 2026). The body is the event exactly as
 * `GET /v1/events/{id}` shows it, its object as it was when the event was sent.
 */
export const WEBHOOK_VERSION_HEADER = 'TipMe-Webhook-Version';
/**
 * Bumping this needs a delivery-stored version first: the worker sets the header at send time, but a
 * body is frozen at fan-out, so a retry or Resend of an old body would carry the new label.
 */
export const WEBHOOK_VERSION = '2026-12-16';
/** How far from now a receiver should accept `t` (the mock provider's five minutes). */
export const WEBHOOK_TOLERANCE_SECONDS = 300;
/** Signing secrets: this prefix and 32 random bytes in base62 (43 characters). */
export const WEBHOOK_SECRET_PREFIX = 'tm_whsec_';
export const WEBHOOK_SECRET_PATTERN = /^tm_whsec_[0-9A-Za-z]{43}$/;
/** After a roll, the old secret still signs (a second `v1`) for this long. */
export const WEBHOOK_SECRET_OVERLAP_MS = 24 * 3_600_000;

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
/**
 * Waits before each retry, after the first try (spec "Retries"): about three days in all, then the
 * delivery is failed.
 */
export const WEBHOOK_RETRY_DELAYS_MS = [
  MINUTE,
  5 * MINUTE,
  30 * MINUTE,
  2 * HOUR,
  6 * HOUR,
  12 * HOUR,
  24 * HOUR,
  24 * HOUR,
] as const;
/** The first try plus one per retry. */
export const WEBHOOK_MAX_ATTEMPTS = WEBHOOK_RETRY_DELAYS_MS.length + 1;
/** An endpoint failing every delivery for this long is turned off and its owner emailed. */
export const WEBHOOK_DISABLE_AFTER_MS = 3 * 24 * HOUR;
/** The whole of one try: connect, send and answer (spec "Safety"). */
export const WEBHOOK_TIMEOUT_MS = 10_000;
/** Bytes of an answer read and kept (spec "Safety": nothing beyond the first 1 KB). */
export const WEBHOOK_RESPONSE_KEEP_BYTES = 1_024;
/** The delivery log's age (spec "Log and replay"). */
export const WEBHOOK_LOG_DAYS = 30;
/** Test endpoints per account: the same for every plan (Claude's proposal; the spec has no number). */
export const TEST_MODE_WEBHOOK_ENDPOINTS = 5;
export const WEBHOOK_URL_MAX_LENGTH = 2_048;
export const WEBHOOK_EVENTS_PER_ENDPOINT = 20;
/**
 * "Send a test event" (owner, 18 Dec 2026; step 6a): a delivery to one test endpoint, whatever events
 * it chose. It carries no object (`data.object` is null). Never written to the events tables, so
 * `GET /v1/events` never lists it.
 */
export const WEBHOOK_TEST_EVENT_TYPE = 'ping';
/**
 * Test events one account may send a UTC day (review of #542, M6), on top of 10 a minute: a ping is
 * tried once, never retried, so TipMe's worker can't be made to call a chosen URL without end.
 */
export const WEBHOOK_TEST_EVENTS_PER_DAY = 200;
/** Every event, now and later. */
export const WEBHOOK_ALL_EVENTS = '*';
/**
 * An event name: dotted lower-case words (`checkout.expired`, `app.authorization.revoked`). Checked
 * by shape, not against a list, so an event type a later step adds needs no change here.
 */
export const WEBHOOK_EVENT_NAME =
  /^[a-z][a-z_]{0,39}(\.[a-z][a-z_]{0,39}){1,3}$/;

export const WEBHOOK_DELIVERY_STATUSES = [
  'pending',
  'succeeded',
  'failed',
] as const;
export type WebhookDeliveryStatus = (typeof WEBHOOK_DELIVERY_STATUSES)[number];

/** Why the last try failed: fixed words, never anything from the receiver. */
export const WEBHOOK_DELIVERY_ERRORS = [
  'timeout',
  'refused_address',
  'dns_failed',
  'connection_failed',
  'redirect',
  'http_status',
  'endpoint_disabled',
] as const;
export type WebhookDeliveryError = (typeof WEBHOOK_DELIVERY_ERRORS)[number];

/** Why a URL was refused (`WEBHOOK_URL_REFUSED`'s reason). */
export const WEBHOOK_URL_REFUSALS = ['url', 'host', 'address', 'dns'] as const;
export type WebhookUrlRefusal = (typeof WEBHOOK_URL_REFUSALS)[number];

/**
 * The URL's shape: `https` on port 443 (no other port, so the worker can't be used to scan ports), no
 * user info, no fragment, not too long. Hosts and addresses are checked
 * by the server (names, IP ranges, DNS), which this pure check can't do.
 */
export function webhookUrlShapeProblem(url: string): WebhookUrlRefusal | null {
  if (url.length > WEBHOOK_URL_MAX_LENGTH) return 'url';
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return 'url';
  }
  if (parsed.protocol !== 'https:') return 'url';
  // The URL parser drops the default port, so `:443` reads as no port.
  if (parsed.port !== '') return 'url';
  if (parsed.username || parsed.password || url.includes('#')) return 'url';
  return null;
}

const eventsSchema = z
  .array(z.string())
  .min(1)
  .max(WEBHOOK_EVENTS_PER_ENDPOINT)
  .refine(
    (events) =>
      events.length === new Set(events).size &&
      (events.length === 1 && events[0] === WEBHOOK_ALL_EVENTS
        ? true
        : events.every((event) => WEBHOOK_EVENT_NAME.test(event))),
    { message: 'events' },
  );

const urlSchema = z
  .string()
  .trim()
  .refine((url) => webhookUrlShapeProblem(url) === null, { message: 'url' });

/** The live key code (`POST /v1/me/developer/keys/code`), for a live endpoint; test ones need none. */
const emailCode = z.string().regex(/^\d{6}$/);

/** `POST /v1/me/developer/webhook-endpoints`. A live one needs `emailCode`. */
export const webhookEndpointCreateSchema = z
  .object({
    mode: z.enum(API_KEY_MODES),
    url: urlSchema,
    /** Event names, or `["*"]` for every event (the default). */
    events: eventsSchema.default([WEBHOOK_ALL_EVENTS]),
    description: z.string().trim().max(100).optional(),
    emailCode: emailCode.optional(),
  })
  .strict();
export type WebhookEndpointCreateRequest = z.input<
  typeof webhookEndpointCreateSchema
>;

/** `PATCH /v1/me/developer/webhook-endpoints/:id`: at least one field. A live one's new address needs `emailCode`. */
export const webhookEndpointUpdateSchema = z
  .object({
    url: urlSchema.optional(),
    events: eventsSchema.optional(),
    description: z.string().trim().max(100).optional(),
    /** `true` turns a turned-off endpoint back on (and starts its failure clock again). */
    enabled: z.boolean().optional(),
    emailCode: emailCode.optional(),
  })
  .strict()
  .refine((body) => Object.keys(body).some((key) => key !== 'emailCode'), {
    message: 'empty',
  });
export type WebhookEndpointUpdateRequest = z.input<
  typeof webhookEndpointUpdateSchema
>;

/** `POST …/webhook-endpoints/:id/roll-secret`: a live one needs `emailCode`; a test one takes no body. */
export const webhookSecretRollSchema = z
  .object({ emailCode: emailCode.optional() })
  .strict()
  .nullish();

/** `GET …/webhook-endpoints?mode=`. */
export const webhookEndpointListQuerySchema = z
  .object({ mode: z.enum(API_KEY_MODES) })
  .strict();

export interface WebhookEndpointView {
  /** `we_…`. */
  id: string;
  mode: ApiKeyMode;
  url: string;
  events: string[];
  description: string | null;
  enabled: boolean;
  /**
   * Why TipMe turned it off: `failing` after three days of failures, `recovered` when the account was
   * recovered. `null` while on, and when its owner turned it off.
   */
  disabledReason: 'failing' | 'recovered' | null;
  /**
   * When it was turned off, by its owner or by TipMe; `null` while on, and for an endpoint turned
   * off before this was recorded (19 Dec 2026).
   */
  disabledAt: string | null;
  /** The signing secret's last 4 characters, or `null` when not known. Never the secret. */
  secretLast4: string | null;
  /** The end of the old secret's overlap after a roll, or null. */
  previousSecretUntil: string | null;
  createdAt: string;
}

/** Made or rolled: the signing secret, shown this once. */
export interface WebhookEndpointWithSecret extends WebhookEndpointView {
  secret: string;
}

export interface WebhookDeliveryView {
  /** `whd_…`. */
  id: string;
  eventId: string;
  eventType: string;
  status: WebhookDeliveryStatus;
  attempts: number;
  lastAttemptAt: string | null;
  lastStatusCode: number | null;
  lastError: WebhookDeliveryError | null;
  /** The first 1 KB of the last answer, as text. */
  lastResponse: string | null;
  nextAttemptAt: string | null;
  createdAt: string;
}
