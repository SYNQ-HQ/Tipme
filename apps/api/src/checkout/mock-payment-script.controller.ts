import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Inject,
  NotFoundException,
  type OnApplicationShutdown,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import type { ApiDataResponse } from '@tipme/contracts';
import {
  findCheckoutByReference,
  findGiftByReference,
  OperationError,
} from '@tipme/database';
import type { Logger } from '@tipme/observability';
import {
  MOCK_CARDS,
  type MockBrowserPayment,
  type MockProvider,
  type PaidMethod,
} from '@tipme/payments';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { API_CONFIG, type ApiConfig } from '../config.js';
import { ZodValidationPipe } from '../http/zod-validation.pipe.js';
import { DatabaseProvider } from '../infra/database.js';
import { LOGGER } from '../tokens.js';
import {
  mockFrameHtml,
  mockPaymentScript,
  MOCK_FRAME_PARTS,
} from './mock-payment-script.js';
import {
  mockWebhookUrl,
  settleMockGift,
  settleMockTip,
} from './mock-settlement.js';
import { PAYMENT_PROVIDER_TOKEN } from './payment-provider.provider.js';

const secret = z.string().regex(/^mock_secret_pretend_[0-9a-f]{32}$/);
const secretBody = z.object({ secret }).strict();
const emailBody = z.object({ secret, email: z.email().max(254) }).strict();
const confirmBody = z.discriminatedUnion('method', [
  z.object({ secret, method: z.literal('bank_transfer') }).strict(),
  z
    .object({ secret, method: z.literal('card'), card: z.enum(MOCK_CARDS) })
    .strict(),
]);
const verifyBody = z
  .object({ secret, code: z.string().regex(/^\d{4,8}$/) })
  .strict();
