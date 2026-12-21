import { z } from 'zod';
import type { AppFeeSetting } from '../app-fees-copy.js';
import { appFeeSettingSchema, type AuthorizeFee } from './app-fees.js';
import { RETURN_URL_MAX_LENGTH } from './checkouts.js';
import { API_KEY_MODES, type ApiKeyMode } from './keys.js';
import {
  isPublicApiScope,
  PUBLIC_API_SCOPES,
  type PublicApiScope,
} from './scopes.js';

/**
 * "Connect with TipMe" (spec 2026-12-16-public-api-design, "OAuth"; public API step 8): apps that a
 * TipMe user lets into their account with the authorization code flow and PKCE (S256) for every app.
 * Authorize at usetipme.xyz/oauth/authorize (a signed-in page), tokens at open.usetipme.xyz/oauth/token.
 * Client secrets, tokens and codes are kept only as SHA-256 hashes, as API keys are.
 */

/** `app_` and 24 base62 characters: the app's public client id. Not a secret. */
export const OAUTH_CLIENT_ID_PATTERN = /^app_[0-9A-Za-z]{24}$/;

export const OAUTH_TOKEN_PREFIX = {
  access: 'tm_oat_',
  refresh: 'tm_ort_',
  secret: 'tm_cs_',
} as const;

/** Server apps get a client secret; browser and phone apps can't keep one, so PKCE alone guards them. */
export const OAUTH_APP_KINDS = ['server', 'public'] as const;
export type OAuthAppKind = (typeof OAUTH_APP_KINDS)[number];

export const APP_REVIEW_STATES = [
  'draft',
  'under',
  'rejected',
  'reviewed',
  'suspended',
] as const;
export type AppReviewState = (typeof APP_REVIEW_STATES)[number];

export const OAUTH_GRANT_REVOKE_REASONS = [
  'user',
  'app',
  'reuse',
  'deleted',
  'suspended',
  // Fix round 1 (review of #558, I-3): staff or the owner narrowed the app's scopes and none the
  // grant held is left.
  'scopes',
] as const;
export type OAuthGrantRevokeReason =
  (typeof OAUTH_GRANT_REVOKE_REASONS)[number];

/** Lifetimes (spec "Tokens", Claude's proposal). */
export const OAUTH_CODE_TTL_MS = 10 * 60_000;
export const OAUTH_ACCESS_TTL_SECONDS = 3_600;
export const OAUTH_REFRESH_TTL_MS = 90 * 86_400_000;

export const OAUTH_APP_NAME_MAX = 40;
export const OAUTH_URIS_MAX = 10;
export const OAUTH_DESCRIPTION_MAX = 1_000;
export const OAUTH_REVIEW_NOTE_MAX = 1_000;
export const OAUTH_STAFF_REASON_MAX = 500;

/** App calls a minute by review state, counted per app across all its grants (spec "Limits by plan"). */
export const OAUTH_APP_REQUESTS_PER_MINUTE = {
  unreviewed: 60,
  reviewed: 600,
  test: 60,
} as const;

/** RFC 6749 error codes, the only error shape the token and revoke endpoints answer with. */
export const OAUTH_ERRORS = [
  'invalid_request',
  'invalid_client',
  'invalid_grant',
  'unsupported_grant_type',
  'invalid_scope',
  'access_denied',
  'unsupported_response_type',
  'server_error',
] as const;
export type OAuthError = (typeof OAUTH_ERRORS)[number];

const LOOPBACK = new Set(['localhost', '127.0.0.1']);

/** Why a redirect URI can't be registered, as a word the dashboard turns into the board's text. */
export type RedirectUriProblem =
  | 'https'
  | 'localhost-only-test'
  | 'fragment'
  | 'userinfo'
  | 'not-url'
  | 'too-long';

/**
 * Redirect URIs and checkout return URLs (decision 15): matched exactly, `https` only, no fragment, no
 * user info; `http://localhost` and `http://127.0.0.1` (any port) only where test connections may use
 * them (`allowLocalhost`). The same rule as API key return URLs (checkouts.ts `returnUrlProblem`).
 */
