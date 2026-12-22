import { Controller, HttpCode, Inject, Post, Req, Res } from '@nestjs/common';
import {
  OAUTH_ACCESS_TTL_SECONDS,
  revokeRequestSchema,
  tokenRequestSchema,
  type TokenResponse,
} from '@tipme/contracts';
import {
  featureOn,
  OAuthGrantError,
  redeemCode,
  refreshTokens,
  revokeToken,
  type IssuedTokens,
} from '@tipme/database';
import type { Logger } from '@tipme/observability';
import type { Request, Response } from 'express';
import type { Redis } from 'ioredis';
import { rateLimitSubject } from '../checkout/rate-limit.guard.js';
import { API_CONFIG, type ApiConfig } from '../config.js';
import { DatabaseProvider } from '../infra/database.js';
import { REDIS } from '../infra/infra.module.js';
import { LOGGER } from '../tokens.js';
import { OAuthEndpoint } from './access.js';
import { PublicApiException } from './errors.js';
import {
  authenticateClient,
  OAuthEndpointError,
  readOAuthForm,
  type OAuthForm,
} from './oauth-client.js';
import { RATE_MINUTE_MS } from './rate-keys.js';

/** Calls a minute to the token and revoke endpoints, per client id and per address (Task 4). */
export const OAUTH_ENDPOINT_REQUESTS_PER_MINUTE = 60;

const answer = (tokens: IssuedTokens): TokenResponse => ({
  access_token: tokens.accessToken,
  token_type: 'Bearer',
  expires_in: OAUTH_ACCESS_TTL_SECONDS,
  refresh_token: tokens.refreshToken,
  scope: tokens.scopes.join(' '),
  account: tokens.account,
  mode: tokens.mode,
});

/** Over the token endpoint's minute window. */
class OAuthRateLimited extends Error {
  constructor(readonly retryAfterSeconds: number) {
    super('rate limited');
  }
}

/**
 * "Connect with TipMe" (public API step 8): the token endpoint (RFC 6749 4.1.3 and 6, PKCE RFC 7636)
 * and token revocation (RFC 7009). Form bodies in, JSON out, never cached, and errors in the RFC's
 * own `{ error }` shape (not TipMe's envelope) so OAuth libraries understand them. Both are 404 while
 * `oauth_apps` is off. No token, code, verifier or secret is ever logged.
 */
@Controller('oauth')
export class PublicOAuthController {
  constructor(
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(API_CONFIG) private readonly config: ApiConfig,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  @Post('token')
  @HttpCode(200)
  @OAuthEndpoint('token')
  async token(@Req() request: Request, @Res() response: Response) {
    await this.handle(request, response, async (form) => {
      const parsed = tokenRequestSchema.safeParse(form);
      if (!parsed.success) {
        throw new OAuthEndpointError(
          typeof form['grant_type'] === 'string' &&
            !['authorization_code', 'refresh_token'].includes(
              form['grant_type'],
            )
            ? 'unsupported_grant_type'
            : 'invalid_request',
        );
      }
      const app = await this.client(request, form);
      const body = parsed.data;
      const tokens =
        body.grant_type === 'authorization_code'
          ? await redeemCode(this.database.db, {
              code: body.code,
              redirectUri: body.redirect_uri,
              verifier: body.code_verifier,
              clientId: app.clientId,
            })
          : await refreshTokens(this.database.db, {
              refreshToken: body.refresh_token,
              clientId: app.clientId,
            });
      return answer(tokens);
    });
  }

  @Post('revoke')
  @HttpCode(200)
  @OAuthEndpoint('revoke')
  async revoke(@Req() request: Request, @Res() response: Response) {
    await this.handle(request, response, async (form) => {
      const parsed = revokeRequestSchema.safeParse(form);
      if (!parsed.success) throw new OAuthEndpointError('invalid_request');
      const app = await this.client(request, form);
      // RFC 7009 2.2: 200 whether or not the token was known.
      await revokeToken(this.database.db, {
        token: parsed.data.token,
        clientId: app.clientId,
      });
      return {};
    });
  }

  private async handle(
    request: Request,
    response: Response,
    run: (form: OAuthForm) => Promise<object>,
  ): Promise<void> {
    if (!(await featureOn(this.database.db, 'oauth_apps')))
      throw new PublicApiException('NOT_FOUND');
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('Pragma', 'no-cache');
    try {
      await this.limit(`ip:${rateLimitSubject(request.ip)}`);
      const form = await readOAuthForm(request);
      response.status(200).json(await run(form));
    } catch (error) {
      if (error instanceof OAuthRateLimited) {
        response.setHeader('Retry-After', String(error.retryAfterSeconds));
        response.status(429).json({
          error: 'invalid_request',
          error_description: 'Too many requests. Try again in a minute.',
        });
        return;
      }
      const refusal =
        error instanceof OAuthEndpointError
          ? error
          : error instanceof OAuthGrantError
            ? new OAuthEndpointError(error.code)
            : null;
      if (!refusal) throw error;
      if (refusal.code === 'invalid_client')
        response.setHeader('WWW-Authenticate', 'Basic realm="TipMe"');
      this.logger.info({
        event: 'public_api.oauth_refused',
        code: refusal.code,
        route: request.path,
      });
      response.status(refusal.status).json({ error: refusal.code });
    }
  }

  /**
   * The app, authenticated, then counted against its own window: counted only once the secret (or,
   * for a public app, the client id) checks out, so nobody can use up another app's calls by naming
   * its client id. Unauthenticated guessing is held by the address window.
   */
  private async client(request: Request, form: OAuthForm) {
    const app = await authenticateClient(this.database.db, request, form);
    await this.limit(`client:${app.clientId}`);
    return app;
  }

  /** Counts one call in a fixed one-minute window; throws when over. Fails open when Redis errors. */
  private async limit(subject: string): Promise<void> {
    const now = Date.now();
    const key = `rl:${this.config.QUEUE_PREFIX}:public:oauth:${subject}:m:${Math.floor(now / RATE_MINUTE_MS)}`;
    let count: number;
    try {
      const results =
        (await this.redis
          .multi()
          .incr(key)
          .expire(key, RATE_MINUTE_MS / 1000)
          .exec()) ?? [];
      if (results.some(([error]) => error)) throw new Error('count failed');
      count = Number(results[0]?.[1]);
    } catch {
      this.logger.warn({ event: 'rate_limit.unavailable', route: 'oauth' });
      return;
    }
    if (count > OAUTH_ENDPOINT_REQUESTS_PER_MINUTE)
      throw new OAuthRateLimited(
        Math.max(
          1,
          Math.ceil((RATE_MINUTE_MS - (now % RATE_MINUTE_MS)) / 1000),
        ),
      );
  }
}
