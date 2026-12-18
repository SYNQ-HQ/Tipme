import {
  Inject,
  Injectable,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { parseApiKey } from '@tipme/contracts';
import { featureOn, findApiKeyByHash, hashApiKey } from '@tipme/database';
import type { Logger } from '@tipme/observability';
import { HealthController } from '../health/health.controller.js';
import { DatabaseProvider } from '../infra/database.js';
import { LOGGER } from '../tokens.js';
import {
  PUBLIC_ACCESS,
  type PublicAccessRule,
  type PublicRequest,
} from './access.js';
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
  // Fail closed: a public route always says who may call it.
  throw new PublicApiException('NOT_FOUND');
}

/** The key in the request's `Authorization` header, if it is one (shape and checksum only). */
export const bearerKeyOf = (request: PublicRequest): string | undefined => {
  const given = /^Bearer (\S+)$/.exec(request.headers.authorization ?? '')?.[1];
  return given && parseApiKey(given) ? given : undefined;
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
 * The API key (spec "Keys"): shape and checksum first, so noise never reaches the database; then the
 * stored hash, its revocation and its owner. What the key may do is checked after the account's
 * limit has counted the call (PublicPermissionGuard), so refusals cost the caller like any call.
 */
@Injectable()
export class ApiKeyGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (!accessRuleOf(this.reflector, context)) return true;
    const request = context.switchToHttp().getRequest<PublicRequest>();
    const given = bearerKeyOf(request);
    if (!given) throw new PublicApiException('UNAUTHENTICATED');
    const key = await findApiKeyByHash(this.database.db, hashApiKey(given));
    // A rolled-out key (step 6a) answers as revoked once its 24 hours end.
    if (
      !key ||
      key.revokedAt ||
      (key.expiresAt && key.expiresAt <= new Date()) ||
      !key.ownerActive
    )
      throw new PublicApiException('UNAUTHENTICATED');
    request.apiKey = key;
    return true;
  }
}

/**
 * Where the key is used from (a secret key never from a browser, a publishable key only from its
 * listed origins), then the route's kinds and scopes. Runs after the account's limit, so a flood of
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
    const key = request.apiKey;
    if (!key) throw new PublicApiException('UNAUTHENTICATED');
    const origin = request.headers.origin;
    if (key.kind === 'secret' && origin !== undefined) {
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
