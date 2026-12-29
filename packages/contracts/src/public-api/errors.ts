/**
 * The public API's own, frozen list of error codes (spec "Conventions"). Internal codes are mapped
 * to these and never passed through. New codes may be added in v1; none is ever renamed or removed.
 */
export const PUBLIC_API_ERROR_CODES = [
  'VALIDATION_FAILED',
  'UNAUTHENTICATED',
  'SECRET_KEY_IN_BROWSER',
  'ORIGIN_NOT_ALLOWED',
  'KEY_KIND_NOT_ALLOWED',
  'INSUFFICIENT_SCOPE',
  'PAGE_NOT_YOURS',
  'NOT_FOUND',
  'PAYLOAD_TOO_LARGE',
  'RATE_LIMITED',
  'INTERNAL_ERROR',
  'API_CLOSED',
  'DEPENDENCY_UNAVAILABLE',
  // Step 2 (test mode): checkouts and idempotency.
  'IDEMPOTENCY_KEY_REQUIRED',
  'RETURN_URL_NOT_ALLOWED',
  'AMOUNT_BELOW_MINIMUM',
  'IDEMPOTENCY_CONFLICT',
  'TOO_MANY_OPEN_CHECKOUTS',
  // Step 3 (live checkouts): a key paused for card testing.
  'KEY_PAUSED',
  // Step 8 (OAuth apps).
  'APP_SUSPENDED',
  'APP_NOT_REVIEWED',
  'GRANT_REVOKED',
  'APP_LIMIT_REACHED',
  // Fix round 1 (review of #558, I-4): an app paused on one account for card testing.
  'APP_PAUSED',
  // Step 10 (fix round 1): a revoked key, or a rolled-out one past its 24 hours.
  'KEY_REVOKED',
  // Step 9 (app fees).
  'APP_FEE_UNAVAILABLE',
  'APP_FEE_TOO_HIGH',
] as const;
export type PublicApiErrorCode = (typeof PUBLIC_API_ERROR_CODES)[number];

export const PUBLIC_API_ERRORS: Record<
  PublicApiErrorCode,
  { status: number; message: string }
> = {
  VALIDATION_FAILED: {
    status: 400,
    message: 'Some of the request is not valid. `fields` lists where.',
  },
  UNAUTHENTICATED: {
    status: 401,
    message:
      'Send a valid API key as `Authorization: Bearer <key>`. This one is missing or malformed.',
  },
  SECRET_KEY_IN_BROWSER: {
    status: 403,
    message:
      'Secret keys work only from servers. Use a publishable key in the browser, and roll this secret key: it may have leaked.',
  },
  ORIGIN_NOT_ALLOWED: {
    status: 403,
    message:
      'This publishable key is not allowed from this website. Add the origin to the key in your TipMe dashboard.',
  },
  KEY_KIND_NOT_ALLOWED: {
    status: 403,
    message: 'This kind of key cannot call this route. Use a secret key.',
  },
  INSUFFICIENT_SCOPE: {
    status: 403,
    message: 'This key does not have the permission this route needs.',
  },
  PAGE_NOT_YOURS: {
    status: 403,
    message: 'A key works only for its own account’s pages.',
  },
  NOT_FOUND: { status: 404, message: 'Nothing was found here.' },
  PAYLOAD_TOO_LARGE: {
    status: 413,
    message: 'The request body is too large.',
  },
  RATE_LIMITED: {
    status: 429,
    message:
      'Too many requests. Wait for the time in `Retry-After`, then try again.',
  },
  INTERNAL_ERROR: {
    status: 500,
    message:
      'Something went wrong on TipMe’s side. Try again; quote the request id if it keeps happening.',
  },
  API_CLOSED: {
    status: 503,
    message: 'The TipMe developer API is not open yet.',
  },
  DEPENDENCY_UNAVAILABLE: {
    status: 503,
    message: 'TipMe is briefly unavailable. Try again in a few seconds.',
  },
  IDEMPOTENCY_KEY_REQUIRED: {
    status: 400,
    message:
      'Send an `Idempotency-Key` header, up to 255 printable characters, with every POST.',
  },
  RETURN_URL_NOT_ALLOWED: {
    status: 400,
    message:
      'The `return_url` must exactly match one of the return URLs registered on this key.',
  },
  AMOUNT_BELOW_MINIMUM: {
    status: 400,
    message:
      'The amount is below this page’s minimum tip. Read the page’s `minimum_amount`.',
  },
  IDEMPOTENCY_CONFLICT: {
    status: 409,
    message:
      'This `Idempotency-Key` was already used with a different request. Use a new key for a new request.',
  },
  TOO_MANY_OPEN_CHECKOUTS: {
    status: 429,
    message:
      'This key has as many unpaid checkouts open as its plan allows. Wait until some are paid or expire, then try again.',
  },
  KEY_REVOKED: {
    status: 401,
    message:
      'This key was revoked, so it no longer works. Make a new key in your TipMe dashboard.',
  },
  KEY_PAUSED: {
    status: 403,
    message:
      'This key is paused for 24 hours because many payments from its checkouts failed in the last hour. Contact TipMe support if this is a mistake.',
  },
  APP_PAUSED: {
    status: 403,
    message:
      'This app is paused on this account for 24 hours because many payments from its checkouts failed in the last hour. Contact TipMe support if this is a mistake.',
  },
  APP_SUSPENDED: {
    status: 403,
    message:
      'TipMe has suspended this app. Its tokens no longer work. The app’s makers can contact TipMe support.',
  },
  APP_NOT_REVIEWED: {
    status: 403,
    message:
      'This app isn’t reviewed yet, so it can reach only its owner’s own live account. Send it for review in your TipMe dashboard.',
  },
  GRANT_REVOKED: {
    status: 401,
    message:
      'This connection was revoked. Send the person to TipMe to connect your app again.',
  },
  APP_LIMIT_REACHED: {
    status: 403,
    message:
      'This account has as many apps as its plan allows. Delete an app you no longer use.',
  },
  APP_FEE_UNAVAILABLE: {
    status: 422,
    message:
      'This checkout can’t carry an app fee: app fees need an app connection whose person allowed your fee, and a page where TipMe collects tips. Send the checkout without `app_fee`.',
  },
  APP_FEE_TOO_HIGH: {
    status: 422,
    message:
      'The `app_fee` is above your app’s fee setting, the fee this person allowed, or TipMe’s cap. Send a lower fee, or none to use your setting.',
  },
};

/** The developer docs. Their "Try it" may call the API from the browser, with test keys only. */
export const PUBLIC_DOCS_ORIGIN = 'https://docs.usetipme.xyz';

export const publicErrorDocUrl = (code: PublicApiErrorCode): string =>
  `${PUBLIC_DOCS_ORIGIN}/errors#${code}`;

export const isPublicApiErrorCode = (
  value: string,
): value is PublicApiErrorCode =>
  (PUBLIC_API_ERROR_CODES as readonly string[]).includes(value);

/** Every error answer. `fields` holds paths only, never values. */
export interface PublicApiErrorResponse {
  error: {
    code: PublicApiErrorCode;
    message: string;
    fields?: string[];
    request_id: string;
    doc_url: string;
  };
}
