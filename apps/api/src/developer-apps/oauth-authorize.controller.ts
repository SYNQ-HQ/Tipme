import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Inject,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  authorizeDecideSchema,
  authorizeQuerySchema,
  OAUTH_CLIENT_ID_PATTERN,
  validateRedirectUri,
  type ApiDataResponse,
  type AuthorizeAppView,
  type AuthorizeCheck,
  type AuthorizeDecide,
  type PublicApiScope,
} from '@tipme/contracts';
import {
  activeGrantScopes,
  findAppByClientId,
  issueCode,
  ownPageOf,
  resolveSession,
  startGrant,
  type OAuthAppRecord,
} from '@tipme/database';
import type { Request } from 'express';
import { CsrfGuard } from '../auth/csrf.guard.js';
import { readCookie, SESSION_COOKIE } from '../auth/cookies.js';
import {
  CurrentUser,
  SessionGuard,
  type AuthContext,
} from '../auth/session.guard.js';
import { RateLimit } from '../checkout/rate-limit.guard.js';
import { ZodValidationPipe } from '../http/zod-validation.pipe.js';
import { DatabaseProvider } from '../infra/database.js';
import { OAuthAppsOpenGuard } from './oauth-apps-open.guard.js';

/** One value per field: a repeated field (`?scope=a&scope=b`) is not a value. */
type RawQuery = Record<string, string | undefined>;

const rawOf = (search: URLSearchParams): RawQuery => {
  const out: RawQuery = {};
  const seen = new Set<string>();
  for (const [name, value] of search) {
    out[name] = seen.has(name) ? undefined : value;
    seen.add(name);
  }
  return out;
};

/** The registered redirect URI with these parameters added (its own query kept). */
function backTo(redirectUri: string, params: Record<string, string>): string {
  const url = new URL(redirectUri);
  for (const [name, value] of Object.entries(params))
    url.searchParams.set(name, value);
  return url.toString();
}

const appView = (app: OAuthAppRecord): AuthorizeAppView => ({
  clientId: app.clientId,
  name: app.name,
  website: app.website,
  privacyUrl: app.privacyUrl,
  reviewed: app.reviewState === 'reviewed',
});

/**
 * The consent screen's API (public API step 8, decisions 3, 7 and 8; board A6). `check` reads the
 * app's authorize link and says what the page shows; `decide` runs the same check again (nothing is
 * trusted from the page) and answers where to send the person. Until the client id and the redirect
 * URI are proven (registered exactly, https or a test-mode localhost), every problem is the `bad`
 * page and nothing ever redirects, so the link can't bounce people elsewhere. After that, problems
 * go back to the app with the OAuth error code.
 */
@Controller('v1/oauth/authorize')
@UseGuards(OAuthAppsOpenGuard)
export class OAuthAuthorizeController {
  constructor(
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
  ) {}

  @Get('check')
  @Header('Cache-Control', 'private, no-store')
  @RateLimit('oauth_authorize')
  async check(
    @Req() request: Request,
  ): Promise<ApiDataResponse<AuthorizeCheck>> {
    const search = new URL(request.originalUrl, 'http://x').searchParams;
    const token = readCookie(request, SESSION_COOKIE);
    const session = token
      ? await resolveSession(this.database.db, token, new Date())
      : null;
    return {
      data: await this.evaluate(rawOf(search), session?.userId ?? null),
    };
  }

  @Post('decide')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @UseGuards(SessionGuard, CsrfGuard)
  @RateLimit('oauth_authorize')
  async decide(
    @CurrentUser() auth: AuthContext,
    @Body(new ZodValidationPipe(authorizeDecideSchema)) body: AuthorizeDecide,
  ): Promise<ApiDataResponse<AuthorizeCheck>> {
    const raw = rawOf(new URLSearchParams(body.query));
    const seen = await this.evaluate(raw, auth.userId, { issue: false });
    // Anything but ask, or an error already headed back to the app: nothing is issued.
    if (seen.view !== 'ask' && !(seen.view === 'auto' && seen.redirect === ''))
      return { data: seen };
    const query = authorizeQuerySchema.parse(raw);
    if (body.decision === 'cancel')
      return {
        data: {
          view: 'auto',
          redirect: backTo(query.redirect_uri, {
            error: 'access_denied',
            state: query.state,
          }),
        },
      };
    return {
      data: {
        view: 'auto',
        redirect: await this.codeFor(query, auth.userId),
      },
    };
  }

