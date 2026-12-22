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
  UseGuards,
} from '@nestjs/common';
import {
  OAUTH_CLIENT_ID_PATTERN,
  opsAppDecisionSchema,
  opsAppListQuerySchema,
  type ApiDataResponse,
  type OpsAppUrlChecks,
} from '@tipme/contracts';
import {
  decideReview,
  findAppForOps,
  listReviewQueue,
  mailAppDecision,
  restoreApp,
  suspendApp,
  type AppDecision,
  type MailSealing,
  type OpsAppRow,
} from '@tipme/database';
import type { z } from 'zod';
import { RateLimit } from '../checkout/rate-limit.guard.js';
import { OAuthAppsOpenGuard } from '../developer-apps/oauth-apps-open.guard.js';
import { CodedHttpException } from '../http/coded.exception.js';
import { ZodValidationPipe } from '../http/zod-validation.pipe.js';
import { DatabaseProvider } from '../infra/database.js';
import { MAIL_SEALING } from '../mail/mail-providers.provider.js';
import { FreshCode } from './fresh-code.guard.js';
import { CurrentOps, type OpsContext } from './ops.guard.js';
import { OpsPermission } from './permission.decorator.js';
import { checkReachable } from './url-reachable.js';

type OpsApp = NonNullable<Awaited<ReturnType<typeof findAppForOps>>>;
type Decision = z.infer<typeof opsAppDecisionSchema>;

const clientIdOf = (raw: string): string => {
  if (!OAUTH_CLIENT_ID_PATTERN.test(raw))
    throw new CodedHttpException(404, 'OAUTH_APP_NOT_FOUND');
  return raw;
};

/**
 * Ops → Developers → Apps (public API step 8, decisions 11 and 12, boards A7–A8): the review queue
 * and one app's page. Reading needs `developers.view`; approve, reject, suspend and restore need
 * `developers.manage` and a fresh code, are one-person actions (the page holds to act), need a
 * reason except approve, and are audited. The developer is emailed each decision, the reason word
 * for word. The owner is shown by handle and plan, never by email. 404 while `oauth_apps` is off.
 */
@Controller('v1/ops/developers/apps')
@UseGuards(OAuthAppsOpenGuard)
export class OpsDeveloperAppsController {
  constructor(
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
    @Inject(MAIL_SEALING) private readonly sealing: MailSealing,
  ) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  @OpsPermission('developers.view', 'developers.manage')
  async list(
    @Query(new ZodValidationPipe(opsAppListQuerySchema))
    query: z.infer<typeof opsAppListQuerySchema>,
  ): Promise<ApiDataResponse<OpsAppRow[]>> {
    return {
      data: await listReviewQueue(this.database.db, {
        state: query.state,
        ...(query.q ? { q: query.q } : {}),
      }),
    };
  }

  @Get(':clientId')
  @Header('Cache-Control', 'private, no-store')
  @OpsPermission('developers.view', 'developers.manage')
  async read(@Param('clientId') raw: string): Promise<ApiDataResponse<OpsApp>> {
    const found = await findAppForOps(this.database.db, clientIdOf(raw));
    if (!found) throw new CodedHttpException(404, 'OAUTH_APP_NOT_FOUND');
    return { data: found };
  }

  /**
   * Fix round 1 (Plan Task 10): fetch the website and privacy page (the pending changes' when changes
   * wait) under the webhook safety rules, so staff see whether they answer. A checklist item only.
   */
  @Get(':clientId/url-check')
  @Header('Cache-Control', 'private, no-store')
  @OpsPermission('developers.view', 'developers.manage')
  @RateLimit('developer_apps')
  async urlCheck(
    @Param('clientId') raw: string,
  ): Promise<ApiDataResponse<OpsAppUrlChecks>> {
    const found = await findAppForOps(this.database.db, clientIdOf(raw));
    if (!found) throw new CodedHttpException(404, 'OAUTH_APP_NOT_FOUND');
    const source = found.app.pendingRevision ?? found.app;
    const [website, privacyUrl] = await Promise.all(
      [source.website, source.privacyUrl].map(async (url) => ({
        url,
        ...(await checkReachable(url)),
      })),
    );
    return {
      data: {
        website: website!,
        privacyUrl: privacyUrl!,
        checkedAt: new Date().toISOString(),
      },
    };
  }

  @Post(':clientId/approve')
  @HttpCode(200)
  @FreshCode()
  @OpsPermission('developers.manage')
  async approve(
    @CurrentOps() ops: OpsContext,
    @Param('clientId') raw: string,
    @Body(new ZodValidationPipe(opsAppDecisionSchema)) body: Decision,
  ): Promise<ApiDataResponse<{ done: true }>> {
    return this.mailed(
      await decideReview(this.database.db, {
        clientId: clientIdOf(raw),
        staffUserId: ops.userId,
        decision: 'approve',
        reason: body.reason ?? null,
      }),
      'approve',
    );
  }

  @Post(':clientId/reject')
  @HttpCode(200)
  @FreshCode()
  @OpsPermission('developers.manage')
  async reject(
    @CurrentOps() ops: OpsContext,
    @Param('clientId') raw: string,
    @Body(new ZodValidationPipe(opsAppDecisionSchema)) body: Decision,
  ): Promise<ApiDataResponse<{ done: true }>> {
    return this.mailed(
      await decideReview(this.database.db, {
        clientId: clientIdOf(raw),
        staffUserId: ops.userId,
        decision: 'reject',
        reason: body.reason ?? null,
      }),
      'reject',
    );
  }

  @Post(':clientId/suspend')
  @HttpCode(200)
  @FreshCode()
  @OpsPermission('developers.manage')
  async suspend(
    @CurrentOps() ops: OpsContext,
    @Param('clientId') raw: string,
    @Body(new ZodValidationPipe(opsAppDecisionSchema)) body: Decision,
  ): Promise<ApiDataResponse<{ done: true }>> {
    return this.mailed(
      await suspendApp(this.database.db, {
        clientId: clientIdOf(raw),
        staffUserId: ops.userId,
        reason: body.reason ?? '',
      }),
      'suspend',
    );
  }

  @Post(':clientId/restore')
  @HttpCode(200)
  @FreshCode()
  @OpsPermission('developers.manage')
  async restore(
    @CurrentOps() ops: OpsContext,
    @Param('clientId') raw: string,
    @Body(new ZodValidationPipe(opsAppDecisionSchema)) body: Decision,
  ): Promise<ApiDataResponse<{ done: true }>> {
    return this.mailed(
      await restoreApp(this.database.db, {
        clientId: clientIdOf(raw),
        staffUserId: ops.userId,
        reason: body.reason ?? '',
      }),
      'restore',
    );
  }

  private async mailed(
    decision: AppDecision,
    action: 'approve' | 'reject' | 'suspend' | 'restore',
  ): Promise<ApiDataResponse<{ done: true }>> {
    await mailAppDecision(this.database.db, this.sealing, {
      decision,
      action,
    });
    return { data: { done: true } };
  }
}
