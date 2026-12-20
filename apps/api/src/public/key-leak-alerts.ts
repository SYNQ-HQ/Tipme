import { Inject, Injectable } from '@nestjs/common';
import {
  refuseBrowserKey,
  type ApiKeyRecord,
  type MailSealing,
} from '@tipme/database';
import type { Logger } from '@tipme/observability';
import type { Redis } from 'ioredis';
import { API_CONFIG, type ApiConfig } from '../config.js';
import { DatabaseProvider } from '../infra/database.js';
import { REDIS } from '../infra/infra.module.js';
import { MAIL_SEALING } from '../mail/mail-providers.provider.js';
import { LOGGER } from '../tokens.js';

const DAY_SECONDS = 86_400;

/**
 * A secret key sent from a browser has probably leaked (spec "Keys"): its owner is emailed (owner,
 * 18 Dec 2026), at most once a day per key. A Redis mark keeps a flood of such calls from becoming a
 * flood of database writes; when Redis can't answer, the mail queue's own dedupe key (key and UTC
 * day) still sends one. Never throws: the refusal is the answer whatever happens here.
 */
@Injectable()
export class KeyLeakAlerts {
  constructor(
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(API_CONFIG) private readonly config: ApiConfig,
    @Inject(MAIL_SEALING) private readonly sealing: MailSealing,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  async secretKeyInBrowser(key: ApiKeyRecord): Promise<void> {
    const mark = `rl:${this.config.QUEUE_PREFIX}:public:leakmail:${key.uuid}`;
    try {
      try {
        if ((await this.redis.exists(mark)) === 1) return;
      } catch {
        // Redis can't answer: the mail queue's dedupe key still sends one a day.
      }
      // Step 10: the mail and the staff's leak alert (Ops → Developers → Leak alerts) together.
      await refuseBrowserKey(this.database.db, this.sealing, {
        keyUuid: key.uuid,
      });
      // Only once the mail is queued (review of #542, M5): a failed queue tries again next call.
      try {
        await this.redis.set(mark, '1', 'EX', DAY_SECONDS);
      } catch {
        // As above.
      }
    } catch (error) {
      this.logger.warn({
        event: 'public_api.key_leak_mail_failed',
        key_id: key.publicId,
        error: error instanceof Error ? error.name : 'unknown',
      });
    }
  }
}
