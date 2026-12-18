import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Inject,
  Param,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import {
  DAY_MS,
  opsCustomCodeSchema,
  opsEndBrmSchema,
  opsMakeBrmSchema,
  opsReassignReferralSchema,
  opsReferralRangeQuerySchema,
  opsReferralReasonSchema,
  opsReferralSettingsSchema,
  type ApiDataResponse,
  type OpsBrmSummary,
  type OpsCustomCodeRequest,
  type OpsEndBrmRequest,
  type OpsMakeBrmRequest,
  type OpsReassignReferralRequest,
  type OpsReferralRangeQuery,
  type OpsReferralReasonRequest,
  type OpsReferralRow,
  type OpsReferralSettingsRequest,
  type OpsActedAlone,
  type OpsSeriousPending,
  type ReferralSettings,
} from '@tipme/contracts';
import { lagosDateOf } from '@tipme/domain';
import {
  advanceReferralStages,
  brmExportRows,
  clearFlag,
  endBrm,
  featureOn,
  getReferralSettings,
  type MailSealing,
  makeBrm,
  opsBrmSummaries,
  opsOpenFlags,
  opsReferralRows,
  recordAudit,
  requestSeriousAction,
  setCustomCode,
  setReferralSettings,
  switchCodeOff,
  type SeriousActionServices,
} from '@tipme/database';
import type { Response } from 'express';
import { RateLimit } from '../checkout/rate-limit.guard.js';
import { ZodValidationPipe } from '../http/zod-validation.pipe.js';
import { DatabaseProvider } from '../infra/database.js';
import { MAIL_SEALING } from '../mail/mail-providers.provider.js';
import { uuidParam } from './actions.controller.js';
import { csv } from './email-console.controller.js';
import { FreshCode } from './fresh-code.guard.js';
import { CurrentOps, type OpsContext } from './ops.guard.js';
import { OpsPermission } from './permission.decorator.js';
import { pendingOr, SERIOUS_SERVICES } from './serious-services.js';

/** The ops range form starts this many days back when it is given no start (not the referral window). */
const OPS_DEFAULT_RANGE_DAYS = 30;
const FLAG_QUEUE_LIMIT = 200;
/** Lagos is +01:00 all year (no daylight saving). */
const LAGOS_OFFSET = '+01:00';

/** A Lagos calendar day's first instant. */
const lagosMidnight = (day: string) =>
  new Date(`${day}T00:00:00${LAGOS_OFFSET}`);

/**
 * The range asked for, as instants: the web picks Lagos days, and every stage date it shows is a
 * Lagos date, so each day starts at Lagos midnight. With none given, the 30 days up to the next
 * Lagos midnight.
 */
export function referralRange(
  query: OpsReferralRangeQuery,
  now: Date,
): { from: Date; to: Date } {
  const lagosToday = lagosDateOf(now);
  const to = query.to
    ? lagosMidnight(query.to)
    : new Date(lagosMidnight(lagosToday).getTime() + DAY_MS);
  const from = query.from
    ? lagosMidnight(query.from)
    : new Date(to.getTime() - OPS_DEFAULT_RANGE_DAYS * DAY_MS);
  return { from, to };
}

/**
 * Referral links, staff side (spec 2026-12-08-referral-links-design §8). `referrals.view` reads:
 * the BRM summaries, one referrer's referrals (with the referred account ids and flags, so never a
 * BRM's own view), the open flag queue, the qualifying rule, and one BRM's CSV (names and dates
 * only, a fresh code, audited). `referrals.manage` changes things, always with a fresh code:
 * BRMs, codes, flags and the rule are one person's call; excluding a referral or changing its
 * referrer is a serious action, so a second person decides it. The routes work while the
 * `referrals` switch is off, so staff can set up BRMs first.
 */
@Controller('v1/ops/referrals')
export class OpsReferralsController {
  constructor(
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
    @Inject(SERIOUS_SERVICES) private readonly services: SeriousActionServices,
    @Inject(MAIL_SEALING) private readonly sealing: MailSealing,
  ) {}

  @Get('brms')
  @Header('Cache-Control', 'private, no-store')
  @RateLimit('ops_read')
  @OpsPermission('referrals.view')
  async brms(
    @Query(new ZodValidationPipe(opsReferralRangeQuerySchema))
    query: OpsReferralRangeQuery,
  ): Promise<ApiDataResponse<OpsBrmSummary[]>> {
    const { db } = this.database;
    await advanceReferralStages(db, {
      now: new Date(),
      notices: await featureOn(db, 'referrals'),
    });
    return {
      data: await opsBrmSummaries(db, referralRange(query, new Date())),
    };
  }