export function validateRedirectUri(
  uri: string,
  { allowLocalhost }: { allowLocalhost: boolean },
): RedirectUriProblem | null {
  if (uri.length > RETURN_URL_MAX_LENGTH) return 'too-long';
  let parsed: URL;
  try {
    parsed = new URL(uri);
  } catch {
    return 'not-url';
  }
  if (uri.includes('#')) return 'fragment';
  if (parsed.username || parsed.password) return 'userinfo';
  if (parsed.protocol === 'https:') return null;
  if (parsed.protocol === 'http:' && LOOPBACK.has(parsed.hostname))
    return allowLocalhost ? null : 'localhost-only-test';
  return 'https';
}

const PROBLEM_WORDS: Record<RedirectUriProblem, string> = {
  https:
    'use https. http works only for http://localhost, on test connections.',
  'localhost-only-test':
    'http://localhost works only for test connections. Use https.',
  fragment: 'take off the # part.',
  userinfo: 'take out the name and password before the @.',
  'not-url': 'this isn’t a web address.',
  'too-long': 'this address is too long.',
};

/**
 * The board's message for a box of addresses, one per line ("Line 1: use https. … Line 2: take off the
 * # part."); null when every line passes. Registered addresses may use localhost (for test grants).
 */
export function redirectUriProblems(uris: readonly string[]): string | null {
  const parts = uris.flatMap((uri, i) => {
    const problem = validateRedirectUri(uri, { allowLocalhost: true });
    return problem ? [`Line ${i + 1}: ${PROBLEM_WORDS[problem]}`] : [];
  });
  return parts.length ? parts.join(' ') : null;
}

/**
 * An app logo (fix round 1): an upload the server re-encoded and gave this id to (a UUID). Served,
 * once saved on an app, at this path on the API's origin.
 */
export const APP_LOGO_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const appLogoPath = (id: string): string => `/v1/app-logos/${id}.webp`;

/**
 * "Example Books’ privacy policy", "Ledger’s privacy policy": a name ending in s takes only the
 * apostrophe (board A6).
 */
export const possessive = (name: string): string =>
  /s$/i.test(name.trim()) ? `${name.trim()}’` : `${name.trim()}’s`;

const uriList = z
  .array(z.string().min(1))
  .max(OAUTH_URIS_MAX)
  .refine((list) => new Set(list).size === list.length, {
    message: 'duplicate',
  })
  .refine((list) => redirectUriProblems(list) === null, { message: 'uris' });

const httpsUrl = z
  .string()
  .max(RETURN_URL_MAX_LENGTH)
  .refine(
    (value) => validateRedirectUri(value, { allowLocalhost: false }) === null,
    { message: 'https' },
  );

/** An app webhook: `https` and a public address only, even for test (as endpoints today). */
const webhookUrl = httpsUrl.nullable();

const scopeList = z
  .array(z.enum(PUBLIC_API_SCOPES))
  .min(1)
  .refine((list) => new Set(list).size === list.length, {
    message: 'duplicate',
  });

/** Make or edit an app (Dashboard → Developers → Apps, board A2). */
export const oauthAppInputSchema = z
  .object({
    name: z.string().trim().min(1).max(OAUTH_APP_NAME_MAX),
    logoUploadId: z.string().regex(APP_LOGO_ID_PATTERN).nullable(),
    kind: z.enum(OAUTH_APP_KINDS),
    website: httpsUrl,
    privacyUrl: httpsUrl,
    redirectUris: uriList.refine((list) => list.length >= 1, {
      message: 'at least one',
    }),
    returnUrls: uriList,
    scopes: scopeList,
    webhookUrlTest: webhookUrl,
    webhookUrlLive: webhookUrl,
    description: z.string().max(OAUTH_DESCRIPTION_MAX),
    /** Step 9 (F1): the app's own fee on each tip. Left out on a new app: no fee. */
    fee: appFeeSettingSchema.optional(),
  })
  .strict();
export type OAuthAppInput = z.infer<typeof oauthAppInputSchema>;

const emailCode = z.string().regex(/^\d{6}$/);

