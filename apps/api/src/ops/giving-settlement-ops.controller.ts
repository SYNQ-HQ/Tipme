import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Inject,
  Param,
  Post,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import {
  opsReasonSchema,
  recordedProviderName,
  type ApiDataResponse,
  type OpsActedAlone,
  type OpsCollectActed,
  type OpsOrganisationMoney,
  type OpsReasonRequest,
  type OpsSeriousPending,
} from '@tipme/contracts';
import {
  GIVING_BANK_NAME_APPROVE_ACTION,
  giftWaitHours,
  givingFeeRatesInForce,
  givingLimitsInForce,
  organisationBankNow,
  organisationFeeFacts,
  organisationHeld,
  organisationOwed,
  organisationPaymentAccounts,
  refuseOrganisationBankNameReview,
  requestSeriousAction,
  type OrganisationAccountRow,
  type PayoutProviderSet,
  type SeriousActionServices,
} from '@tipme/database';
import { PAYOUT_PROVIDERS_TOKEN } from '../checkout/payment-provider.provider.js';
import { RateLimit } from '../checkout/rate-limit.guard.js';
import { GivingEnabledGuard } from '../giving/giving-enabled.guard.js';
import { CodedHttpException } from '../http/coded.exception.js';
import { ZodValidationPipe } from '../http/zod-validation.pipe.js';
import { DatabaseProvider } from '../infra/database.js';
import { FreshCode } from './fresh-code.guard.js';
import { CurrentOps, type OpsContext } from './ops.guard.js';
import { OpsPermission } from './permission.decorator.js';
import { pendingOr, SERIOUS_SERVICES } from './serious-services.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * One organisation's money for staff (Giving slice 3a, Task 4): the fee in force, each partner
 * account apart with its balance read live, the bank, what TipMe holds and owes it, and the
 * release wait now. Reading is `giving.manage` with a fresh code: it shows partner balances and the
 * bank's name and last four, private details, as the Bank names queue's read does (and no exempt read
 * shows bank details; OPS_FRESH_CODE_EXEMPT). 404 unless the `giving` switch is on.
 * `heldMinor` is the organisation's `held_for_recipients` and `owedMinor` its `organisation_payable`.
 *
 * Task 5: an organisation's rows in the Bank names queue (listed by You collect's own route) are
 * decided here, on `bank_names.review` with a fresh code and a reason. Approving lets its withdrawals
 * resume, so it is a serious action (a second person); refusing only stops money, so one person does it.
 */
@Controller('v1/ops/giving')
@UseGuards(GivingEnabledGuard)
export class OpsGivingSettlementOpsController {
  constructor(
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
    @Inject(PAYOUT_PROVIDERS_TOKEN)
    private readonly providers: PayoutProviderSet,
    @Inject(SERIOUS_SERVICES) private readonly services: SeriousActionServices,
  ) {}

  @Get('organisations/:organisationId/money')
  @RateLimit('ops_read')
  @FreshCode()
  @OpsPermission('giving.manage')
  @Header('Cache-Control', 'private, no-store')
  async money(
    @Param('organisationId') organisationId: string,
  ): Promise<ApiDataResponse<OpsOrganisationMoney>> {
    if (!UUID.test(organisationId))
      throw new CodedHttpException(404, 'GIVING_ORGANISATION_NOT_FOUND');
    const { db } = this.database;
    const facts = await organisationFeeFacts(db, organisationId);
    if (!facts)
      throw new CodedHttpException(404, 'GIVING_ORGANISATION_NOT_FOUND');
    const now = new Date();
    const [rates, limits, held, owed, bank, accounts] = await Promise.all([
      givingFeeRatesInForce(db, now),
      givingLimitsInForce(db, now),
      organisationHeld(db, organisationId),
      organisationOwed(db, organisationId),
      organisationBankNow(db, organisationId),
      this.accounts(organisationId),
    ]);
    const planBps = facts.plan === 'pro' ? rates.proBps : rates.freeBps;
    return {
      data: {
        fee: {
          inForceBps: Number(facts.customFeeBps ?? planBps),
          customBps:
            facts.customFeeBps === null ? null : String(facts.customFeeBps),
          freeBps: Number(rates.freeBps),
          proBps: Number(rates.proBps),
        },
        accounts,
        bank,
        heldMinor: String(held),
        owedMinor: String(owed),
        waitHoursNow: await giftWaitHours(db, organisationId, now, limits),
      },
    };
  }

