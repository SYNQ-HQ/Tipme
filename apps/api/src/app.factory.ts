import type { Server } from 'node:http';
import { LIVE_BACKGROUND_HEADER } from '@tipme/contracts';
import type { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import {
  createErrorReporter,
  createLogger,
  type DestinationStream,
} from '@tipme/observability';
import { AppModule } from './app.module.js';
import { ApiExceptionFilter } from './http/api-exception.filter.js';
import { requestContext } from './http/request-context.middleware.js';
import { previewGate } from './http/preview-gate.middleware.js';
import { SERVICE_NAME, type ApiConfig } from './config.js';
import { mailWebhookBody } from './mail/raw-body.middleware.js';
import { changelogWebhookBody } from './changelog/changelog-body.middleware.js';
import { liveGate } from './live/live-gate.middleware.js';
import { LiveHubService } from './live/live-hub.service.js';

const CROSS_ORIGIN_PATHS = [
  '/v1/tip-quotes',
  '/v1/tip-intents',
  '/v1/tips/',
  // A giver's gift (TipMe Giving, Task 18) and receipt (Task 12): a guest's, like a tip's; the receipt
  // is read with a bearer token. Never credentialed.
  '/v1/gifts',
  '/v1/mock-provider/',
  // The pretend pay page for public API test checkouts (step 2): test tables only, never credentialed.
  '/v1/test-checkouts/',
  // TipMe's hosted page for public API live checkouts (step 3): its Pay is the tip page's own flow.
  // Never credentialed.
  '/v1/hosted-checkouts/',
  '/v1/events',
  '/v1/vitals',
  // Reporting a page from its public page (PR-013); profile reads are public data anyway.
  '/v1/profiles/',
  // A business location page's "I don't see them" search (PR B4): public, never credentialed.
  '/v1/b/',
  // Paid Pro's public price, read by the /pro page in the browser (ADR-0015): never credentialed.
  '/v1/pro/',
  // The public Free and Pro fee percents, read in the browser by Settings → Plan and the ops Pages
  // tab (UI-01). Public numbers, GET only, never credentialed.
  '/v1/plan-fees',
  // A verified business's public logo, drawn on a printed sign's canvas: the browser loads it with
  // CORS so the canvas can still be downloaded. Public bytes, GET only, never credentialed.
  '/v1/business-logos/',
  // A verified organisation's public logo, drawn on its printed giving codes the same way
  // (TipMe Giving, Task 10). Public bytes, GET only, never credentialed.
  '/v1/giving-images/',
];
// Recipient routes carry the session cookie, so the browser must send credentials.
const CREDENTIALED_PATHS = [
  '/v1/auth/',
  '/v1/me/',
  '/v1/payout-banks',
  '/v1/dev/',
  '/v1/handles/',
  '/v1/ops/',
  // An organisation's bank (Giving slice 3a): the owner's dashboard reads and saves it from the
  // browser, with the session cookie. (Gift checkout, `/v1/gifts`, never carries one.)
  '/v1/giving/organisations/',
  // Referral links: the web's /r page and sign-up form post with the referral cookie (Task 8).
  '/v1/referrals/',
  // Invites to get a tip (28 Dec 2026): the session, or the secret a signed-out supporter's browser holds.
  '/v1/tip-invites',
  // An accountant's link to a business's reports (ADR-0028): the cookie a right code gave their browser.
  '/v1/report-links/',
  // Connect with TipMe's consent page (public API step 8): check reads the session, decide needs it.
  '/v1/oauth/authorize/',
];

export interface CreateAppOptions {
  logDestination?: DestinationStream;
}

export async function createApp(
  config: ApiConfig,
  options: CreateAppOptions = {},
): Promise<INestApplication> {
  const logger = createLogger({
    service: SERVICE_NAME,
    level: config.LOG_LEVEL,
    destination: options.logDestination,
  });
  // Nest's own text logger is off: all output is structured JSON from our logger.
  const app = await NestFactory.create<NestExpressApplication>(
    AppModule.forRoot(config, logger),
    {
      bodyParser: false,
      // Webhook signatures are verified against the exact bytes received.
      rawBody: true,
      logger: false,
    },
  );
  app.use(requestContext(logger));
  const preview =
    config.DEPLOYMENT_MODE === 'preview' ? config.PREVIEW_PASSWORD : undefined;
  // Only with known proxies: otherwise any client could choose its own rate-limit identity.
  if (config.TRUST_PROXY_HOPS > 0)
    app.set('trust proxy', config.TRUST_PROXY_HOPS);
  // Only checkout and recipient routes accept cross-origin calls, and only from the web app.
  // Only recipient routes allow credentials (the session cookie); checkout never does.
  const webOrigin = new URL(config.WEB_ORIGIN).origin;
  app.enableCors((request, callback) => {
    const url = (request as { url?: string }).url ?? '';
    // In preview every browser call carries the preview cookie, so every path is credentialed.
    const credentialed =
      Boolean(preview) ||
      CREDENTIALED_PATHS.some((path) => url.startsWith(path));
    callback(null, {
      origin:
        credentialed || CROSS_ORIGIN_PATHS.some((path) => url.startsWith(path))
          ? [webOrigin]
          : false,
      methods: credentialed
        ? ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']
        : ['GET', 'POST', 'OPTIONS'],
      // LIVE_BACKGROUND_HEADER: a staff read a live stream started (OpsGuard: not activity).
      allowedHeaders: preview
        ? // Preview: every call is credentialed, so allow both kinds' headers.
          [
            'content-type',
            'x-tipme-csrf',
            'idempotency-key',
            'authorization',
            'x-tipme-device',
            LIVE_BACKGROUND_HEADER,
          ]
        : credentialed
          ? [
              'content-type',
              'x-tipme-csrf',
              'idempotency-key',
              LIVE_BACKGROUND_HEADER,
            ]
          : // x-tipme-device: a giver's per-tab id, for gift starts' limit (Task 18).
            [
              'content-type',
              'authorization',
              'idempotency-key',
              'x-tipme-device',
            ],
      // The art route says when it drew a marked preview. Retry-After: the web waits that long
      // before its one retry of a refused read (session-client.ts); unexposed, it can't read it.
      exposedHeaders: ['x-qr-preview', 'retry-after'],
      credentials: credentialed,
    });
  });
  // Staging/preview: nothing but health, release and signed webhooks without the password. After
  // CORS, so the web app can read its 401 and send the person to the password page when the ticket
  // has run out (10 Dec 2026); CORS answers preflights itself, so they still need no ticket.
  if (preview) app.use(previewGate(preview));
  // After CORS (a 204 the browser can read ends EventSource for good) and before any guard.
  app.use(
    liveGate({
      enabled: config.LIVE_UPDATES_ENABLED,
      metrics: app.get(LiveHubService).metrics,
    }),
  );
  app.use(mailWebhookBody);
  app.use(changelogWebhookBody);
  app.useBodyParser('json', { limit: '16kb' });
  app.useGlobalFilters(
    new ApiExceptionFilter(
      logger,
      createErrorReporter({
        dsn: config.SENTRY_DSN,
        service: 'api',
        environment:
          config.SENTRY_ENVIRONMENT ??
          (config.DEPLOYMENT_MODE === 'preview' ? 'staging' : config.NODE_ENV),
        release: config.GIT_SHA,
      }),
    ),
  );
  const server = app.getHttpServer() as Server;
  server.requestTimeout = 10_000;
  // Must not exceed requestTimeout to have any effect.
  server.headersTimeout = 10_000;
  server.keepAliveTimeout = 5_000;
  return app;
}