/**
 * Make an app. A server app gets a client secret that also works for live connections, so making one
 * needs the code emailed by `POST /v1/me/developer/keys/code`, like a live key (fix round 1, I-1). So
 * does making any app with a live webhook address, which gets connected accounts' live events (fix
 * round 2).
 */
export const oauthAppCreateSchema = oauthAppInputSchema
  .extend({ emailCode: emailCode.optional() })
  .strict();
export type OAuthAppCreate = z.infer<typeof oauthAppCreateSchema>;

/**
 * An edit: any of the fields, except the kind (a server app can't lose its secret by an edit). Adding
 * or changing the live webhook address needs `emailCode`, the live key code (fix round 2).
 */
export const oauthAppUpdateSchema = oauthAppInputSchema
  .omit({ kind: true })
  .partial()
  .extend({ emailCode: emailCode.optional() })
  .strict();
export type OAuthAppUpdate = z.infer<typeof oauthAppUpdateSchema>;

/** The fields staff review: after approval, edits to these wait as a revision (decision 5). */
export const OAUTH_REVIEWED_FIELDS = [
  'name',
  'logoUploadId',
  'website',
  'privacyUrl',
  'redirectUris',
  'returnUrls',
  'scopes',
] as const satisfies readonly (keyof OAuthAppInput)[];

const base64url = /^[A-Za-z0-9_-]+$/;

/** `GET /oauth/authorize`'s query (RFC 6749 4.1.1 and RFC 7636), plus TipMe's `mode`. */
export const authorizeQuerySchema = z.object({
  response_type: z.literal('code'),
  client_id: z.string().regex(OAUTH_CLIENT_ID_PATTERN),
  redirect_uri: z.string().min(1).max(RETURN_URL_MAX_LENGTH),
  scope: z
    .string()
    .max(500)
    .transform((value) => value.split(' ').filter(Boolean))
    .refine((list) => list.length >= 1 && list.every(isPublicApiScope), {
      message: 'scope',
    })
    .transform(
      (list) => [...new Set(list)] as (typeof PUBLIC_API_SCOPES)[number][],
    ),
  state: z.string().min(1).max(500),
  code_challenge: z.string().min(43).max(128).regex(base64url),
  code_challenge_method: z.literal('S256'),
  mode: z.enum(API_KEY_MODES).default('live'),
});
export type AuthorizeQuery = z.infer<typeof authorizeQuerySchema>;

/** `POST /oauth/token`, form-encoded (RFC 6749 4.1.3 and 6). Client auth is read apart. */
export const tokenRequestSchema = z.discriminatedUnion('grant_type', [
  z.object({
    grant_type: z.literal('authorization_code'),
    code: z.string().min(1).max(200),
    redirect_uri: z.string().min(1).max(RETURN_URL_MAX_LENGTH),
    code_verifier: z
      .string()
      .min(43)
      .max(128)
      .regex(/^[A-Za-z0-9._~-]+$/),
    client_id: z.string().optional(),
    client_secret: z.string().optional(),
  }),
  z.object({
    grant_type: z.literal('refresh_token'),
    refresh_token: z.string().min(1).max(200),
    client_id: z.string().optional(),
    client_secret: z.string().optional(),
  }),
]);
export type TokenRequest = z.infer<typeof tokenRequestSchema>;

/** The token answer (RFC 6749 5.1) with the connected account's id and the grant's mode. */
export const tokenResponseSchema = z.object({
  access_token: z.string(),
  token_type: z.literal('Bearer'),
  expires_in: z.literal(OAUTH_ACCESS_TTL_SECONDS),
  refresh_token: z.string(),
  scope: z.string(),
  account: z.string().regex(/^acct_[0-9A-Za-z]{24}$/),
  mode: z.enum(API_KEY_MODES),
});
export type TokenResponse = z.infer<typeof tokenResponseSchema>;

/** `POST /oauth/revoke` (RFC 7009). */
export const revokeRequestSchema = z.object({
  token: z.string().min(1).max(200),
  token_type_hint: z.enum(['access_token', 'refresh_token']).optional(),
  client_id: z.string().optional(),
  client_secret: z.string().optional(),
});
export type RevokeRequest = z.infer<typeof revokeRequestSchema>;