  /** Approve an organisation's bank whose name only partly matches its registered name: a second person. */
  @Post('bank-name-reviews/:reviewId/approve')
  @HttpCode(200)
  @RateLimit('ops_request')
  @FreshCode()
  @OpsPermission('bank_names.review')
  @Header('Cache-Control', 'private, no-store')
  async approveBankName(
    @CurrentOps() ops: OpsContext,
    @Param('reviewId') reviewId: string,
    @Body(new ZodValidationPipe(opsReasonSchema)) body: OpsReasonRequest,
    @Res({ passthrough: true }) response: Response,
  ): Promise<
    ApiDataResponse<(OpsCollectActed & OpsActedAlone) | OpsSeriousPending>
  > {
    if (!UUID.test(reviewId)) throw new CodedHttpException(404, 'NOT_FOUND');
    const answer = pendingOr<object>(
      await requestSeriousAction(this.database.db, {
        name: GIVING_BANK_NAME_APPROVE_ACTION,
        payload: { reviewId },
        actorId: ops.userId,
        grantId: ops.grantId,
        reason: body.reason,
        services: this.services,
      }),
      response,
    );
    if ('pending' in answer) return { data: answer.pending };
    return {
      data: {
        done: true,
        ...(answer.result.actedAlone ? { actedAlone: true as const } : {}),
      },
    };
  }

  /** Refuse it: the bank is removed and the owner adds one in the registered name. It only stops money, so one person does it. */
  @Post('bank-name-reviews/:reviewId/refuse')
  @HttpCode(200)
  @RateLimit('ops_request')
  @FreshCode()
  @OpsPermission('bank_names.review')
  @Header('Cache-Control', 'private, no-store')
  async refuseBankName(
    @CurrentOps() ops: OpsContext,
    @Param('reviewId') reviewId: string,
    @Body(new ZodValidationPipe(opsReasonSchema)) body: OpsReasonRequest,
  ): Promise<ApiDataResponse<OpsCollectActed>> {
    if (!UUID.test(reviewId)) throw new CodedHttpException(404, 'NOT_FOUND');
    await refuseOrganisationBankNameReview(this.database.db, {
      reviewId,
      staffUserId: ops.userId,
      reason: body.reason,
    });
    return { data: { done: true } };
  }

  /** Each account on each configured provider (a provider is read once), receive-only first. */
  private async accounts(
    organisationId: string,
  ): Promise<OpsOrganisationMoney['accounts']> {
    const seen = new Set<string>();
    const rows: OpsOrganisationMoney['accounts'] = [];
    for (const provider of [
      this.providers.active,
      ...this.providers.withdrawOnly,
    ]) {
      const recorded = recordedProviderName(provider.name);
      if (seen.has(recorded)) continue;
      seen.add(recorded);
      const found = await organisationPaymentAccounts(this.database.db, {
        organisationId,
        provider: recorded,
      });
      const one = async (
        kind: 'receive_only' | 'merchant',
        row: OrganisationAccountRow | null,
      ) => {
        if (!row) return;
        const reference = row.providerAccountReference;
        rows.push({
          kind,
          status: row.status,
          referenceEnd: reference ? reference.slice(-6) : null,
          balanceMinor: await this.balance(provider, reference),
        });
      };
      await one('receive_only', found.receiveOnly);
      await one('merchant', found.merchant);
    }
    return rows;
  }

  /** The partner's balance for one account; null when there is no reference or the read fails. */
  private async balance(
    provider: PayoutProviderSet['active'],
    reference: string | null,
  ): Promise<string | null> {
    if (!reference) return null;
    try {
      const { availableMinor } = await provider.payoutBalance(reference, 'NGN');
      return String(availableMinor);
    } catch {
      return null;
    }
  }
}
