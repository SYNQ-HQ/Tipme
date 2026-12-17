import { Module } from '@nestjs/common';
import { mailSealingProvider } from '../mail/mail-providers.provider.js';
import { DeveloperOpenGuard } from './developer-open.guard.js';
import {
  defaultWebhookLookup,
  WEBHOOK_LOOKUP,
  WebhookEndpointsController,
} from './webhook-endpoints.controller.js';

/** Developer webhook endpoints for the dashboard (public API step 5). The worker sends. */
@Module({
  controllers: [WebhookEndpointsController],
  providers: [
    DeveloperOpenGuard,
    mailSealingProvider,
    { provide: WEBHOOK_LOOKUP, useValue: defaultWebhookLookup },
  ],
})
export class DeveloperWebhooksModule {}