/** An app as its owner sees it (Dashboard → Developers → Apps). Never a secret, only its last 4. */
export interface OAuthAppView {
  clientId: string;
  name: string;
  /** The logo in force (`appLogoPath`), or null: the dashboard shows the name's initials. */
  logoUploadId: string | null;
  kind: OAuthAppKind;
  website: string;
  privacyUrl: string;
  redirectUris: string[];
  returnUrls: string[];
  scopes: PublicApiScope[];
  description: string;
  reviewState: AppReviewState;
  reviewNote: string | null;
  reviewSentAt: string | null;
  /** Staff's last reason (rejected or suspended), word for word. */
  reviewReason: string | null;
  reviewedAt: string | null;
  suspendedAt: string | null;
  /** Edits to reviewed fields waiting for staff (decision 5); the fields above stay in force. */
  pendingRevision: {
    name: string;
    logoUploadId: string | null;
    website: string;
    privacyUrl: string;
    redirectUris: string[];
    returnUrls: string[];
    scopes: PublicApiScope[];
    sentAt: string;
  } | null;
  /** The last decided revision, when staff rejected it (its reason is shown). */
  rejectedRevision: { reason: string | null; decidedAt: string } | null;
  secretLast4: string | null;
  secretMadeAt: string | null;
  previousSecretUntil: string | null;
  webhooks: Record<
    'test' | 'live',
    { url: string; secretLast4: string | null } | null
  >;
  connections: { live: number; test: number };
  createdAt: string;
  /**
   * Step 9 (F1): the app's fee setting, and whether app fees are open (the switch on and TipMe's cap
   * stored). Never the cap itself: it shows as "set in Ops". Optional: the web deploys first.
   */
  fee?: AppFeeSetting;
  feesOpen?: boolean;
  /**
   * I-3 (owner, 21 Dec 2026, option 1): whether the app's owner is on You collect. Only then can the
   * app charge a fee (App earnings move to the owner's receive-only account); otherwise the fee
   * field is off with "Move to You collect to add a fee." Optional: the web deploys first.
   */
  ownerOnCollect?: boolean;
  /**
   * Round 5 (N-3): when the owner deleted the app, only while money is still with it (App earnings
   * not ₦0, or a fee or withdrawal still moving: a payment already under way, or a later lost
   * dispute). Only its App earnings work; it shows as "Deleted app". Absent on a live app.
   */
  deletedAt?: string;
}

export interface OAuthAppList {
  apps: OAuthAppView[];
  /**
   * Round 5 (N-3): deleted apps that still have money with them, so their owner can see it and
   * withdraw it. Not counted against the plan's limit. Optional: the web deploys first.
   */
  deleted?: OAuthAppView[];
  plan: 'free' | 'pro' | 'business_pro';
  /** Apps the plan allows (the oauth_apps limit). */
  limit: number;
}

/** Make, edit or roll: secrets shown this once. */
export interface OAuthAppSaved {
  app: OAuthAppView;
  clientSecret: string | null;
  webhookSecrets: { test?: string; live?: string };
}

/** One connection in Settings → Connected apps (board A5). */
export interface ConnectedAppView {
  grant: string;
  appName: string;
  website: string;
  mode: 'test' | 'live';
  reviewed: boolean;
  suspended: boolean;
  scopes: PublicApiScope[];
  allowedAt: string;
  lastUsedAt: string | null;
}

/** The app as the consent screen shows it (board A6). Its website counts as verified once reviewed. */
export interface AuthorizeAppView {
  clientId: string;
  name: string;
  logoUploadId: string | null;
  website: string;
  privacyUrl: string;
  reviewed: boolean;
}

/** One permission on the consent screen: asked for the first time, newly asked, or already allowed. */
export interface AuthorizeScope {
  id: PublicApiScope;
  status: 'ask' | 'new' | 'had';
}

/**
 * `GET /v1/oauth/authorize/check` and `POST …/decide` (decisions 3, 7 and 8): which A6 state the
 * consent page shows. `auto` sends the person straight on (a code from decide, or an OAuth error back
 * to the app).
 */
