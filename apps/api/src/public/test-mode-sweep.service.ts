import {
  Inject,
  Injectable,
  type OnApplicationShutdown,
  type OnModuleInit,
} from '@nestjs/common';
import {
  expireTestCheckouts,
  IDEMPOTENCY_KEEP_MS,
  purgeDeveloperTestData,
  purgeIdempotencyKeys,
} from '@tipme/database';
import type { Logger } from '@tipme/observability';
import { DatabaseProvider } from '../infra/database.js';
import { LOGGER } from '../tokens.js';

const SWEEP_EVERY_MS = 60_000;
/** Retention runs every tenth sweep (10 minutes). */
const PURGE_EVERY_RUNS = 10;
/** Test checkouts, tips and events are kept 30 days. */
export const TEST_DATA_DAYS = 30;
const BATCH = 500;
const MAX_BATCHES = 20;

/**
 * Test mode's clock (step 2): expires due test checkouts so `checkout.expired` is recorded even when
 * nobody reads them, and deletes old test data and idempotency keys. Every public process runs it; a
 * checkout is expired by one UPDATE only and its event is unique, so copies side by side are safe.
 * Failures are logged and retried at the next run.
 */
@Injectable()
export class TestModeSweepService
  implements OnModuleInit, OnApplicationShutdown
{
  private timer: NodeJS.Timeout | null = null;
  private runs = 0;

  constructor(
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  onModuleInit(): void {
    this.timer = setInterval(() => void this.run(new Date()), SWEEP_EVERY_MS);
    this.timer.unref();
  }

  onApplicationShutdown(): void {
    if (this.timer) clearInterval(this.timer);
  }

  async run(now: Date): Promise<void> {
    const db = this.database.db;
    try {
      for (let i = 0; i < MAX_BATCHES; i++)
        if ((await expireTestCheckouts(db, now, { limit: BATCH })) < BATCH)
          break;
      if (this.runs++ % PURGE_EVERY_RUNS === 0) {
        await purgeDeveloperTestData(
          db,
          new Date(now.getTime() - TEST_DATA_DAYS * 86_400_000),
        );
        await purgeIdempotencyKeys(
          db,
          new Date(now.getTime() - IDEMPOTENCY_KEEP_MS),
        );
      }
    } catch (error) {
      this.logger.warn({
        event: 'public_api.test_mode_sweep_failed',
        error: error instanceof Error ? error.name : 'unknown',
      });
    }
  }
}
