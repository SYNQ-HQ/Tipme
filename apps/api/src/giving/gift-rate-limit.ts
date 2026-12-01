import { Inject, Injectable } from '@nestjs/common';
import type { Logger } from '@tipme/observability';
import type { Redis } from 'ioredis';
import { API_CONFIG, type ApiConfig } from '../config.js';
import {
  RateLimitedException,
  rateLimitSubject,
} from '../checkout/rate-limit.guard.js';
import { REDIS } from '../infra/infra.module.js';
import { LOGGER } from '../tokens.js';

// TipMe Giving, Task 18 (spec §9a): a whole congregation gives behind one church Wi-Fi address on a
// Sunday, so gift starts are limited per device, not per address (plan Review Focus 1). The tip
// `intents` per-address limit does not apply here.

/** Per device key a minute: a giver retrying is a few; a script on one device stops here. */
export const GIFT_STARTS_PER_DEVICE_PER_MIN = 30;
/** Per organisation a minute: far above any service's rush, below a flood. */
export const GIFT_STARTS_PER_ORGANISATION_PER_MIN = 3_000;
/** Per address (IPv4, or IPv6 /64) a minute: a ceiling a full church still fits under. */
export const GIFT_STARTS_PER_ADDRESS_PER_MIN = 2_000;

/** `x-tipme-device`: a random id the give page keeps in sessionStorage. Anything else is no key. */
const DEVICE_KEY = /^[A-Za-z0-9_-]{16,64}$/;
const WINDOW_MS = 60_000;

/**
 * Counts a gift start against its device (or, with no usable device key, its address at the
 * device's allowance), its organisation and its address. Fixed one-minute windows in Redis, as the
 * other limits. Fails open when Redis errors, logged: a giver is never stopped by our outage.
 */
@Injectable()
export class GiftRateLimit {
  constructor(
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(API_CONFIG) private readonly config: ApiConfig,
    @Inject(LOGGER) private readonly logger: Pick<Logger, 'warn'>,
  ) {}

  async consume(input: {
    device: string | undefined;
    ip: string | undefined;
    organisation: string;
  }): Promise<void> {
    const address = rateLimitSubject(input.ip);
    const device =
      input.device && DEVICE_KEY.test(input.device)
        ? `device:${input.device}`
        : `address:${address}`;
    const now = Date.now();
    const window = Math.floor(now / WINDOW_MS);
    const key = (part: string) =>
      `rl:${this.config.QUEUE_PREFIX}:gift_start:${part}:${window}`;
    const limits: [string, number][] = [
      [key(`address:${address}`), GIFT_STARTS_PER_ADDRESS_PER_MIN],
      [
        key(`organisation:${input.organisation.toLowerCase()}`),
        GIFT_STARTS_PER_ORGANISATION_PER_MIN,
      ],
      [key(device), GIFT_STARTS_PER_DEVICE_PER_MIN],
    ];
    let counts: number[];
    try {
      const multi = this.redis.multi();
      for (const [name] of limits)
        multi.incr(name).expire(name, WINDOW_MS / 1000);
      const results = await multi.exec();
      if (!results || results.some(([error]) => error))
        throw new Error('rate limit count failed');
      counts = limits.map((_, i) => Number(results[i * 2]?.[1]));
    } catch {
      this.logger.warn({
        event: 'rate_limit.unavailable',
        route: 'gift_start',
      });
      return;
    }
    if (counts.some((n, i) => n > (limits[i]?.[1] ?? Infinity)))
      throw new RateLimitedException(
        Math.max(1, Math.ceil((WINDOW_MS - (now % WINDOW_MS)) / 1000)),
      );
  }
}
