import {
  Controller,
  Get,
  Header,
  Inject,
  Injectable,
  Param,
  UseGuards,
} from '@nestjs/common';
import type {
  ApiDataResponse,
  OpsMoney,
  OpsMoneyPartner,
} from '@tipme/contracts';
import {
  readOpsMoney,
  readOpsMoneyPartner,
  recordAudit,
  type OpsMoneySubject,
} from '@tipme/database';
import type { Logger } from '@tipme/observability';
import { BusinessEnabledGuard } from '../business/business-enabled.guard.js';
import {
  PAYOUT_PROVIDERS_TOKEN,
  type PayoutProviderSet,
} from '../checkout/payment-provider.provider.js';
import { RateLimit } from '../checkout/rate-limit.guard.js';
import { CodedHttpException } from '../http/coded.exception.js';
import { DatabaseProvider } from '../infra/database.js';
import { LOGGER } from '../tokens.js';
import { CurrentOps, type OpsContext } from './ops.guard.js';
import { OpsPermission } from './permission.decorator.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * One person's or business's money (board batch 54, approved 2 Jan 2027), for `private.view`: whether
 * they can withdraw and why not, where it all went, and the payment partner's own figure beside it.
 * Reading only, here and at the partner. Every look is audited, and one that can't be isn't shown.
 */
@Injectable()
export class OpsMoneyReader {
  constructor(
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
    @Inject(PAYOUT_PROVIDERS_TOKEN)
    private readonly providers: PayoutProviderSet,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  async read(ops: OpsContext, subject: OpsMoneySubject): Promise<OpsMoney> {
    const money = this.known(subject)
      ? await readOpsMoney(this.database.db, {
          subject,
          providers: this.providers,
          now: new Date(),
        })
      : null;
    if (!money) throw new CodedHttpException(404, 'NOT_FOUND');
    await this.audit(ops, subject, 'money.viewed');
    return money;
  }

  async partner(
    ops: OpsContext,
    subject: OpsMoneySubject,
  ): Promise<OpsMoneyPartner | null> {
    const answer = this.known(subject)
      ? await readOpsMoneyPartner(this.database.db, {
          subject,
          providers: this.providers,
          now: new Date(),
          onReadFailure: (failure, provider) =>
            this.logger.warn({
              event: 'ops_money.partner_read_failed',
              provider,
              ...failure,
            }),
        })
      : undefined;
    if (answer === undefined) throw new CodedHttpException(404, 'NOT_FOUND');
    await this.audit(ops, subject, 'money.partner_read');
    return answer;
  }

  private known(subject: OpsMoneySubject): boolean {
    return UUID.test('userId' in subject ? subject.userId : subject.businessId);
  }

  private audit(
    ops: OpsContext,
    subject: OpsMoneySubject,
    action: 'money.viewed' | 'money.partner_read',
  ): Promise<unknown> {
    return recordAudit(this.database.db, {
      staffUserId: ops.userId,
      action,
      permission: 'private.view',
      ...('userId' in subject
        ? { subjectType: 'user', subjectId: subject.userId }
        : { subjectType: 'business', subjectId: subject.businessId }),
    });
  }
}

/** One person's money. */
@Controller('v1/ops/users')
export class OpsUserMoneyController {
  constructor(@Inject(OpsMoneyReader) private readonly money: OpsMoneyReader) {}

  @Get(':id/money')
  @RateLimit('ops_read')
  @OpsPermission('private.view')
  @Header('Cache-Control', 'private, no-store')
  async read(
    @CurrentOps() ops: OpsContext,
    @Param('id') id: string,
  ): Promise<ApiDataResponse<OpsMoney>> {
    return { data: await this.money.read(ops, { userId: id }) };
  }

  /** The payment partner's side, on its own so a slow or silent partner never holds the page up. */
  @Get(':id/money/partner')
  @RateLimit('ops_read')
  @OpsPermission('private.view')
  @Header('Cache-Control', 'private, no-store')
  async partner(
    @CurrentOps() ops: OpsContext,
    @Param('id') id: string,
  ): Promise<ApiDataResponse<OpsMoneyPartner | null>> {
    return { data: await this.money.partner(ops, { userId: id }) };
  }
}

/** One business's money. */
@Controller('v1/ops/businesses')
@UseGuards(BusinessEnabledGuard)
export class OpsBusinessMoneyController {
  constructor(@Inject(OpsMoneyReader) private readonly money: OpsMoneyReader) {}

  @Get(':id/money')
  @RateLimit('ops_read')
  @OpsPermission('private.view')
  @Header('Cache-Control', 'private, no-store')
  async read(
    @CurrentOps() ops: OpsContext,
    @Param('id') id: string,
  ): Promise<ApiDataResponse<OpsMoney>> {
    return { data: await this.money.read(ops, { businessId: id }) };
  }

  /** The payment partner's side, on its own so a slow or silent partner never holds the page up. */
  @Get(':id/money/partner')
  @RateLimit('ops_read')
  @OpsPermission('private.view')
  @Header('Cache-Control', 'private, no-store')
  async partner(
    @CurrentOps() ops: OpsContext,
    @Param('id') id: string,
  ): Promise<ApiDataResponse<OpsMoneyPartner | null>> {
    return { data: await this.money.partner(ops, { businessId: id }) };
  }
}