const colour = z.string().regex(/^#[0-9a-f]{6}$/i);
const frameQuery = z.object({
  part: z.enum(MOCK_FRAME_PARTS),
  color: colour.default('#7a32f9'),
  fill: colour.optional(),
  text: colour.default('#1d1a17'),
  edge: colour.default('#6f6a63'),
});

/** What a card pays with, as the partner names it: a tip from abroad is a card charged in dollars. */
const cardOf = (payment: MockBrowserPayment): PaidMethod =>
  payment.currency === 'USD' ? 'USD_CARD' : 'NGN_CARD';

/** How long a pretend transfer takes to arrive. */
const ARRIVES_MS = 6_000;

/**
 * The pretend partner's browser script and the calls it makes (own checkout, step 2): registered only
 * while payments are pretend (mock-checkout.module.ts), which production refuses at startup. It plays
 * what the real script was seen to do in the sandbox; success is a signed webhook to this API, never
 * the browser's word. An email with `+never` keeps a transfer from arriving; `+nocancel` refuses to
 * cancel it. Card numbers stay in the frame: only what the card does is sent.
 */
@Controller('v1/mock-provider/browser')
export class MockPaymentScriptController implements OnApplicationShutdown {
  private readonly webOrigin: string;
  private readonly arrivals = new Set<NodeJS.Timeout>();

  constructor(
    @Inject(API_CONFIG) private readonly config: ApiConfig,
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
    @Inject(PAYMENT_PROVIDER_TOKEN) private readonly provider: MockProvider,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {
    this.webOrigin = new URL(config.WEB_ORIGIN).origin;
  }

  onApplicationShutdown(): void {
    for (const timer of this.arrivals) clearTimeout(timer);
  }

  @Get('script.js')
  @Header('Content-Type', 'text/javascript; charset=utf-8')
  @Header('Cache-Control', 'no-store')
  script(): string {
    return mockPaymentScript;
  }

  @Get('frame')
  frame(
    @Query() query: Record<string, unknown>,
    @Res({ passthrough: true }) response: Response,
  ): string {
    const parsed = frameQuery.safeParse(query);
    if (!parsed.success) throw new BadRequestException();
    response.setHeader('Content-Type', 'text/html; charset=utf-8');
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader(
      'Content-Security-Policy',
      `default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors ${this.webOrigin}`,
    );
    return mockFrameHtml({
      ...parsed.data,
      fill: parsed.data.fill,
      webOrigin: this.webOrigin,
    });
  }

  @Post('read')
  @HttpCode(200)
  async read(
    @Body(new ZodValidationPipe(secretBody)) body: z.infer<typeof secretBody>,
  ): Promise<ApiDataResponse<MockBrowserPayment>> {
    return { data: (await this.find(body.secret)).payment };
  }

  @Post('email')
  @HttpCode(200)
  async email(
    @Body(new ZodValidationPipe(emailBody)) body: z.infer<typeof emailBody>,
  ): Promise<ApiDataResponse<{ saved: true }>> {
    const { reference } = await this.findOpen(body.secret);
    if (!(await this.provider.browser.saveEmail(reference, body.email)))
      throw new OperationError('TIP_NOT_PAYABLE');
    return { data: { saved: true } };
  }

  @Post('confirm')
  @HttpCode(200)
  async confirm(
    @Body(new ZodValidationPipe(confirmBody))
    body: z.infer<typeof confirmBody>,
    @Req() request: Request,
  ): Promise<
    ApiDataResponse<{
      result: 'succeeded' | 'declined' | 'pin' | 'otp' | 'transfer';
      instructions?: MockBrowserPayment['instructions'];
    }>
  > {
    const { reference, payment } = await this.findOpen(body.secret);
    if (!payment.email || !payment.paymentMethods.includes(body.method))
      throw new OperationError('TIP_NOT_PAYABLE');
    if (body.method === 'card') {
      // An open transfer must be cancelled first, as at the partner.
      if (payment.instructions) throw new OperationError('TIP_NOT_PAYABLE');
      if (body.card !== 'ok') return { data: { result: body.card } };
      await this.settle(reference, cardOf(payment), mockWebhookUrl(request));
      return { data: { result: 'succeeded' } };
    }
    const fresh = !payment.instructions;
    const instructions = await this.provider.browser.startTransfer(
      reference,
      payment,
    );
    if (fresh && !payment.email.includes('+never'))
      this.arriveLater(
        body.secret,
        instructions.accountNumber,
        mockWebhookUrl(request),
      );
    return { data: { result: 'transfer', instructions } };
  }

  /** The bank's step: any code of 4 to 8 digits is right, except all zeros. */
  @Post('verify')
  @HttpCode(200)
  async verify(
    @Body(new ZodValidationPipe(verifyBody)) body: z.infer<typeof verifyBody>,
    @Req() request: Request,
  ): Promise<ApiDataResponse<{ result: 'succeeded' | 'declined' }>> {
    const { reference, payment } = await this.findOpen(body.secret);
    if (/^0+$/.test(body.code)) return { data: { result: 'declined' } };
    await this.settle(reference, cardOf(payment), mockWebhookUrl(request));
    return { data: { result: 'succeeded' } };
  }

  @Post('cancel')
  @HttpCode(200)
  async cancel(
    @Body(new ZodValidationPipe(secretBody)) body: z.infer<typeof secretBody>,
  ): Promise<ApiDataResponse<{ cancelled: boolean }>> {
    const { reference, payment } = await this.findOpen(body.secret);
    if (payment.email?.includes('+nocancel'))
      return { data: { cancelled: false } };
    await this.provider.browser.cancelTransfer(reference);
    return { data: { cancelled: true } };
  }

  private async find(value: string) {
    const found = await this.provider.browser.read(value);
    if (!found) throw new NotFoundException();
    return found;
  }

  private async findOpen(value: string) {
    const found = await this.find(value);
    if (found.payment.status !== 'open')
      throw new OperationError('TIP_NOT_PAYABLE');
    return found;
  }

  private arriveLater(value: string, account: string, webhookUrl: string) {
    const timer = setTimeout(() => {
      this.arrivals.delete(timer);
      void this.provider.browser
        .read(value)
        .then(async (found) => {
          // Cancelled or replaced meanwhile: nothing arrives.
          if (found?.payment.instructions?.accountNumber !== account) return;
          await this.settle(found.reference, 'NGN_BANK_TRANSFER', webhookUrl);
        })
        .catch(() =>
          this.logger.warn({ event: 'mock_checkout.delivery_failed' }),
        );
    }, ARRIVES_MS);
    timer.unref();
    this.arrivals.add(timer);
  }

  private async settle(
    reference: string,
    method: PaidMethod,
    webhookUrl: string,
  ): Promise<void> {
    // A gift TipMe collects is opened the same way (own_checkout_gifts).
    const gift = await findGiftByReference(this.database.db, {
      provider: 'mock',
      providerReference: reference,
    });
    if (gift) {
      if (gift.status !== 'pending')
        throw new OperationError('GIFT_NOT_PAYABLE');
      return settleMockGift({
        provider: this.provider,
        reference,
        gift,
        method: method === 'NGN_BANK_TRANSFER' ? 'bank_transfer' : 'card',
        outcome: 'succeed',
        webhookUrl,
        secret: this.config.MOCK_PROVIDER_WEBHOOK_SECRET ?? '',
      });
    }
    const checkout = await findCheckoutByReference(
      this.database.db,
      'mock',
      reference,
    );
    if (!checkout) throw new NotFoundException();
    if (checkout.attemptStatus === 'EXPIRED')
      throw new OperationError('TIP_NOT_PAYABLE');
    await this.provider.markMethod(reference, method);
    await settleMockTip({
      provider: this.provider,
      reference,
      checkout,
      outcome: 'succeed',
      webhookUrl,
      secret: this.config.MOCK_PROVIDER_WEBHOOK_SECRET ?? '',
      logger: this.logger,
    });
  }
}
