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

/** `developer_api` off (the default everywhere): every route but health answers API_CLOSED. */
@Injectable()
export class DeveloperApiOpenGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (!accessRuleOf(this.reflector, context)) return true;
    if (!(await featureOn(this.database.db, 'developer_api')))
      throw new PublicApiException('API_CLOSED');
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
    const given = /^Bearer (\S+)$/.exec(
      request.headers.authorization ?? '',
    )?.[1];
    if (!given || !parseApiKey(given))
      throw new PublicApiException('UNAUTHENTICATED');
    const key = await findApiKeyByHash(this.database.db, hashApiKey(given));
    if (!key || key.revokedAt || !key.ownerActive)
      throw new PublicApiException('UNAUTHENTICATED');
    request.apiKey = key;
    return true;
  }
}

/**
 * Where the key is used from (a secret key never from a browser, a publishable key only from its
 * listed origins), then the route's kinds and scopes. Runs after the account's limit.
 */
@Injectable()
export class PublicPermissionGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  canActivate(context: ExecutionContext): boolean {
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
