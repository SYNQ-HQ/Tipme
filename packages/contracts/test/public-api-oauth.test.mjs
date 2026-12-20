import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  APP_REVIEW_STATES,
  DEVELOPER_LIMIT_DEFAULTS,
  DEVELOPER_LIMIT_NAMES,
  FEATURE_SWITCHES,
  FEATURE_SWITCH_CATALOGUE,
  OAUTH_CLIENT_ID_PATTERN,
  OAUTH_TOKEN_PREFIX,
  OPS_CATALOGUE,
  OPS_PERMISSIONS,
  PUBLIC_API_ERRORS,
  PUBLIC_API_EVENT_TYPES,
  PUBLIC_API_SCOPES,
  SCOPE_WORDS,
  authorizeQuerySchema,
  oauthAppInputSchema,
  publicApiAuthorizationSchema,
  redirectUriProblems,
  tokenRequestSchema,
  tokenResponseSchema,
  validateRedirectUri,
  OAUTH_ERRORS,
} from '../dist/index.js';

// Public API step 8 (plan 2026-12-19-public-api-step8-oauth, Task 1): "Connect with TipMe".

const CHALLENGE = 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM';

const app = (extra = {}) => ({
  name: 'Example Books',
  logoUploadId: null,
  kind: 'server',
  website: 'https://books.example.com',
  privacyUrl: 'https://books.example.com/privacy',
  redirectUris: ['https://books.example.com/oauth/tipme'],
  returnUrls: [],
  scopes: ['pages:read'],
  webhookUrlTest: null,
  webhookUrlLive: null,
  description: '',
  ...extra,
});

test('the board’s A2 errors give the board’s words', () => {
  assert.equal(
    validateRedirectUri('http://books.example.com/oauth/tipme', {
      allowLocalhost: true,
    }),
    'https',
  );
  assert.equal(
    validateRedirectUri('http://localhost:4000/hooks', {
      allowLocalhost: false,
    }),
    'localhost-only-test',
  );
  assert.equal(
    validateRedirectUri('http://localhost:4000/hooks', {
      allowLocalhost: true,
    }),
    null,
  );
  assert.equal(
    validateRedirectUri('http://127.0.0.1:8080/back', { allowLocalhost: true }),
    null,
  );
  assert.equal(
    validateRedirectUri('https://books.example.com/oauth/tipme#done', {
      allowLocalhost: true,
    }),
    'fragment',
  );
  assert.equal(
    validateRedirectUri('https://me:pw@books.example.com/back', {
      allowLocalhost: true,
    }),
    'userinfo',
  );
  assert.equal(
    validateRedirectUri('https://books.example.com/oauth/tipme', {
      allowLocalhost: false,
    }),
    null,
  );
  // The board's own line-by-line message for the redirect box.
  assert.equal(
    redirectUriProblems([
      'http://books.example.com/oauth/tipme',
      'https://books.example.com/oauth/tipme#done',
    ]),
    'Line 1: use https. http works only for http://localhost, on test connections. Line 2: take off the # part.',
  );
  assert.equal(
    redirectUriProblems(['https://books.example.com/oauth/tipme']),
    null,
  );
});

test('an app has at most 10 redirect URIs and 10 return URLs, and at least one scope', () => {
  const eleven = Array.from(
    { length: 11 },
    (_, i) => `https://books.example.com/back/${i}`,
  );
  assert.equal(oauthAppInputSchema.safeParse(app()).success, true);
  assert.equal(
    oauthAppInputSchema.safeParse(app({ redirectUris: eleven })).success,
    false,
  );
  assert.equal(
    oauthAppInputSchema.safeParse(app({ returnUrls: eleven })).success,
    false,
  );
  assert.equal(
    oauthAppInputSchema.safeParse(app({ scopes: [] })).success,
    false,
  );
  assert.equal(
    oauthAppInputSchema.safeParse(app({ scopes: ['pages:write'] })).success,
    false,
  );
  assert.equal(
    oauthAppInputSchema.safeParse(app({ name: 'x'.repeat(41) })).success,
    false,
  );
  assert.equal(
    oauthAppInputSchema.safeParse(app({ description: 'x'.repeat(1001) }))
      .success,
    false,
  );
  assert.equal(
    oauthAppInputSchema.safeParse(app({ website: 'http://books.example.com' }))
      .success,
    false,
  );
  assert.equal(
    oauthAppInputSchema.safeParse(app({ redirectUris: [] })).success,
    false,
  );
});

test('authorize: S256 only, known scopes only, a state', () => {
  const query = {
    response_type: 'code',
    client_id: `app_${'A1b2C3d4E5f6G7h8I9j0K1l2'}`,
    redirect_uri: 'https://books.example.com/oauth/tipme',
    scope: 'pages:read tips:read',
    state: 'xyz',
    code_challenge: CHALLENGE,
    code_challenge_method: 'S256',
    mode: 'live',
  };
  const ok = authorizeQuerySchema.safeParse(query);
  assert.equal(ok.success, true);
  assert.deepEqual(ok.data.scope, ['pages:read', 'tips:read']);
  assert.equal(
    authorizeQuerySchema.safeParse({ ...query, code_challenge_method: 'plain' })
      .success,
    false,
  );
  assert.equal(
    authorizeQuerySchema.safeParse({ ...query, scope: 'pages:read money:move' })
      .success,
    false,
  );
  assert.equal(
    authorizeQuerySchema.safeParse({ ...query, code_challenge: 'short' })
      .success,
    false,
  );
  assert.equal(
    authorizeQuerySchema.safeParse({ ...query, state: '' }).success,
    false,
  );
  assert.equal(
    authorizeQuerySchema.safeParse({ ...query, response_type: 'token' })
      .success,
    false,
  );
  // Mode defaults to live when left out.
  const { mode: _mode, ...rest } = query;
  assert.equal(authorizeQuerySchema.parse(rest).mode, 'live');
});