export type AuthorizeCheck =
  | { view: 'bad' }
  | { view: 'suspended'; app: { name: string } }
  | { view: 'auto'; redirect: string }
  /**
   * Nothing new to ask (decision 7): the page posts Allow at once, with no screen. The check itself
   * writes nothing (fix round 1, M-3); only that POST makes a code.
   */
  | { view: 'again'; app: AuthorizeAppView }
  | { view: 'signin'; app: AuthorizeAppView }
  | { view: 'blocked'; app: AuthorizeAppView; back: string }
  | {
      view: 'ask';
      app: AuthorizeAppView;
      mode: ApiKeyMode;
      /** The signed-in person owns the app (board "own"). */
      own: boolean;
      /** The signed-in person's handle, for "Signed in as @…". */
      handle: string | null;
      /**
       * Your own app into your own live account (fix round 1, I-1): Allow needs the code emailed by
       * `POST /v1/me/developer/keys/code`, as a live key does.
       */
      liveCode: boolean;
      scopes: AuthorizeScope[];
      /**
       * Step 9 (F5): the app's fee, first in the card. New when it is higher than the fee this person
       * allowed; `{ none: 'route' }` when TipMe doesn't collect for them; null with no fee (or app fees
       * closed). Optional: the web deploys first.
       */
      fee?: AuthorizeFee | null;
      /**
       * Step 9 (review I-1): the token of the fee shown, sent back with Allow. Allow stores the fee
       * only while it still matches the app's fee; otherwise the screen comes back with the new one.
       */
      feeToken?: string | null;
    };

/** The consent page's choice; the link's query is checked again, never trusted. */
export const authorizeDecideSchema = z
  .object({
    query: z.string().max(4_000),
    decision: z.enum(['allow', 'cancel']),
    /** Allowing your own app into your live account: the emailed live key code (fix round 1, I-1). */
    emailCode: emailCode.optional(),
    /** Step 9 (review I-1): the `feeToken` of the screen the person allowed. */
    feeToken: z.string().max(100).optional(),
  })
  .strict();
export type AuthorizeDecide = z.infer<typeof authorizeDecideSchema>;

/** Send an app for review (A4), with a note for staff. */
export const oauthReviewRequestSchema = z
  .object({ note: z.string().trim().min(1).max(OAUTH_REVIEW_NOTE_MAX) })
  .strict();

/**
 * Roll the client secret (A3): keep the old one 24 hours, or stop it now. The new secret works for
 * live connections, so it needs the emailed live key code (fix round 1, I-1).
 */
export const oauthRollSecretSchema = z
  .object({ keepOld: z.boolean(), emailCode: emailCode.optional() })
  .strict();

/** Delete an app (A2): the name typed exactly, as the board asks. */
export const oauthDeleteSchema = z
  .object({ name: z.string().min(1).max(OAUTH_APP_NAME_MAX) })
  .strict();

/** Ops (A7–A8): staff's reason, required for reject, suspend and restore. */
export const opsAppDecisionSchema = z
  .object({ reason: z.string().trim().max(OAUTH_STAFF_REASON_MAX).optional() })
  .strict();

/** Ops (A8, fix round 1): whether one of the app's pages answered. A checklist item, never a block. */
export interface OpsUrlCheck {
  url: string;
  reachable: boolean;
  /** The page's HTTP status, when it answered. */
  status: number | null;
  problem:
    | 'refused_address'
    | 'dns_failed'
    | 'timeout'
    | 'connection_failed'
    | 'redirect'
    | 'http_status'
    | null;
}

/** The website and privacy page checked (the pending changes' URLs when changes wait). */
export interface OpsAppUrlChecks {
  website: OpsUrlCheck;
  privacyUrl: OpsUrlCheck;
  checkedAt: string;
}

export const OPS_APP_FILTER_VALUES = [
  'under',
  'reviewed',
  'rejected',
  'suspended',
  'all',
] as const;
export const opsAppListQuerySchema = z
  .object({
    state: z.enum(OPS_APP_FILTER_VALUES).default('under'),
    q: z.string().trim().max(100).optional(),
  })
  .strict();
