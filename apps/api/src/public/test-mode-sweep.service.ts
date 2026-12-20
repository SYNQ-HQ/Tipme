import {
  Inject,
  Injectable,
  type OnApplicationShutdown,
  type OnModuleInit,
} from '@nestjs/common';
import {
  API_EVENT_DAYS,
  expireApiCheckouts,
  expireTestCheckouts,
  IDEMPOTENCY_KEEP_MS,
  purgeDeveloperTestData,
  purgeApiEvents,
  purgeIdempotencyKeys,
  purgeKeyAlerts,
  purgeOAuthLeftovers,
  releaseStaleApiCheckoutClaims,
} from '@tipme/database';
import type { Logger } from '@tipme/observability';
import type { Redis } from 'ioredis';
import { randomUUID } from 'node:crypto';
import { API_CONFIG, type ApiConfig } from '../config.js';
import { DatabaseProvider } from '../infra/database.js';
import { REDIS } from '../infra/infra.module.js';
import { LOGGER } from '../tokens.js';

const SWEEP_EVERY_MS = 60_000;
/** Retention runs every tenth sweep (10 minutes). */
const PURGE_EVERY_RUNS = 10;
/** Step 10: key-leak alerts are kept one year. */
export const KEY_ALERT_DAYS = 365;
/** Test checkouts, tips and events are kept 30 days. */
export const TEST_DATA_DAYS = 30;
const BATCH = 500;
const MAX_BATCHES = 20;
/** Longer than a run can take; a copy that dies holding it frees it within this. */
const LOCK_MS = 5 * 60_000;
/** Deletes the lock only while it is still this run's (it may have lapsed and been taken). */
const RELEASE = `if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) end return 0`;

/**
 * The checkouts' clock (step 2; live checkouts from step 3): expires due test and live checkouts so
 * `checkout.expired` is recorded even when nobody reads them, releases live claims whose Pay died
 * before an intent was made, and deletes old test data, idempotency keys, (step 4) live events and (step 8) expired OAuth codes and tokens. Every public process runs it, but
 * one run at a time: a run is skipped while this process's last one is still going, or while another
 * copy holds the Redis lock, so two copies never run the batched deletes at once. Failures are logged
 * and retried at the next run.
 */
@Injectable()
export class TestModeSweepService
  implements OnModuleInit, OnApplicationShutdown
{
  private timer: NodeJS.Timeout | null = null;
  private runs = 0;
  private running = false;
  private readonly lockKey: string;

  constructor(
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(API_CONFIG) config: ApiConfig,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {
    this.lockKey = `${config.QUEUE_PREFIX}:public:test-mode-sweep`;
  }

  onModuleInit(): void {
    this.timer = setInterval(() => void this.run(new Date()), SWEEP_EVERY_MS);
    this.timer.unref();
  }

  onApplicationShutdown(): void {
    if (this.timer) clearInterval(this.timer);
  }

  /** One sweep; false when skipped because another run (here or in another copy) is going. */
  async run(now: Date): Promise<boolean> {
    if (this.running) return false;
    this.running = true;
    const token = randomUUID();
    let locked = false;
    try {
      locked =
        (await this.redis.set(this.lockKey, token, 'PX', LOCK_MS, 'NX')) ===
        'OK';
      if (!locked) return false;
      await this.sweep(now);
      return true;
    } catch (error) {
      this.logger.warn({
        event: 'public_api.test_mode_sweep_failed',
        error: error instanceof Error ? error.name : 'unknown',
      });
      return true;
    } finally {
      if (locked)
        await this.redis.eval(RELEASE, 1, this.lockKey, token).catch(() => 0);
      this.running = false;
    }
  }

  private async sweep(now: Date): Promise<void> {
    const db = this.database.db;
    for (let i = 0; i < MAX_BATCHES; i++)
      if ((await expireTestCheckouts(db, now, { limit: BATCH })) < BATCH) break;
    // Live checkouts (step 3): the same clock, on the live table; the two modes never meet here.
    for (let i = 0; i < MAX_BATCHES; i++)
      if ((await expireApiCheckouts(db, now, { limit: BATCH })) < BATCH) break;
    await releaseStaleApiCheckoutClaims(db, now, BATCH);
    if (this.runs++ % PURGE_EVERY_RUNS === 0) {
      await purgeDeveloperTestData(
        db,
        new Date(now.getTime() - TEST_DATA_DAYS * 86_400_000),
      );
      await purgeIdempotencyKeys(
        db,
        new Date(now.getTime() - IDEMPOTENCY_KEEP_MS),
      );
      // Step 4: live events are kept 30 days (`GET /v1/events` shows no older ones).
      await purgeApiEvents(
        db,
        new Date(now.getTime() - API_EVENT_DAYS * 86_400_000),
      );
      // Step 8, fix round 1 (M-7): OAuth codes and tokens a day past expiry, and unused logos. Here,
      // not a queued job, so nothing is left in Redis (the 21 Nov Redis-full incident).
      await purgeOAuthLeftovers(db, now, { batch: BATCH });
      // Step 10: key-leak alerts, one year.
      await purgeKeyAlerts(
        db,
        new Date(now.getTime() - KEY_ALERT_DAYS * 86_400_000),
        { batch: BATCH },
      );
    }
  }
}