test('token requests and answers follow RFC 6749', () => {
  assert.equal(
    tokenRequestSchema.safeParse({
      grant_type: 'authorization_code',
      code: 'abc',
      redirect_uri: 'https://books.example.com/oauth/tipme',
      code_verifier: 'v'.repeat(43),
    }).success,
    true,
  );
  assert.equal(
    tokenRequestSchema.safeParse({
      grant_type: 'refresh_token',
      refresh_token: 'tm_ort_x',
    }).success,
    true,
  );
  assert.equal(
    tokenRequestSchema.safeParse({ grant_type: 'password' }).success,
    false,
  );
  assert.equal(
    tokenResponseSchema.safeParse({
      access_token: 'tm_oat_x',
      token_type: 'Bearer',
      expires_in: 3600,
      refresh_token: 'tm_ort_x',
      scope: 'pages:read',
      account: `acct_${'A1b2C3d4E5f6G7h8I9j0K1l2'}`,
      mode: 'test',
    }).success,
    true,
  );
  assert.deepEqual(
    [...OAUTH_ERRORS].sort(),
    [
      'access_denied',
      'invalid_client',
      'invalid_grant',
      'invalid_request',
      'invalid_scope',
      'server_error',
      'unsupported_grant_type',
      'unsupported_response_type',
    ].sort(),
  );
});

test('ids, prefixes and review states', () => {
  assert.match(`app_${'A1b2C3d4E5f6G7h8I9j0K1l2'}`, OAUTH_CLIENT_ID_PATTERN);
  assert.doesNotMatch('app_short', OAUTH_CLIENT_ID_PATTERN);
  assert.deepEqual(OAUTH_TOKEN_PREFIX, {
    access: 'tm_oat_',
    refresh: 'tm_ort_',
    secret: 'tm_cs_',
  });
  assert.deepEqual(
    [...APP_REVIEW_STATES],
    ['draft', 'under', 'rejected', 'reviewed', 'suspended'],
  );
});

test('switch, permissions, limit, event and error codes', () => {
  assert.ok(FEATURE_SWITCHES.includes('oauth_apps'));
  assert.equal(FEATURE_SWITCH_CATALOGUE.oauth_apps.default, false);
  assert.equal(FEATURE_SWITCH_CATALOGUE.oauth_apps.money, false);
  assert.equal(
    FEATURE_SWITCH_CATALOGUE.oauth_apps.label,
    'Connect with TipMe (OAuth apps)',
  );
  assert.ok(OPS_PERMISSIONS.includes('developers.view'));
  assert.ok(OPS_PERMISSIONS.includes('developers.manage'));
  assert.equal(
    OPS_CATALOGUE['developers.view'].description,
    'See developer apps and their details',
  );
  assert.equal(
    OPS_CATALOGUE['developers.manage'].description,
    'Approve, reject, suspend and restore developer apps',
  );
  assert.equal(OPS_CATALOGUE['developers.manage'].sensitive, true);
  assert.ok(DEVELOPER_LIMIT_NAMES.includes('oauth_apps'));
  assert.equal(DEVELOPER_LIMIT_DEFAULTS.free.oauth_apps, 1);
  assert.equal(DEVELOPER_LIMIT_DEFAULTS.pro.oauth_apps, 5);
  assert.equal(DEVELOPER_LIMIT_DEFAULTS.business_pro.oauth_apps, 10);
  assert.equal(PUBLIC_API_EVENT_TYPES.length, 8);
  assert.ok(PUBLIC_API_EVENT_TYPES.includes('app.authorization.revoked'));
  for (const code of [
    'APP_SUSPENDED',
    'APP_NOT_REVIEWED',
    'GRANT_REVOKED',
    'APP_LIMIT_REACHED',
  ])
    assert.ok(PUBLIC_API_ERRORS[code], code);
  assert.equal(
    publicApiAuthorizationSchema.safeParse({
      object: 'authorization',
      grant: `grant_${'A1b2C3d4E5f6G7h8I9j0K1l2'}`,
      account: `acct_${'A1b2C3d4E5f6G7h8I9j0K1l2'}`,
      reason: 'user',
    }).success,
    true,
  );
});

test('every scope has the board’s plain words', () => {
  assert.deepEqual(
    Object.keys(SCOPE_WORDS).sort(),
    [...PUBLIC_API_SCOPES].sort(),
  );
  assert.deepEqual(SCOPE_WORDS['tips.messages:read'], {
    title: 'Read the messages with your tips',
    detail: 'The notes supporters leave for you. These are private.',
    private: true,
  });
  assert.deepEqual(SCOPE_WORDS['pages:read'], {
    title: 'See your public tip page',
    detail:
      'Your name, photo and tip amounts: what anyone can see on your page.',
    private: false,
  });
});
