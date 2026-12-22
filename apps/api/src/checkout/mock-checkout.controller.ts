import {
  Body,
  Controller,
  Get,
  Inject,
  NotFoundException,
  Param,
  Post,
  Req,
} from '@nestjs/common';
import type { ApiDataResponse } from '@tipme/contracts';
import {
  businessProReturnPath,
  findCheckoutByReference,
  findGiftByReference,
  findProPurchaseByReference,
  givingProReturnPath,
  myProPurchaseById,
  OperationError,
} from '@tipme/database';
import type { Logger } from '@tipme/observability';
import {
  mockProviderFee,
  planScenario,
  runScenario,
  type MockProvider,
} from '@tipme/payments';
import { randomUUID } from 'node:crypto';
import type { Request } from 'express';
import { z } from 'zod';
import { API_CONFIG, type ApiConfig } from '../config.js';
import {
  ValidationFailedException,
  ZodValidationPipe,
} from '../http/zod-validation.pipe.js';
import { DatabaseProvider } from '../infra/database.js';
import { LOGGER } from '../tokens.js';
import { PAYMENT_PROVIDER_TOKEN } from './payment-provider.provider.js';

const REFERENCE = /^mock_pay_[0-9a-f-]{36}$/;
// You collect (plan Task 7): a pretend tip checkout on TipMe's own account (Task 4's mock).
const COLLECT_REFERENCE = /^platform:mock_collect_[0-9a-f-]{36}$/;
// Paid Pro (ADR-0015): a pretend checkout on TipMe's own account.
const PRO_REFERENCE = /^mock_pro_[0-9a-f-]{36}$/;
// TipMe Giving (Task 18): a pretend gift checkout.
const GIFT_REFERENCE = /^mock_gift_[0-9a-f-]{36}$/;
const outcomeSchema = z
  .object({
    outcome: z.enum([
      'succeed',
      'decline',
      'pending-then-succeed',
      'no-reply',
      'wrong-amount',
    ]),
    // Pro and gifts: how the pretend payer paid. Tips ignore it.
    method: z.enum(['card', 'bank_transfer']).optional(),
  })
  .strict();

/**
 * The pretend provider's hosted checkout (development only: the mock is refused in production).
 * Choosing an outcome plays the PR-006 scenario as signed webhooks to this API, exactly as a real
 * provider would; the status screen then reads only what those webhooks proved.
 */
@Controller('v1/mock-provider/checkout')
export class MockCheckoutController {
  private readonly webOrigin: string;

