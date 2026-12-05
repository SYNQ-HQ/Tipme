import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Inject,
  Param,
  Post,
} from '@nestjs/common';
import {
  opsAccountResetCancelSchema,
  opsReasonSchema,
  type ApiDataResponse,
  type OpsAccountResetCancelRequest,
  type OpsAccountResetCard,
  type OpsAccountResetStarted,
  type OpsReasonRequest,
} from '@tipme/contracts';
import {
  cancelAccountReset,
  openAccountResetFor,
  startAccountReset,
  type MailSealing,
} from '@tipme/database';
import { RateLimit } from '../checkout/rate-limit.guard.js';
import { ZodValidationPipe } from '../http/zod-validation.pipe.js';
import { DatabaseProvider } from '../infra/database.js';
import { MAIL_SEALING } from '../mail/mail-providers.provider.js';
import { uuidParam } from './actions.controller.js';
import { FreshCode } from './fresh-code.guard.js';
import { CurrentOps, type OpsContext } from './ops.guard.js';
import { OpsPermission } from './permission.decorator.js';

/**
 * Account reset from the ops Pages screen (spec 2026-11-27 §5.1, §5.8): staff holding
 * `accounts.reset` send a person a one-time link to reset their page, see whether one is pending,
 * and cancel it. Nothing is cleared until the person confirms. The link's token goes only into the
 * sealed email, never into an answer, a log or the audit log. Without the permission every route
 * answers the guard's one FORBIDDEN, before anything about the page is read.
 */
@Controller('v1/ops/pages')
export class OpsAccountResetController {
  constructor(
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
    @Inject(MAIL_SEALING) private readonly sealing: MailSealing,
  ) {}

  /** Sends a new link (replacing any open one), and says what happens to the payment setup. */
  @Post(':profileId/reset')
  @HttpCode(201)
  @RateLimit('ops_request')
  @FreshCode()
  @OpsPermission('accounts.reset')
  async start(
    @CurrentOps() ops: OpsContext,
    @Param('profileId') profileId: string,
    @Body(new ZodValidationPipe(opsReasonSchema)) body: OpsReasonRequest,
  ): Promise<ApiDataResponse<OpsAccountResetStarted>> {
    const started = await startAccountReset(this.database.db, {
      profileId: uuidParam(profileId),
      staffUserId: ops.userId,
      reason: body.reason,
      sealing: this.sealing,
    });
    return {
      data: { ...started, expiresAt: started.expiresAt.toISOString() },
    };
  }

  /** The Reset card: the payment line for now, and the open reset with its last refusal. */
  @Get(':profileId/reset')
  @Header('Cache-Control', 'private, no-store')
  @RateLimit('ops_read')
  @OpsPermission('accounts.reset')
  async card(
    @Param('profileId') profileId: string,
  ): Promise<ApiDataResponse<OpsAccountResetCard>> {
    return {
      data: await openAccountResetFor(this.database.db, uuidParam(profileId)),
    };
  }

  /**
   * Cancels the open reset the card showed. A reset of another page, like one that isn't open, is
   * refused the same way, so the page in the path is the only one this can touch.
   */
  @Post(':profileId/reset/cancel')
  @HttpCode(204)
  @RateLimit('ops_request')
  @FreshCode()
  @OpsPermission('accounts.reset')
  async cancel(
    @CurrentOps() ops: OpsContext,
    @Param('profileId') profileId: string,
    @Body(new ZodValidationPipe(opsAccountResetCancelSchema))
    body: OpsAccountResetCancelRequest,
  ): Promise<void> {
    await cancelAccountReset(this.database.db, {
      resetId: body.resetId,
      profileId: uuidParam(profileId),
      staffUserId: ops.userId,
      reason: body.reason,
    });
  }
}