  /** The grant (made, kept, or with its scopes replaced: decision 7) and a fresh code for it. */
  private async codeFor(
    query: ReturnType<typeof authorizeQuerySchema.parse>,
    userId: string,
  ): Promise<string> {
    const app = await findAppByClientId(this.database.db, query.client_id);
    if (!app) throw new Error('app vanished');
    const grant = await startGrant(this.database.db, {
      app,
      userId,
      mode: query.mode,
      scopes: query.scope,
    });
    const code = await issueCode(this.database.db, {
      grantUuid: grant.uuid,
      redirectUri: query.redirect_uri,
      codeChallenge: query.code_challenge,
      scopes: grant.scopes,
    });
    return backTo(query.redirect_uri, { code, state: query.state });
  }

  private async evaluate(
    raw: RawQuery,
    userId: string | null,
    { issue = true }: { issue?: boolean } = {},
  ): Promise<AuthorizeCheck> {
    const db = this.database.db;
    // Decision 8: an unknown app, an unregistered redirect URI, no S256 challenge or another
    // response type: the bad page, no redirect.
    const clientId = raw['client_id'];
    if (!clientId || !OAUTH_CLIENT_ID_PATTERN.test(clientId))
      return { view: 'bad' };
    const app = await findAppByClientId(db, clientId);
    if (!app || app.deletedAt) return { view: 'bad' };
    const redirectUri = raw['redirect_uri'];
    if (!redirectUri || !app.redirectUris.includes(redirectUri))
      return { view: 'bad' };
    const mode = raw['mode'] ?? 'live';
    if (mode !== 'live' && mode !== 'test') return { view: 'bad' };
    if (validateRedirectUri(redirectUri, { allowLocalhost: mode === 'test' }))
      return { view: 'bad' };
    if (raw['response_type'] !== 'code') return { view: 'bad' };
    if (
      raw['code_challenge_method'] !== 'S256' ||
      !authorizeQuerySchema.shape.code_challenge.safeParse(
        raw['code_challenge'],
      ).success
    )
      return { view: 'bad' };
    // Proven: from here the app hears back.
    if (app.reviewState === 'suspended')
      return { view: 'suspended', app: { name: app.name } };
    const state = raw['state'];
    if (!state || state.length > 500)
      return {
        view: 'auto',
        redirect: backTo(redirectUri, { error: 'invalid_request' }),
      };
    const parsed = authorizeQuerySchema.safeParse(raw);
    if (!parsed.success)
      return {
        view: 'auto',
        redirect: backTo(redirectUri, { error: 'invalid_scope', state }),
      };
    const query = parsed.data;
    if (!query.scope.every((scope) => app.scopes.includes(scope)))
      return {
        view: 'auto',
        redirect: backTo(redirectUri, { error: 'invalid_scope', state }),
      };
    if (!userId) return { view: 'signin', app: appView(app) };
    const own = userId === app.ownerUserId;
    // Decision 3: unreviewed apps reach test mode and their owner's own live account only.
    if (app.reviewState !== 'reviewed' && query.mode === 'live' && !own)
      return {
        view: 'blocked',
        app: appView(app),
        back: backTo(redirectUri, { error: 'access_denied', state }),
      };
    const had = await activeGrantScopes(db, {
      appUuid: app.uuid,
      userId,
      mode: query.mode,
    });
    // Decision 7: nothing new to ask: straight back with a new code.
    if (had && query.scope.every((scope) => had.includes(scope)))
      return issue
        ? { view: 'auto', redirect: await this.codeFor(query, userId) }
        : { view: 'auto', redirect: '' };
    const page = await ownPageOf(db, userId);
    return {
      view: 'ask',
      app: appView(app),
      mode: query.mode,
      own,
      handle: page?.handle ?? null,
      scopes: query.scope.map((id: PublicApiScope) => ({
        id,
        status: had ? (had.includes(id) ? 'had' : 'new') : 'ask',
      })),
    };
  }
}