  constructor(
    @Inject(API_CONFIG) private readonly config: ApiConfig,
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
    @Inject(PAYMENT_PROVIDER_TOKEN) private readonly provider: MockProvider,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {
    this.webOrigin = new URL(config.WEB_ORIGIN).origin;
  }

  @Get(':reference')
  async summary(@Param('reference') reference: string): Promise<
    ApiDataResponse<{
      amountMinor: string;
      currency: string;
      recipientDisplayName: string;
      /** A gift's: the methods the server chose for it, in order (profit guards, G12). */
      methods?: ('card' | 'bank_transfer')[];
    }>
  > {
    if (await this.isGift(reference)) {
      const gift = await this.findGift(reference);
      // Like an expired hosted session: a decided gift can't be paid here.
      if (gift.status !== 'pending') throw new NotFoundException();
      return {
        data: {
          amountMinor: gift.amountMinor.toString(),
          currency: gift.currency,
          recipientDisplayName: gift.organisationName,
          methods: await this.giftMethods(reference),
        },
      };
    }
    if (PRO_REFERENCE.test(reference)) {
      const purchase = await this.findPro(reference);
      return {
        data: {
          amountMinor: purchase.amountMinor.toString(),
          currency: purchase.currency,
          recipientDisplayName: 'TipMe Pro',
        },
      };
    }
    const checkout = await this.find(reference);
    return {
      data: {
        amountMinor: checkout.chargeMinor.toString(),
        currency: checkout.currency,
        recipientDisplayName: checkout.recipientDisplayName,
      },
    };
  }

  @Post(':reference')
  async pay(
    @Param('reference') reference: string,
    @Body(new ZodValidationPipe(outcomeSchema))
    body: z.infer<typeof outcomeSchema>,
    @Req() request: Request,
  ): Promise<ApiDataResponse<{ returnUrl: string }>> {
    if (PRO_REFERENCE.test(reference))
      return this.payPro(reference, body, request);
    if (await this.isGift(reference))
      return this.payGift(reference, body, request);
    const checkout = await this.find(reference);
    // Only the first choice plays; a repeat (back button, double tap) just returns to the receipt.
    if (await this.provider.chooseScenario(reference, body.outcome)) {
      const plan = planScenario(body.outcome, {
        reference,
        attemptId: checkout.attemptId,
        amountMinor: checkout.chargeMinor,
        currency: checkout.currency,
        feeMinor: mockProviderFee(checkout.chargeMinor),
      });
      // The API's own listening socket, never the request's Host header.
      const local = request.socket.localAddress ?? '127.0.0.1';
      const host = local.includes(':') ? `[${local}]` : local;
      const deliver = (part: typeof plan) =>
        runScenario({
          plan: part,
          webhookUrl: `http://${host}:${request.socket.localPort}/v1/webhooks/mock`,
          secret: this.config.MOCK_PROVIDER_WEBHOOK_SECRET ?? '',
        });
      const settle = () => this.provider.settle(reference);
      if (body.outcome === 'pending-then-succeed') {
        // Return after the first message so the supporter sees "waiting"; the rest follows.
        await deliver(plan.slice(0, 1));
        void deliver(plan.slice(1))
          .then(settle)
          .catch(() =>
            this.logger.warn({ event: 'mock_checkout.delivery_failed' }),
          );
      } else {
        await deliver(plan);
        await settle();
      }
    }
    // No receipt token here: holding a provider reference must never be enough to read a receipt.
    // The tab that started the tip already keeps the token for this tip in its session.
    return { data: { returnUrl: `${this.webOrigin}/tip/${checkout.tipId}` } };
  }

  /**
   * Pays a pretend Pro checkout: the pretend partner settles first, then says so in a signed
   * webhook, which TipMe reads back (as it does Bachs'). Only the first choice plays.
   */
  private async payPro(
    reference: string,
    body: z.infer<typeof outcomeSchema>,
    request: Request,
  ): Promise<ApiDataResponse<{ returnUrl: string }>> {
    const purchase = await this.findPro(reference);
    const outcome = body.outcome === 'decline' ? 'decline' : 'succeed';
    if (await this.provider.chooseScenario(reference, outcome)) {
      await this.provider.markMethod(
        reference,
        body.method === 'bank_transfer' ? 'NGN_BANK_TRANSFER' : 'NGN_CARD',
      );
      await this.provider.settle(reference);
      const local = request.socket.localAddress ?? '127.0.0.1';
      const host = local.includes(':') ? `[${local}]` : local;
      await runScenario({
        plan: [
          {
            body: {
              id: `evt_${randomUUID()}`,
              type:
                outcome === 'decline' ? 'payment.failed' : 'payment.succeeded',
              data: {
                reference,
                amountMinor: purchase.amountMinor.toString(),
                currency: purchase.currency,
                feeMinor: mockProviderFee(purchase.amountMinor).toString(),
              },
            },
            signed: true,
            delayMs: 0,
          },
        ],
        webhookUrl: `http://${host}:${request.socket.localPort}/v1/webhooks/mock`,
        secret: this.config.MOCK_PROVIDER_WEBHOOK_SECRET ?? '',
      });
    }
    // A Giving organisation's or a business's purchase goes back to its own plan section.
    const own =
      (await givingProReturnPath(this.database.db, purchase.purchaseId)) ??
      (await businessProReturnPath(this.database.db, purchase.purchaseId));
    return {
      data: {
        returnUrl: `${this.webOrigin}${own ?? '/dashboard/settings#plan'}`,
      },
    };
  }

  /**
   * Pays a pretend gift checkout (Task 18), as a Pro one: the pretend partner settles first, then
   * says so in a signed webhook, which TipMe reads back. Only the first choice plays; a gift already
   * decided (back button, double tap) just returns to its receipt. Only an offered method can pay.
   */
  private async payGift(
    reference: string,
    body: z.infer<typeof outcomeSchema>,
    request: Request,
  ): Promise<ApiDataResponse<{ returnUrl: string }>> {
    const gift = await this.findGift(reference);
    const returnUrl = `${this.webOrigin}/gift/${gift.giftId}`;
    if (gift.status !== 'pending') return { data: { returnUrl } };
    const methods = await this.giftMethods(reference);
    const method = body.method ?? methods[0] ?? 'bank_transfer';
    if (!methods.includes(method))
      throw new ValidationFailedException(['method']);
    const outcome = body.outcome === 'decline' ? 'decline' : 'succeed';
    if (await this.provider.chooseScenario(reference, outcome)) {
      await this.provider.markMethod(
        reference,
        method === 'card' ? 'NGN_CARD' : 'NGN_BANK_TRANSFER',
      );
      await this.provider.settle(reference);
      const local = request.socket.localAddress ?? '127.0.0.1';
      const host = local.includes(':') ? `[${local}]` : local;
      await runScenario({
        plan: [
          {
            body: {
              id: `evt_${randomUUID()}`,
              type:
                outcome === 'decline' ? 'payment.failed' : 'payment.succeeded',
              data: {
                reference,
                amountMinor: gift.amountMinor.toString(),
                currency: gift.currency,
                feeMinor: mockProviderFee(gift.amountMinor).toString(),
              },
            },
            signed: true,
            delayMs: 0,
          },
        ],
        webhookUrl: `http://${host}:${request.socket.localPort}/v1/webhooks/mock`,
        secret: this.config.MOCK_PROVIDER_WEBHOOK_SECRET ?? '',
      });
    }
    // No receipt token here: the tab that started the gift keeps it (as for tips).
    return { data: { returnUrl } };
  }

  /**
   * A gift's checkout: `mock_gift_` (direct), or a `platform:mock_collect_` one that a gift owns
   * (You collect). Any other collect reference is a tip's.
   */
  private async isGift(reference: string): Promise<boolean> {
    if (GIFT_REFERENCE.test(reference)) return true;
    if (!COLLECT_REFERENCE.test(reference)) return false;
    return (
      (await findGiftByReference(this.database.db, {
        provider: 'mock',
        providerReference: reference,
      })) !== null
    );
  }

  private async findGift(reference: string) {
    const gift = await findGiftByReference(this.database.db, {
      provider: 'mock',
      providerReference: reference,
    });
    if (!gift) throw new NotFoundException();
    return gift;
  }

  private async giftMethods(reference: string) {
    return (
      (await this.provider.giftCheckoutMethods(reference)) ?? ['bank_transfer']
    );
  }

  private async findPro(reference: string) {
    const purchaseId = await findProPurchaseByReference(this.database.db, {
      provider: 'mock',
      providerReference: reference,
      operationReference: null,
    });
    const purchase = purchaseId
      ? await myProPurchaseById(this.database.db, purchaseId)
      : null;
    if (!purchase) throw new NotFoundException();
    // Like an expired hosted session: an ended purchase can't be paid here.
    if (purchase.status !== 'PENDING') throw new NotFoundException();
    return purchase;
  }

  private async find(reference: string) {
    const checkout =
      REFERENCE.test(reference) || COLLECT_REFERENCE.test(reference)
        ? await findCheckoutByReference(this.database.db, 'mock', reference)
        : null;
    if (!checkout) throw new NotFoundException();
    // Like a real provider's expired hosted session: an expired tip can never be paid afterwards.
    if (checkout.attemptStatus === 'EXPIRED')
      throw new OperationError('TIP_NOT_PAYABLE');
    return checkout;
  }
}
