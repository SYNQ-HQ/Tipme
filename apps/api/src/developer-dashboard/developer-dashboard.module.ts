import { Module } from '@nestjs/common';
import { DeveloperOpenGuard } from '../developer-webhooks/developer-open.guard.js';
import { mailSealingProvider } from '../mail/mail-providers.provider.js';
import {
  ApiKeyRevokeController,
  ApiKeysController,
} from './api-keys.controller.js';
import { DeveloperReadsController } from './developer-reads.controller.js';

/**
 * The developer dashboard's API (public API step 6a): keys, the getting-started steps, the request
 * log and usage. "Send a test event" sits with the webhook routes (DeveloperWebhooksModule).
 */
@Module({
  controllers: [
    ApiKeysController,
    ApiKeyRevokeController,
    DeveloperReadsController,
  ],
  providers: [DeveloperOpenGuard, mailSealingProvider],
})
export class DeveloperDashboardModule {}
