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
import type { ApiDataResponse } from '@tipme/contracts';
import type { MockProvider } from '@tipme/payments';
import { z } from 'zod';
import { ZodValidationPipe } from '../http/zod-validation.pipe.js';
import { PAYMENT_PROVIDER_TOKEN } from './payment-provider.provider.js';

// A pretend merchant account (Giving slice 2): `mock_acct_<uuid>`, nothing else.
const REFERENCE = /^mock_acct_[0-9a-f-]{36}$/;
const OUTCOME_STATE = {
  finish: 'active',
  leave: 'onboarding',
  restrict: 'restricted',
} as const;
const outcomeSchema = z
  .object({ outcome: z.enum(['finish', 'leave', 'restrict']) })
  .strict();

/**
 * The pretend payment partner's account set-up page (development only, like the pretend checkout:
 * mounted only on the mock, which production refuses). The page reads where an account stands and
 * moves it; TipMe then reads it back, as it would the real partner's.
 */
@Controller('v1/mock-provider/accounts')
export class MockOnboardingController {
  constructor(
    @Inject(PAYMENT_PROVIDER_TOKEN) private readonly provider: MockProvider,
  ) {}

  @Get(':reference')
  async state(
    @Param('reference') reference: string,
  ): Promise<
    ApiDataResponse<{ state: 'onboarding' | 'active' | 'restricted' }>
  > {
    if (!REFERENCE.test(reference)) throw new NotFoundException();
    const account = await this.provider
      .getRecipientAccount(reference)
      .catch(() => null);
    if (!account) throw new NotFoundException();
    const state =
      account.bankTransferStatus === 'restricted'
        ? 'restricted'
        : account.active
          ? 'active'
          : 'onboarding';
    return { data: { state } };
  }

  @Post(':reference')
  @HttpCode(200)
  async choose(
    @Param('reference') reference: string,
    @Body(new ZodValidationPipe(outcomeSchema))
    body: z.infer<typeof outcomeSchema>,
  ): Promise<
    ApiDataResponse<{ state: 'onboarding' | 'active' | 'restricted' }>
  > {
    if (!REFERENCE.test(reference)) throw new NotFoundException();
    // An unknown account is a 404, not a new account.
    if (!(await this.provider.getRecipientAccount(reference).catch(() => null)))
      throw new NotFoundException();
    const state = OUTCOME_STATE[body.outcome];
    await this.provider.markAccount(reference, state);
    return { data: { state } };
  }
}
