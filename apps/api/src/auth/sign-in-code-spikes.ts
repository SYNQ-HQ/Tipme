import { Inject, Injectable } from '@nestjs/common';
import { openIssue } from '@tipme/database';
import type { Logger } from '@tipme/observability';
import type { Redis } from 'ioredis';
import { API_CONFIG, type ApiConfig } from '../config.js';
import { DatabaseProvider } from '../infra/database.js';
import { REDIS } from '../infra/infra.module.js';
import { LOGGER } from '../tokens.js';

const HOUR_MS = 3_600_000;

/**
 * Counts sign-in codes sent to addresses with no account, across TipMe, per clock hour. Past
 * RATE_LIMIT_SIGN_IN_CODE_SPIKE_PER_HOUR it opens one `sign_in_code_spike` issue for that hour, for staff:
 * someone may be using sign-in to flood inboxes, which harms our sender reputation. An alert only:
 * it never blocks a code, and any failure here is logged and ignored.
 */
@Injectable()
export class SignInCodeSpikes {
  constructor(
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(API_CONFIG) private readonly config: ApiConfig,
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  async sentToNoAccount(now = new Date()): Promise<void> {
    const hour = Math.floor(now.getTime() / HOUR_MS);
    try {
      const key = `sign-in-spike:${this.config.QUEUE_PREFIX}:${hour}`;
      const results = await this.redis
        .multi()
        .incr(key)
        .expire(key, (2 * HOUR_MS) / 1000)
        .exec();
      const [incr] = results ?? [];
      if (!incr || incr[0]) throw new Error('spike count failed');
      if (Number(incr[1]) <= this.config.RATE_LIMIT_SIGN_IN_CODE_SPIKE_PER_HOUR)
        return;
      // Every request past the threshold tries until the issue is open, so a failed write is retried;
      // the hour's dedupe key keeps it to one issue, and the mark stops the writes once it is open.
      const opened = `sign-in-spike-opened:${this.config.QUEUE_PREFIX}:${hour}`;
      if (await this.redis.get(opened)) return;
      await this.openSpikeIssue(hour, now);
      await this.redis.set(opened, '1', 'EX', (2 * HOUR_MS) / 1000);
      this.logger.warn({ event: 'auth.sign_in_code_spike', hour });
    } catch {
      this.logger.warn({ event: 'auth.sign_in_code_spike_unavailable' });
    }
  }

  /** The staff issue for one hour's spike; the hour's dedupe key keeps it to one. */
  protected async openSpikeIssue(hour: number, now: Date): Promise<void> {
    await openIssue(this.database.db, {
      dedupeKey: `sign_in_code_spike.${hour}`,
      kind: 'sign_in_code_spike',
      subject: {},
      now,
      note: `Hour starting ${new Date(hour * HOUR_MS).toISOString()}; threshold ${this.config.RATE_LIMIT_SIGN_IN_CODE_SPIKE_PER_HOUR}.`,
    });
  }
}
