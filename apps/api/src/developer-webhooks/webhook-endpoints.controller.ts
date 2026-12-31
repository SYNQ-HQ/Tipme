import { lookup as dnsLookup } from 'node:dns/promises';
import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  webhookEndpointCreateSchema,
  webhookEndpointListQuerySchema,
  webhookEndpointUpdateSchema,
  webhookSecretRollSchema,
  type ApiDataResponse,
  type ApiKeyMode,
  type WebhookDeliveryView,
  type WebhookEndpointView,
  type WebhookEndpointWithSecret,
} from '@tipme/contracts';
import {
  checkWebhookUrl,
  createWebhookEndpoint,
  deleteWebhookEndpoint,
  findWebhookEndpoint,
  listWebhookDeliveries,
  listWebhookEndpoints,
  resendWebhookDelivery,
  rollWebhookSecret,
  sendWebhookTestEvent,
  updateWebhookEndpoint,
  type LiveKeyConfirm,
  type MailSealing,
  type WebhookLookup,
} from '@tipme/database';
import type { z } from 'zod';
import { CsrfGuard } from '../auth/csrf.guard.js';
import {
  CurrentUser,
  SessionGuard,
  type AuthContext,
} from '../auth/session.guard.js';
import { RateLimit } from '../checkout/rate-limit.guard.js';
import { API_CONFIG, type ApiConfig } from '../config.js';
import { held } from '../developer-dashboard/api-keys.controller.js';
import { CodedHttpException } from '../http/coded.exception.js';
import { ZodValidationPipe } from '../http/zod-validation.pipe.js';
import { DatabaseProvider } from '../infra/database.js';
import { MAIL_SEALING } from '../mail/mail-providers.provider.js';
import { FeatureSwitches } from '../switches/feature-switches.service.js';
import { DeveloperOpenGuard } from './developer-open.guard.js';

/** How the API resolves a webhook URL's name at registration (the worker resolves again to send). */
export const WEBHOOK_LOOKUP = Symbol('WEBHOOK_LOOKUP');
export const defaultWebhookLookup: WebhookLookup = (host, options) =>
  dnsLookup(host, options);

const ID = /^we_[0-9A-Za-z]{24}$/;
const DELIVERY_ID = /^whd_[0-9A-Za-z]{24}$/;

/**
 * Developer webhooks (public API step 5; spec "Webhooks (outgoing, new)"): the account's endpoints
 * per mode, their signing secrets, delivery log and Resend. Signed in, for the dashboard (step 6
 * draws the screens): the spec keeps endpoints out of the public API in v1 ("Stays internal"). Every
 * write needs CSRF. A mode answers only while its switch is on (test: `developer_test_mode`, live:
 * `developer_api`); otherwise, and for anyone else's endpoint, the answer is an unknown one. A secret
 * is answered once, when made or rolled, and never logged. Adding a live endpoint, changing its address
 * or rolling its secret takes the live key code, is held for 72 hours after an email change, and emails
 * a notice, as a live key is (28 Dec 2026).
 */
@Controller('v1/me/developer/webhook-endpoints')
@UseGuards(DeveloperOpenGuard, SessionGuard, CsrfGuard)
export class WebhookEndpointsController {
  constructor(
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
    @Inject(FeatureSwitches) private readonly switches: FeatureSwitches,
    @Inject(MAIL_SEALING) private readonly sealing: MailSealing,
    @Inject(WEBHOOK_LOOKUP) private readonly lookup: WebhookLookup,
    @Inject(API_CONFIG) private readonly config: ApiConfig,
  ) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  async list(
    @CurrentUser() auth: AuthContext,
    @Query(new ZodValidationPipe(webhookEndpointListQuerySchema))
    query: z.infer<typeof webhookEndpointListQuerySchema>,
  ): Promise<ApiDataResponse<WebhookEndpointView[]>> {
    await this.modeOpen(query.mode);
    return {
      // With the sealing key: an endpoint from before migration 0172 gets its secret's last 4.
      data: await listWebhookEndpoints(
        this.database.db,
        auth.userId,
        query.mode,
        this.sealing,
      ),
    };
  }

  @Post()
  @HttpCode(201)
  @Header('Cache-Control', 'no-store')
  async create(
    @CurrentUser() auth: AuthContext,
    @Body(new ZodValidationPipe(webhookEndpointCreateSchema))
    body: z.infer<typeof webhookEndpointCreateSchema>,
  ): Promise<ApiDataResponse<WebhookEndpointWithSecret>> {
    await this.modeOpen(body.mode);
    await this.urlAllowed(body.url);
    const confirm = this.confirm(body.mode === 'live', body.emailCode);
    const { endpoint, secret } = await held(() =>
      createWebhookEndpoint(this.database.db, this.sealing, {
        userId: auth.userId,
        mode: body.mode,
        url: body.url,
        events: body.events,
        description: body.description ?? null,
        ...confirm,
      }),
    );
    return { data: { ...endpoint, secret } };
  }

