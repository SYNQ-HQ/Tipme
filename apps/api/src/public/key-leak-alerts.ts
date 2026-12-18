import { Inject, Injectable } from '@nestjs/common';
import {
  queueSecretKeyInBrowserMail,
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
    try {
      let first = true;
      try {
        first =
          (await this.redis.set(
            `rl:${this.config.QUEUE_PREFIX}:public:leakmail:${key.uuid}`,
            '1',
            'EX',
            DAY_SECONDS,
            'NX',
          )) === 'OK';
      } catch {
        first = true;
      }
      if (!first) return;
      await queueSecretKeyInBrowserMail(this.database.db, this.sealing, {
        keyUuid: key.uuid,
      });
    } catch (error) {
      this.logger.warn({
        event: 'public_api.key_leak_mail_failed',
        key_id: key.publicId,
        error: error instanceof Error ? error.name : 'unknown',
      });
    }
  }
}
