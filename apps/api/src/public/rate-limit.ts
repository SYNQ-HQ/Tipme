import {
  Inject,
  Injectable,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  OAUTH_APP_REQUESTS_PER_MINUTE,
  PUBLIC_API_REQUESTS_PER_IP_PER_MINUTE,
  TEST_MODE_REQUESTS_PER_MINUTE,
  type DeveloperPlan,
} from '@tipme/contracts';
import {
  developerLimits,
  developerPlanOf,
  type ApiKeyRecord,
  type AccessTokenRecord,
} from '@tipme/database';
import type { Logger } from '@tipme/observability';
import type { Response } from 'express';
import type { Redis } from 'ioredis';
import { rateLimitSubject } from '../checkout/rate-limit.guard.js';
import { API_CONFIG, type ApiConfig } from '../config.js';
import { DatabaseProvider } from '../infra/database.js';
import { REDIS } from '../infra/infra.module.js';
import { LOGGER } from '../tokens.js';
import type { PublicRequest } from './access.js';
import { PublicApiException } from './errors.js';
import {
  appRateBase,
  publicDayKey,
  publicMinuteKey,
  publicRateBase,
  RATE_DAY_MS as DAY_MS,
  RATE_MINUTE_MS as MINUTE_MS,
} from './rate-keys.js';
import { accessRuleOf } from './guards.js';

export interface KeyLimits {
  plan: DeveloperPlan;
  requests_per_minute: number;
  /** Null in test mode: a per-minute limit only. */
  requests_per_day: number | null;
}

/** How long an account's plan and limits are kept in this process before being read again. */
const LIMITS_CACHE_MS = 60_000;
const LIMITS_CACHE_MAX = 10_000;

/** An account's plan and the limits for a key's mode (spec "Limits by plan"; admin-settable rows). */
@Injectable()
export class PublicLimits {
  private readonly kept = new Map<string, { at: number; value: KeyLimits }>();

  constructor(
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
  ) {}

  /** By the account and mode: an API key, or (for `GET /v1/me`'s plan) an app's connected account. */
  async of(
    key: Pick<ApiKeyRecord, 'userId' | 'mode'>,
    now = Date.now(),
  ): Promise<KeyLimits> {
    const cacheKey = `${key.userId}:${key.mode}`;
    const hit = this.kept.get(cacheKey);
    if (hit && now - hit.at < LIMITS_CACHE_MS) return hit.value;
    const plan = await developerPlanOf(this.database.db, key.userId);
    const stored = await developerLimits(this.database.db, plan);
    const value: KeyLimits =
      key.mode === 'test'
        ? {
            plan,
            requests_per_minute: TEST_MODE_REQUESTS_PER_MINUTE,
            requests_per_day: null,
          }
        : { plan, ...stored };
    if (this.kept.size >= LIMITS_CACHE_MAX) this.kept.clear();
    this.kept.set(cacheKey, { at: now, value });
    return value;
  }
}

const secondsLeft = (now: number, windowMs: number) =>
  Math.max(1, Math.ceil((windowMs - (now % windowMs)) / 1000));

/**
 * One address's calls a minute, before any key is looked up: random well-formed keys pass the
 * checksum, so without this each would cost a database read. Fails open when Redis errors.
 */
@Injectable()
export class PublicAddressLimitGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(API_CONFIG) private readonly config: ApiConfig,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (!accessRuleOf(this.reflector, context)) return true;
    const request = context.switchToHttp().getRequest<PublicRequest>();
    const now = Date.now();
    const key = `rl:${this.config.QUEUE_PREFIX}:public:ip:${rateLimitSubject(request.ip)}:m:${Math.floor(now / MINUTE_MS)}`;
    let count: number;
    try {
      const results =
        (await this.redis
          .multi()
          .incr(key)
          .expire(key, MINUTE_MS / 1000)
          .exec()) ?? [];
      if (results.some(([error]) => error))
        throw new Error('rate limit count failed');
      count = Number(results[0]?.[1]);
    } catch {
      this.logger.warn({ event: 'rate_limit.unavailable', route: 'public_ip' });
      return true;
    }
    if (count > PUBLIC_API_REQUESTS_PER_IP_PER_MINUTE)
      throw new PublicApiException('RATE_LIMITED', {
        retryAfterSeconds: secondsLeft(now, MINUTE_MS),
      });
    return true;
  }
}

/**
 * Counts each call against its account, mode and key kind, per minute and, live, per day: more keys
 * buy no more calls, and publishable keys (public by design: anyone can copy one from a web page)
 * have their own count, so they can't use up the server's. Counted before the key's permissions are
 * checked, so refusals count too. Fixed windows in Redis as the app's own limits; fails open when
 * Redis errors (availability first), and says so in the log. The RateLimit headers describe the
 * window closest to its limit, and on a 429 the one that tripped, as Retry-After does.
 */
