import {
  Controller,
  Get,
  Inject,
  NotFoundException,
  Param,
  Post,
  Req,
} from '@nestjs/common';
import type {
  ApiDataResponse,
  HostedCheckoutPayment,
  HostedCheckoutView,
} from '@tipme/contracts';
import {
  apiCheckoutIntentKey,
  cardTestingPause,
  claimApiCheckout,
  featureOn,
  findApiCheckout,
  OperationError,
  releaseApiCheckoutClaim,
  type ApiCheckoutRecord,
} from '@tipme/database';
import type { Request } from 'express';
import { CheckoutService } from '../checkout/checkout.service.js';
import { RateLimit } from '../checkout/rate-limit.guard.js';
import { CodedHttpException } from '../http/coded.exception.js';
import { DatabaseProvider } from '../infra/database.js';

/** The return link: the registered URL with the checkout's id added, once there is an outcome. */
export function hostedReturnLinkOf(record: ApiCheckoutRecord): string | null {
  if (
    !record.returnUrl ||
    record.status === 'pending' ||
    record.status === 'paying'
  )
    return null;
  const url = new URL(record.returnUrl);
  url.searchParams.set('checkout_id', record.publicId);
  return url.toString();
}

const viewOf = (record: ApiCheckoutRecord): HostedCheckoutView => ({
  status: record.status,
  amountMinor: record.amountMinor.toString(),
  currency: record.currency,
  recipientDisplayName: record.displayName,
  supporterName: record.supporterName,
  returnUrl: hostedReturnLinkOf(record),
  returnHost: record.returnUrl ? new URL(record.returnUrl).host : null,
  expiresAt: record.expiresAt.toISOString(),
});

/**
 * TipMe's hosted page for public API live checkouts (spec 2026-12-16-public-api-design, "Checkouts:
 * hosted pending checkout"; step 3). The checkout holds no money until the supporter presses Pay here:
 * then the tip page's own checkout service makes the quote and the intent, from the supporter's
 * request and address, exactly as `/v1/tip-quotes` and `/v1/tip-intents` do. So the live payments
 * hold, the config gate, plan fees and waivers, quote expiry, the minimum, You collect routing and
 * its limits, the per-address limits and success only from the partner's signed events all apply
 * unchanged (spec "Checkout through the API: rules that apply unchanged"). Closed (404) while
 * `developer_api` is off. The checkout's 24-character id is the capability, as a hosted checkout link
 * is; the message and metadata are never shown here.
 */
@Controller('v1/hosted-checkouts')
export class HostedCheckoutController {
  constructor(
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
    @Inject(CheckoutService) private readonly checkout: CheckoutService,
  ) {}

  private async open(): Promise<void> {
    if (!(await featureOn(this.database.db, 'developer_api')))
      throw new NotFoundException();
  }

  @Get(':id')
  @RateLimit('hosted_checkouts')
  async view(
    @Param('id') id: string,
  ): Promise<ApiDataResponse<HostedCheckoutView>> {
    await this.open();
    const record = await findApiCheckout(this.database.db, id);
    if (!record) throw new NotFoundException();
    return { data: viewOf(record) };
  }

  /**
   * The supporter's Pay. The first press makes a quote and claims the checkout with it; every later
   * press (or a race's loser) uses the claimed quote, and the intent's idempotency key comes from the
   * checkout and that quote, so presses converge on one tip and one partner checkout. When today's
   * service refuses the intent and none exists for the quote, the claim is given back: an expired
   * quote is replaced once at once, anything else is answered as the tip page answers it.
   */
  @Post(':id/pay')
  @RateLimit('intents')
  async pay(
    @Param('id') id: string,
    @Req() request: Request,
  ): Promise<ApiDataResponse<HostedCheckoutPayment>> {
    await this.open();
    const db = this.database.db;
    let record = await findApiCheckout(db, id);
    if (!record) throw new NotFoundException();
    // Card testing (spec "Abuse and security"): a paused key's checkouts take no Pay.
    if (
      record.status === 'pending' &&
      (await cardTestingPause(db, record.keyUuid, new Date()))
    )
      throw new CodedHttpException(409, 'TIPPING_NOT_OPEN');
    for (let attempt = 0; ; attempt++) {
      if (record.status === 'pending') {
        const quote = await this.checkout.quote({
          handle: record.handle,
          amountMinor: record.amountMinor.toString(),
          currency: 'NGN',
        });
        record =
          (await claimApiCheckout(db, id, quote.quoteId, new Date())).record ??
          null;
        if (!record) throw new NotFoundException();
      }
      if (record.status !== 'paying' || !record.quoteId)
        throw new CodedHttpException(409, 'TIP_NOT_PAYABLE');
      const quoteId = record.quoteId;
      try {
        const intent = await this.checkout.createIntent(
          {
            quoteId,
            // A developer's checkout is made for the page itself: no business member, no campaign.
            businessMemberId: undefined,
            campaign: undefined,
            ...(record.message ? { message: record.message } : {}),
            ...(record.supporterName
              ? { payerDisplayLabel: record.supporterName }
              : {}),
          },
          apiCheckoutIntentKey(record),
          request.ip,
        );
        return { data: intent };
      } catch (error) {
        // An intent for the claimed quote is the checkout's tip, whatever this answer was.
        if (!(await releaseApiCheckoutClaim(db, id, quoteId))) throw error;
        const retry =
          attempt === 0 &&
          error instanceof OperationError &&
          error.code === 'QUOTE_EXPIRED';
        if (!retry) throw error;
        record = await findApiCheckout(db, id);
        if (!record) throw new NotFoundException();
      }
    }
  }
}