  @Get('referrers/:userId')
  @Header('Cache-Control', 'private, no-store')
  @RateLimit('ops_read')
  @OpsPermission('referrals.view')
  async referrer(
    @Param('userId') userId: string,
  ): Promise<ApiDataResponse<OpsReferralRow[]>> {
    const { db } = this.database;
    const referrerUserId = uuidParam(userId);
    await advanceReferralStages(db, {
      now: new Date(),
      referrerUserId,
      notices: await featureOn(db, 'referrals'),
    });
    return { data: await opsReferralRows(db, { referrerUserId }) };
  }

  @Get('flags')
  @Header('Cache-Control', 'private, no-store')
  @RateLimit('ops_read')
  @OpsPermission('referrals.view')
  async flags(): Promise<ApiDataResponse<OpsReferralRow[]>> {
    return {
      data: await opsOpenFlags(this.database.db, { limit: FLAG_QUEUE_LIMIT }),
    };
  }

  @Get('settings')
  @Header('Cache-Control', 'private, no-store')
  @RateLimit('ops_read')
  @OpsPermission('referrals.view')
  async settings(): Promise<ApiDataResponse<ReferralSettings>> {
    return { data: await getReferralSettings(this.database.db) };
  }

  /** What HR gets for a BRM: names, kinds, stages and dates. Never an email, an amount or a flag. */
  @Get('brms/:userId/export.csv')
  // Names of the people a BRM brought in: never kept by a browser or proxy cache.
  @Header('Cache-Control', 'private, no-store')
  @FreshCode()
  @RateLimit('ops_read')
  @OpsPermission('referrals.view')
  async exportCsv(
    @CurrentOps() ops: OpsContext,
    @Param('userId') userId: string,
    @Res({ passthrough: true }) response: Pick<Response, 'setHeader'>,
  ): Promise<string> {
    const { db } = this.database;
    const brmId = uuidParam(userId);
    await advanceReferralStages(db, {
      now: new Date(),
      referrerUserId: brmId,
      notices: await featureOn(db, 'referrals'),
    });
    const rows = await brmExportRows(db, { userId: brmId });
    await recordAudit(db, {
      staffUserId: ops.userId,
      action: 'referral.exported',
      permission: 'referrals.view',
      subjectType: 'referral_export',
      subjectId: brmId,
    });
    response.setHeader('Content-Type', 'text/csv; charset=utf-8');
    response.setHeader(
      'Content-Disposition',
      'attachment; filename="tipme-brm-referrals.csv"',
    );
    return csv([
      [
        'name',
        'kind',
        'stage',
        'signed_up_at',
        'page_live_at',
        'first_tip_at',
        'qualified_at',
      ],
      ...rows.map((row) => [
        row.name,
        row.kind,
        row.stage,
        row.signedUpAt,
        row.pageLiveAt,
        row.firstTipAt,
        row.qualifiedAt,
      ]),
    ]);
  }

  @Post('brms')
  @HttpCode(201)
  @RateLimit('ops_request')
  @FreshCode()
  @OpsPermission('referrals.manage')
  async makeBrm(
    @CurrentOps() ops: OpsContext,
    @Body(new ZodValidationPipe(opsMakeBrmSchema)) body: OpsMakeBrmRequest,
  ): Promise<ApiDataResponse<{ userId: string; code: string | null }>> {
    // With the `referrals` switch off nobody is told yet; the daily run tells them once it is on.
    const made = await makeBrm(this.database.db, {
      actorId: ops.userId,
      ...body,
      notify: (await featureOn(this.database.db, 'referrals'))
        ? { sealing: this.sealing }
        : null,
    });
    return { data: { userId: made.userId, code: made.code } };
  }

  @Post('brms/:userId/end')
  @HttpCode(204)
  @RateLimit('ops_request')
  @FreshCode()
  @OpsPermission('referrals.manage')
  async endBrm(
    @CurrentOps() ops: OpsContext,
    @Param('userId') userId: string,
    @Body(new ZodValidationPipe(opsEndBrmSchema)) body: OpsEndBrmRequest,
  ): Promise<void> {
    await endBrm(this.database.db, {
      actorId: ops.userId,
      userId: uuidParam(userId),
      ...body,
      sealing: this.sealing,
    });
  }

