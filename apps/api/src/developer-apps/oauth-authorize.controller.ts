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
  featureOn,
  findAppByClientId,
  issueCode,
  ownPageOf,
  resolveSession,
  consentFeeOf,
  startGrant,
  withLiveKeyCode,
  type ConsentFee,
  type Database,
  type MailSealing,
  type OAuthAppRecord,
  type Tx,
} from '@tipme/database';
import type { AppFeeSetting } from '@tipme/domain';
import type { Request } from 'express';
import { CsrfGuard } from '../auth/csrf.guard.js';
import { readCookie, SESSION_COOKIE } from '../auth/cookies.js';
import {
  CurrentUser,
  SessionGuard,
  type AuthContext,
} from '../auth/session.guard.js';
import { RateLimit } from '../checkout/rate-limit.guard.js';
import { API_CONFIG, type ApiConfig } from '../config.js';
import { held } from '../developer-dashboard/api-keys.controller.js';
import { CodedHttpException } from '../http/coded.exception.js';
import { ZodValidationPipe } from '../http/zod-validation.pipe.js';
import { DatabaseProvider } from '../infra/database.js';
import { MAIL_SEALING } from '../mail/mail-providers.provider.js';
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
  logoUploadId: app.logoUploadId,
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
    @Inject(MAIL_SEALING) private readonly sealing: MailSealing,
    @Inject(API_CONFIG) private readonly config: ApiConfig,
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
    const { check: seen, fee } = await this.evaluateWithFee(raw, auth.userId);
    // Anything but the screen, or nothing new to ask: nothing is issued.
    if (seen.view !== 'ask' && seen.view !== 'again') return { data: seen };
    const query = authorizeQuerySchema.parse(raw);
    // App fees (review I-1): Allow on the screen stores exactly the fee it showed. A fee changed
    // since (or no token) shows the screen again with the fee as it is now; nothing is stored.
    // Straight back (`again`, no screen) never changes the fee the person allowed.
    const allowedFee = seen.view === 'ask' && fee?.fee ? fee.allow : undefined;
    if (
      body.decision === 'allow' &&
      seen.view === 'ask' &&
      fee?.token &&
      body.feeToken !== fee.token
    )
      return { data: seen };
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
    // Your own app into your own live account (fix round 1, I-1): the live key gates, so a stolen
    // session can't give itself live tokens: the 72-hour hold after an email change, the emailed
    // code (same purpose and lockout as a live key), and the notice.
    if (seen.view === 'ask' && seen.liveCode) {
      if (body.emailCode === undefined)
        throw new CodedHttpException(400, 'CODE_INVALID');
      const now = new Date();
      const redirect = await held(() =>
        withLiveKeyCode(
          this.database.db,
          {
            userId: auth.userId,
            confirm: {
              code: body.emailCode!,
              secret: this.config.AUTH_CODE_SECRET,
              sealing: this.sealing,
            },
            now,
            notice: {
              name: seen.app.name,
              last4: seen.app.clientId.slice(-4),
              how: 'app_live_access',
              dedupe: `app_live_access:${seen.app.clientId}:${auth.userId}:${now.toISOString()}`,
            },
          },
          (tx) => this.codeFor(query, auth.userId, allowedFee, tx),
        ),
      );
      return { data: { view: 'auto', redirect } };
    }
    return {
      data: {
        view: 'auto',
        redirect: await this.codeFor(query, auth.userId, allowedFee),
      },
    };
  }

  /** The grant (made, kept, or with its scopes replaced: decision 7) and a fresh code for it. */
  private async codeFor(
    query: ReturnType<typeof authorizeQuerySchema.parse>,
    userId: string,
    /** App fees (step 9): the fee the screen showed and the person allowed; none: kept as it is. */
    allowedFee: AppFeeSetting | undefined,
    db: Database | Tx = this.database.db,
  ): Promise<string> {
    const app = await findAppByClientId(db, query.client_id);
    if (!app) throw new Error('app vanished');
    const grant = await startGrant(db, {
      app,
      userId,
      mode: query.mode,
      scopes: query.scope,
      ...(allowedFee ? { allowedFee } : {}),
    });
    const code = await issueCode(db, {
      grantUuid: grant.uuid,
      redirectUri: query.redirect_uri,
      codeChallenge: query.code_challenge,
      scopes: grant.scopes,
    });
    return backTo(query.redirect_uri, { code, state: query.state });
  }

  /** What the page shows for this link and person. Writes nothing (fix round 1, M-3). */
  private async evaluate(
    raw: RawQuery,
    userId: string | null,
  ): Promise<AuthorizeCheck> {
    return (await this.evaluateWithFee(raw, userId)).check;
  }

  /** `evaluate`, with the consent fee it read (null where it read none). */
  private async evaluateWithFee(
    raw: RawQuery,
    userId: string | null,
  ): Promise<{ check: AuthorizeCheck; fee: ConsentFee | null }> {
    const fee: { read: ConsentFee | null } = { read: null };
    const check = await this.evaluateCheck(raw, userId, fee);
    return { check, fee: fee.read };
  }

  private async evaluateCheck(
    raw: RawQuery,
    userId: string | null,
    out: { read: ConsentFee | null },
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
    // The mode's API is off (fix round 1, M-6): nothing to connect to, so nobody is asked.
    if (
      !(await featureOn(
        db,
        mode === 'live' ? 'developer_api' : 'developer_test_mode',
      ))
    )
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
    // Fix round 1 (I-1): your own app into your own live account always shows the screen, with the
    // emailed code, never straight back.
    const liveCode = own && query.mode === 'live';
    // App fees (step 9, decision 3): a fee new or higher than the one allowed shows the screen.
    const fee = await consentFeeOf(db, {
      appUuid: app.uuid,
      userId,
      mode: query.mode,
    });
    out.read = fee;
    // Decision 7: nothing new to ask: straight back; the page posts Allow for the code.
    if (
      !liveCode &&
      !fee.raised &&
      had &&
      query.scope.every((scope) => had.includes(scope))
    )
      return { view: 'again', app: appView(app) };
    const page = await ownPageOf(db, userId);
    return {
      view: 'ask',
      app: appView(app),
      mode: query.mode,
      own,
      handle: page?.handle ?? null,
      liveCode,
      scopes: query.scope.map((id: PublicApiScope) => ({
        id,
        status: had ? (had.includes(id) ? 'had' : 'new') : 'ask',
      })),
      fee: fee.fee,
      feeToken: fee.token,
    };
  }
}
