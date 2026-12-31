import {
  Inject,
  Injectable,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { parseApiKey, PUBLIC_DOCS_ORIGIN } from '@tipme/contracts';
import {
  featureOn,
  findAccessToken,
  findApiKeyByHash,
  hashApiKey,
  type AccessTokenRecord,
} from '@tipme/database';
import type { Logger } from '@tipme/observability';
import { HealthController } from '../health/health.controller.js';
import { DatabaseProvider } from '../infra/database.js';
import { LOGGER } from '../tokens.js';
import {
  GITHUB_ENDPOINT,
  OAUTH_ENDPOINT,
  PUBLIC_ACCESS,
  type PublicAccessRule,
  type PublicRequest,
} from './access.js';
import { appCaller, keyCaller } from './caller.js';
import { PublicApiException } from './errors.js';
import { KeyLeakAlerts } from './key-leak-alerts.js';

/** The route's rule; null for health (open), and a refusal for any route that forgot one. */
export function accessRuleOf(
  reflector: Reflector,
  context: ExecutionContext,
): PublicAccessRule | null {
  const rule = reflector.get<PublicAccessRule | undefined>(
    PUBLIC_ACCESS,
    context.getHandler(),
  );
  if (rule) return rule;
  if (context.getClass() === HealthController) return null;
  // The OAuth token and revoke endpoints (step 8) authenticate the app themselves (oauth-client.ts).
  if (reflector.get<string | undefined>(OAUTH_ENDPOINT, context.getHandler()))
    return null;
  // GitHub secret scanning (step 10) checks GitHub's signature itself, whatever the switches say.
  if (reflector.get<boolean | undefined>(GITHUB_ENDPOINT, context.getClass()))
    return null;
  // Fail closed: a public route always says who may call it.
  throw new PublicApiException('NOT_FOUND');
}

/** The key in the request's `Authorization` header, if it is one (shape and checksum only). */
export const bearerKeyOf = (request: PublicRequest): string | undefined => {
  const given = /^Bearer (\S+)$/.exec(request.headers.authorization ?? '')?.[1];
  return given && parseApiKey(given) ? given : undefined;
};

/** An OAuth app's access token (step 8): `tm_oat_` and base62, shape only. */
const OAUTH_ACCESS_TOKEN = /^tm_oat_[0-9A-Za-z]{20,64}$/;

/** The app access token in the request's `Authorization` header, if it is one. */
export const bearerAppTokenOf = (
  request: PublicRequest,
): string | undefined => {
  const given = /^Bearer (\S+)$/.exec(request.headers.authorization ?? '')?.[1];
  return given && OAUTH_ACCESS_TOKEN.test(given) ? given : undefined;
};

/**
 * Each mode has its own switch, both off by default everywhere: `developer_api` opens live keys,
 * `developer_test_mode` test keys (step 2), so test mode can open while the live side stays closed.
 * The mode comes from the key's prefix, before any database read. A call with no usable key passes
 * while either side is open (the key guard then answers 401). Health is always open.
 */
@Injectable()
export class DeveloperApiOpenGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (!accessRuleOf(this.reflector, context)) return true;
    const request = context.switchToHttp().getRequest<PublicRequest>();
    const key = bearerKeyOf(request);
    const mode = key ? parseApiKey(key)?.mode : undefined;
    const db = this.database.db;
    const open =
      mode === 'test'
        ? await featureOn(db, 'developer_test_mode')
        : mode === 'live'
          ? await featureOn(db, 'developer_api')
          : (await featureOn(db, 'developer_api')) ||
            (await featureOn(db, 'developer_test_mode'));
    if (!open) throw new PublicApiException('API_CLOSED');
    return true;
  }
}

/**
 * Who is calling: an API key or (step 8) an OAuth app's access token.
 *
 * The API key (spec "Keys"): shape and checksum first, so noise never reaches the database; then the
 * stored hash, its revocation and its owner. What the key may do is checked after the account's
 * limit has counted the call (PublicPermissionGuard), so refusals cost the caller like any call.
 *
 * An app token (`Bearer tm_oat_…`, plan Task 5): `oauth_apps` on (else it is refused as an unknown
 * key is), the token found, unexpired and of a live app; then its grant's mode open (API_CLOSED),
 * the grant not revoked (GRANT_REVOKED), the app not suspended (APP_SUSPENDED), and an unreviewed
 * app only on its owner's own live account (APP_NOT_REVIEWED); the connected account still active.
 */
