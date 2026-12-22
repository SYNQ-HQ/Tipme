import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  NotFoundException,
  Param,
  Post,
} from '@nestjs/common';
import type { ApiDataResponse, TestCheckoutView } from '@tipme/contracts';
import {
  decideTestCheckout,
  featureOn,
  findTestCheckout,
  type TestCheckoutRecord,
} from '@tipme/database';
import { z } from 'zod';
import { RateLimit } from '../checkout/rate-limit.guard.js';
import { CodedHttpException } from '../http/coded.exception.js';
import { ZodValidationPipe } from '../http/zod-validation.pipe.js';
import { DatabaseProvider } from '../infra/database.js';

const decisionSchema = z.object({ outcome: z.enum(['pay', 'fail']) }).strict();

/** The return link: the registered URL with the checkout's id added, once there is an outcome. */
export function returnLinkOf(record: TestCheckoutRecord): string | null {
  if (!record.returnUrl || record.status === 'pending') return null;
  const url = new URL(record.returnUrl);
  url.searchParams.set('checkout_id', record.publicId);
  return url.toString();
}

const viewOf = (record: TestCheckoutRecord): TestCheckoutView => ({
  status: record.status,
  amountMinor: record.amountMinor.toString(),
  currency: record.currency,
  recipientDisplayName: record.displayName,
  supporterName: record.supporterName,
  returnUrl: returnLinkOf(record),
  expiresAt: record.expiresAt.toISOString(),
  // Board F5 (round 4): an app's fee on top, as test money; absent with none, so a key's view
  // is unchanged.
  ...(record.appFeeMinor && record.appFeeMinor > 0n
    ? {
        appFee: {
          appName: record.appName ?? '',
          feeMinor: record.appFeeMinor.toString(),
          totalMinor: (record.amountMinor + record.appFeeMinor).toString(),
        },
      }
    : {}),
});

/**
 * The pretend pay page for public API test checkouts (spec 2026-12-16-public-api-design, "Test and
 * live isolation"; step 2). It reads and decides test checkouts only (the test tables, through the
 * test mode operations): no quote, intent, ledger, payment partner or mock provider. Closed (404) while
 * `developer_test_mode` is off. The checkout's 24-character id is the capability, as a hosted
 * checkout link is. The supporter's message is never shown here.
 */
@Controller('v1/test-checkouts')
export class TestCheckoutController {
  constructor(
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
  ) {}

  private async open(): Promise<void> {
    if (!(await featureOn(this.database.db, 'developer_test_mode')))
      throw new NotFoundException();
  }

  @Get(':id')
  @RateLimit('test_checkouts')
  async view(
    @Param('id') id: string,
  ): Promise<ApiDataResponse<TestCheckoutView>> {
    await this.open();
    const record = await findTestCheckout(this.database.db, id);
    if (!record) throw new NotFoundException();
    return { data: viewOf(record) };
  }

  /** "Pay (test)" or "Fail (test)". First wins; an expired checkout can't be decided. */
  @Post(':id')
  @RateLimit('test_checkouts')
  @HttpCode(200)
  async decide(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(decisionSchema))
    body: z.infer<typeof decisionSchema>,
  ): Promise<ApiDataResponse<TestCheckoutView>> {
    await this.open();
    // An app's test checkout takes no decision while the `oauth_apps` switch is off (fix round 1, I-2).
    const before = await findTestCheckout(this.database.db, id);
    if (
      before?.grantUuid &&
      before.status === 'pending' &&
      !(await featureOn(this.database.db, 'oauth_apps'))
    )
      throw new CodedHttpException(409, 'TIPPING_NOT_OPEN');
    const record = await decideTestCheckout(this.database.db, id, body.outcome);
    if (!record) throw new NotFoundException();
    if (record.status === 'expired')
      throw new CodedHttpException(409, 'TIP_NOT_PAYABLE');
    return { data: viewOf(record) };
  }
}