  @Post('brms/:userId/code')
  @HttpCode(200)
  @RateLimit('ops_request')
  @FreshCode()
  @OpsPermission('referrals.manage')
  async customCode(
    @CurrentOps() ops: OpsContext,
    @Param('userId') userId: string,
    @Body(new ZodValidationPipe(opsCustomCodeSchema))
    body: OpsCustomCodeRequest,
  ): Promise<ApiDataResponse<{ id: string; code: string }>> {
    return {
      data: await setCustomCode(this.database.db, {
        actorId: ops.userId,
        userId: uuidParam(userId),
        code: body.code,
      }),
    };
  }

  @Post('codes/:codeId/off')
  @HttpCode(200)
  @RateLimit('ops_request')
  @FreshCode()
  @OpsPermission('referrals.manage')
  async codeOff(
    @CurrentOps() ops: OpsContext,
    @Param('codeId') codeId: string,
    @Body(new ZodValidationPipe(opsReferralReasonSchema))
    body: OpsReferralReasonRequest,
  ): Promise<ApiDataResponse<{ changed: boolean }>> {
    return {
      data: await switchCodeOff(this.database.db, {
        actorId: ops.userId,
        codeId: uuidParam(codeId),
        reason: body.reason,
      }),
    };
  }

  @Post('flags/:flagId/clear')
  @HttpCode(200)
  @RateLimit('ops_request')
  @FreshCode()
  @OpsPermission('referrals.manage')
  async clearFlag(
    @CurrentOps() ops: OpsContext,
    @Param('flagId') flagId: string,
    @Body(new ZodValidationPipe(opsReferralReasonSchema))
    body: OpsReferralReasonRequest,
  ): Promise<ApiDataResponse<{ changed: boolean }>> {
    return {
      data: await clearFlag(this.database.db, {
        actorId: ops.userId,
        flagId: uuidParam(flagId),
        reason: body.reason,
      }),
    };
  }

  @Post('settings')
  @HttpCode(200)
  @RateLimit('ops_request')
  @FreshCode()
  @OpsPermission('referrals.manage')
  async setSettings(
    @CurrentOps() ops: OpsContext,
    @Body(new ZodValidationPipe(opsReferralSettingsSchema))
    body: OpsReferralSettingsRequest,
  ): Promise<ApiDataResponse<ReferralSettings>> {
    const { reason, ...settings } = body;
    return {
      data: await setReferralSettings(this.database.db, {
        actorId: ops.userId,
        settings,
        reason,
      }),
    };
  }

  /** A serious action: answers 202 with the request for a second person, and changes nothing yet. */
  @Post('attributions/:id/exclude')
  @HttpCode(200)
  @RateLimit('ops_request')
  @FreshCode()
  @OpsPermission('referrals.manage')
  async exclude(
    @CurrentOps() ops: OpsContext,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(opsReferralReasonSchema))
    body: OpsReferralReasonRequest,
    @Res({ passthrough: true }) response: Response,
  ): Promise<ApiDataResponse<OpsSeriousPending | OpsActedAlone>> {
    return this.ask(
      ops,
      'referral.exclude',
      { attributionId: uuidParam(id), reason: body.reason },
      body.reason,
      response,
    );
  }

  /** A serious action. The new code goes in as `toCodeText`: the engine refuses payload keys ending in "code". */
  @Post('attributions/:id/reassign')
  @HttpCode(200)
  @RateLimit('ops_request')
  @FreshCode()
  @OpsPermission('referrals.manage')
  async reassign(
    @CurrentOps() ops: OpsContext,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(opsReassignReferralSchema))
    body: OpsReassignReferralRequest,
    @Res({ passthrough: true }) response: Response,
  ): Promise<ApiDataResponse<OpsSeriousPending | OpsActedAlone>> {
    return this.ask(
      ops,
      'referral.reassign',
      { attributionId: uuidParam(id), toCodeText: body.toCode },
      body.reason,
      response,
    );
  }

  private async ask(
    ops: OpsContext,
    name: 'referral.exclude' | 'referral.reassign',
    payload: Record<string, string>,
    reason: string,
    response: Response,
  ): Promise<ApiDataResponse<OpsSeriousPending | OpsActedAlone>> {
    const answer = pendingOr<object>(
      await requestSeriousAction(this.database.db, {
        name,
        payload,
        actorId: ops.userId,
        grantId: ops.grantId,
        reason,
        services: this.services,
      }),
      response,
    );
    if ('pending' in answer) return { data: answer.pending };
    // Nobody else could decide it: it ran at once, and the screen must say so.
    return { data: { actedAlone: true } };
  }
}