@Injectable()
export class PublicCallerGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (!accessRuleOf(this.reflector, context)) return true;
    const request = context.switchToHttp().getRequest<PublicRequest>();
    const token = bearerAppTokenOf(request);
    if (token) {
      request.caller = appCaller(await this.appToken(token));
      return true;
    }
    const given = bearerKeyOf(request);
    if (!given) throw new PublicApiException('UNAUTHENTICATED');
    const key = await findApiKeyByHash(this.database.db, hashApiKey(given));
    if (!key || !key.ownerActive)
      throw new PublicApiException('UNAUTHENTICATED');
    // A revoked key says so (step 10); a rolled-out key (step 6a) answers as revoked once its
    // 24 hours end.
    if (key.revokedAt || (key.expiresAt && key.expiresAt <= new Date()))
      throw new PublicApiException('KEY_REVOKED');
    request.apiKey = key;
    request.caller = keyCaller(key);
    return true;
  }

  private async appToken(token: string): Promise<AccessTokenRecord> {
    const db = this.database.db;
    if (!(await featureOn(db, 'oauth_apps')))
      throw new PublicApiException('UNAUTHENTICATED');
    const found = await findAccessToken(db, hashApiKey(token));
    if (!found) throw new PublicApiException('UNAUTHENTICATED');
    const open = await featureOn(
      db,
      found.mode === 'test' ? 'developer_test_mode' : 'developer_api',
    );
    if (!open) throw new PublicApiException('API_CLOSED');
    if (found.refusal) throw new PublicApiException(found.refusal);
    if (!found.ownerActive) throw new PublicApiException('UNAUTHENTICATED');
    return found;
  }
}

/**
 * Where the key is used from (a secret key never from a browser, a publishable key only from its
 * listed origins), then the route's kinds and scopes. The docs' own "Try it" is the one exception:
 * a test key may do anything there, and a live key may read (never start a real checkout). Runs after the account's limit, so a flood of
 * browser calls with a leaked key is limited before any leak email is considered.
 */
@Injectable()
export class PublicPermissionGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(LOGGER) private readonly logger: Logger,
    @Inject(KeyLeakAlerts) private readonly leaks: KeyLeakAlerts,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const rule = accessRuleOf(this.reflector, context);
    if (!rule) return true;
    const request = context.switchToHttp().getRequest<PublicRequest>();
    const caller = request.caller;
    if (caller?.type === 'app') {
      // An app counts as a secret key with its grant's scopes (decision: never more than a key).
      // No origin rule: public apps (browser and phone) hold their own token by design.
      if (!rule.kinds.includes('secret'))
        throw new PublicApiException('KEY_KIND_NOT_ALLOWED');
      if (!rule.scopes.every((scope) => caller.scopes.includes(scope)))
        throw new PublicApiException('INSUFFICIENT_SCOPE');
      return true;
    }
    const key = request.apiKey;
    if (!key) throw new PublicApiException('UNAUTHENTICATED');
    const origin = request.headers.origin;
    const tryIt =
      origin === PUBLIC_DOCS_ORIGIN &&
      (key.mode === 'test' || request.method === 'GET');
    if (key.kind === 'secret' && origin !== undefined && !tryIt) {
      // Probably leaked into a web page. The key id only; never the key or the origin.
      this.logger.warn({
        event: 'public_api.secret_key_in_browser',
        key_id: key.publicId,
      });
      // And its owner is emailed, at most once a day per key (step 6a). Never changes the refusal.
      await this.leaks.secretKeyInBrowser(key);
      throw new PublicApiException('SECRET_KEY_IN_BROWSER');
    }
    if (
      key.kind === 'publishable' &&
      !tryIt &&
      (!origin || !key.allowedOrigins.includes(origin))
    )
      throw new PublicApiException('ORIGIN_NOT_ALLOWED');
    if (!rule.kinds.includes(key.kind))
      throw new PublicApiException('KEY_KIND_NOT_ALLOWED');
    if (!rule.scopes.every((scope) => key.scopes.includes(scope)))
      throw new PublicApiException('INSUFFICIENT_SCOPE');
    return true;
  }
}