  @Patch(':id')
  @Header('Cache-Control', 'private, no-store')
  async update(
    @CurrentUser() auth: AuthContext,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(webhookEndpointUpdateSchema))
    body: z.infer<typeof webhookEndpointUpdateSchema>,
  ): Promise<ApiDataResponse<WebhookEndpointView>> {
    const current = await this.own(auth, id);
    const { emailCode, ...patch } = body;
    if (patch.url !== undefined) await this.urlAllowed(patch.url);
    const { confirm } = this.confirm(
      current.mode === 'live' &&
        patch.url !== undefined &&
        patch.url !== current.url,
      emailCode,
    );
    return {
      data: await held(() =>
        updateWebhookEndpoint(
          this.database.db,
          auth.userId,
          id,
          patch,
          new Date(),
          confirm,
        ),
      ),
    };
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(
    @CurrentUser() auth: AuthContext,
    @Param('id') id: string,
  ): Promise<void> {
    await this.own(auth, id);
    await deleteWebhookEndpoint(this.database.db, auth.userId, id);
  }

  /** A new signing secret, shown this once; the old one still signs for 24 hours. */
  @Post(':id/roll-secret')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async roll(
    @CurrentUser() auth: AuthContext,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(webhookSecretRollSchema))
    body: z.infer<typeof webhookSecretRollSchema>,
  ): Promise<ApiDataResponse<WebhookEndpointWithSecret>> {
    const current = await this.own(auth, id);
    const { confirm } = this.confirm(current.mode === 'live', body?.emailCode);
    const { endpoint, secret } = await held(() =>
      rollWebhookSecret(
        this.database.db,
        this.sealing,
        auth.userId,
        id,
        new Date(),
        confirm,
      ),
    );
    return { data: { ...endpoint, secret } };
  }

  /** The endpoint's last 30 days of deliveries, newest first. */
  @Get(':id/deliveries')
  @Header('Cache-Control', 'private, no-store')
  async deliveries(
    @CurrentUser() auth: AuthContext,
    @Param('id') id: string,
  ): Promise<ApiDataResponse<WebhookDeliveryView[]>> {
    await this.own(auth, id);
    return {
      data: await listWebhookDeliveries(this.database.db, auth.userId, id),
    };
  }

  /**
   * Resend (spec "Log and replay"): due now, its tries starting again. Each one makes TipMe's worker
   * call the endpoint, so it shares the test-event bucket, 10 a minute per person (re-review of #542);
   * a test ping resent counts towards the 200 test sends a day.
   */
  @Post(':id/deliveries/:deliveryId/resend')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  @RateLimit('developer_test_events')
  async resend(
    @CurrentUser() auth: AuthContext,
    @Param('id') id: string,
    @Param('deliveryId') deliveryId: string,
  ): Promise<ApiDataResponse<WebhookDeliveryView>> {
    await this.own(auth, id);
    if (!DELIVERY_ID.test(deliveryId))
      throw new CodedHttpException(404, 'WEBHOOK_ENDPOINT_NOT_FOUND');
    return {
      data: await resendWebhookDelivery(
        this.database.db,
        auth.userId,
        deliveryId,
        new Date(),
        id,
      ),
    };
  }

  /**
   * "Send a test event" (owner, 18 Dec 2026): one `ping` to this test endpoint alone, due now, signed
   * and logged like any delivery. Test endpoints only.
   */
  @Post(':id/test-event')
  @HttpCode(201)
  @Header('Cache-Control', 'private, no-store')
  @RateLimit('developer_test_events')
  async testEvent(
    @CurrentUser() auth: AuthContext,
    @Param('id') id: string,
  ): Promise<ApiDataResponse<WebhookDeliveryView>> {
    await this.own(auth, id);
    return {
      data: await sendWebhookTestEvent(this.database.db, auth.userId, id),
    };
  }

  /** Test answers while `developer_test_mode` is on, live while `developer_api` is on. */
  private async modeOpen(mode: ApiKeyMode): Promise<void> {
    const open = await this.switches.on(
      mode === 'test' ? 'developer_test_mode' : 'developer_api',
    );
    if (!open) throw new CodedHttpException(404, 'NOT_FOUND');
  }

  /** The account's own endpoint, in a mode that is open; anything else reads as not found. */
  private async own(
    auth: AuthContext,
    id: string,
  ): Promise<WebhookEndpointView> {
    const endpoint = ID.test(id)
      ? await findWebhookEndpoint(this.database.db, auth.userId, id)
      : null;
    if (!endpoint)
      throw new CodedHttpException(404, 'WEBHOOK_ENDPOINT_NOT_FOUND');
    await this.modeOpen(endpoint.mode);
    return endpoint;
  }

  /** What a live change needs: the emailed code. 400 CODE_INVALID without one. */
  private confirm(
    needed: boolean,
    code: string | undefined,
  ): { confirm?: LiveKeyConfirm } {
    if (!needed) return {};
    if (code === undefined) throw new CodedHttpException(400, 'CODE_INVALID');
    return {
      confirm: {
        code,
        secret: this.config.AUTH_CODE_SECRET,
        sealing: this.sealing,
      },
    };
  }

  /** https, a public host, and every address its name resolves to public (spec "Webhooks", Safety). */
  private async urlAllowed(url: string): Promise<void> {
    const checked = await checkWebhookUrl(url, this.lookup);
    if (!checked.ok)
      throw new CodedHttpException(422, 'WEBHOOK_URL_REFUSED', checked.reason);
  }
}