@Injectable()
export class PublicRateLimitGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(API_CONFIG) private readonly config: ApiConfig,
    @Inject(LOGGER) private readonly logger: Logger,
    @Inject(PublicLimits) private readonly limits: PublicLimits,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (!accessRuleOf(this.reflector, context)) return true;
    const request = context.switchToHttp().getRequest<PublicRequest>();
    const response = context.switchToHttp().getResponse<Response>();
    const caller = request.caller;
    if (caller?.type === 'app') return this.countApp(caller.app, response);
    const key = request.apiKey;
    if (!key) throw new PublicApiException('UNAUTHENTICATED');
    const limits = await this.limits.of(key);
    const now = Date.now();
    const base = publicRateBase(
      this.config.QUEUE_PREFIX,
      key.mode,
      key.kind,
      key.userId,
    );
    const minuteKey = publicMinuteKey(base, now);
    const dayKey = publicDayKey(base, now);
    let minute: number;
    let day: number | null = null;
    try {
      const multi = this.redis
        .multi()
        .incr(minuteKey)
        .expire(minuteKey, MINUTE_MS / 1000);
      if (limits.requests_per_day !== null)
        multi.incr(dayKey).expire(dayKey, DAY_MS / 1000);
      const results = (await multi.exec()) ?? [];
      if (results.some(([error]) => error))
        throw new Error('rate limit count failed');
      minute = Number(results[0]?.[1]);
      if (limits.requests_per_day !== null) day = Number(results[2]?.[1]);
    } catch {
      this.logger.warn({ event: 'rate_limit.unavailable', route: 'public' });
      return true;
    }
    const windows = [
      {
        limit: limits.requests_per_minute,
        used: minute,
        reset: secondsLeft(now, MINUTE_MS),
      },
      ...(day !== null && limits.requests_per_day !== null
        ? [
            {
              limit: limits.requests_per_day,
              used: day,
              reset: secondsLeft(now, DAY_MS),
            },
          ]
        : []),
    ];
    const over = windows.filter((w) => w.used > w.limit);
    // Over: the window that keeps it shut longest. Else the one with the fewest calls left.
    const shown =
      over.length > 0
        ? over.reduce((a, b) => (b.reset > a.reset ? b : a))
        : windows.reduce((a, b) =>
            b.limit - b.used < a.limit - a.used ? b : a,
          );
    response.setHeader('RateLimit-Limit', String(shown.limit));
    response.setHeader(
      'RateLimit-Remaining',
      String(Math.max(0, shown.limit - shown.used)),
    );
    response.setHeader('RateLimit-Reset', String(shown.reset));
    if (over.length > 0)
      throw new PublicApiException('RATE_LIMITED', {
        retryAfterSeconds: shown.reset,
      });
    return true;
  }

  /**
   * An app's calls (decision 13): one window per app, mode and minute across all its grants: 60 a
   * minute unreviewed or in test, 600 reviewed. The connected account's own window is not charged.
   */
  private async countApp(
    app: AccessTokenRecord,
    response: Response,
  ): Promise<boolean> {
    const limit =
      app.mode === 'test'
        ? OAUTH_APP_REQUESTS_PER_MINUTE.test
        : app.reviewState === 'reviewed'
          ? OAUTH_APP_REQUESTS_PER_MINUTE.reviewed
          : OAUTH_APP_REQUESTS_PER_MINUTE.unreviewed;
    const now = Date.now();
    const key = publicMinuteKey(
      appRateBase(this.config.QUEUE_PREFIX, app.mode, app.appUuid),
      now,
    );
    let used: number;
    try {
      const results =
        (await this.redis
          .multi()
          .incr(key)
          .expire(key, MINUTE_MS / 1000)
          .exec()) ?? [];
      if (results.some(([error]) => error))
        throw new Error('rate limit count failed');
      used = Number(results[0]?.[1]);
    } catch {
      this.logger.warn({ event: 'rate_limit.unavailable', route: 'public' });
      return true;
    }
    const reset = secondsLeft(now, MINUTE_MS);
    response.setHeader('RateLimit-Limit', String(limit));
    response.setHeader(
      'RateLimit-Remaining',
      String(Math.max(0, limit - used)),
    );
    response.setHeader('RateLimit-Reset', String(reset));
    if (used > limit)
      throw new PublicApiException('RATE_LIMITED', {
        retryAfterSeconds: reset,
      });
    return true;
  }
}
