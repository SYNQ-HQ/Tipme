import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import {
  FEATURE_SWITCH_CATALOGUE,
  featureSwitchBuilt,
  isDisplaySetting,
  isFeatureSwitch,
  opsDashboardPreviewAddSchema,
  opsDashboardPreviewRemoveSchema,
  opsDisplaySettingSetSchema,
  opsFeatureSwitchSetSchema,
  type OpsDashboardPreviewAddRequest,
  type OpsDashboardPreviewRemoveRequest,
  type OpsDisplaySettingSetRequest,
  type ApiDataResponse,
  type FeatureSwitch,
  type OpsActedAlone,
  type OpsFeatureSwitches,
  type OpsFeatureSwitchSetRequest,
  type OpsSeriousPending,
} from '@tipme/contracts';
import {
  addDashboardPreviewEmail,
  assertFeatureSwitchOrder,
  displaySettingOverview,
  listDashboardPreviewEmails,
  removeDashboardPreviewEmail,
  featureSwitchOverview,
  requestSeriousAction,
  setDisplaySetting,
  setFeatureSwitch,
  type SeriousActionServices,
} from '@tipme/database';
import { SignInCheckStatus } from '../auth/sign-in-check-status.js';
import { signInCheckKeys } from '../auth/turnstile-siteverify.js';
import { API_CONFIG, type ApiConfig } from '../config.js';
import { RateLimit } from '../checkout/rate-limit.guard.js';
import { CodedHttpException } from '../http/coded.exception.js';
import {
  ValidationFailedException,
  ZodValidationPipe,
} from '../http/zod-validation.pipe.js';
import { DatabaseProvider } from '../infra/database.js';
import { FeatureSwitches } from '../switches/feature-switches.service.js';
import { FreshCode } from './fresh-code.guard.js';
import { CurrentOps, type OpsContext } from './ops.guard.js';
import { OpsPermission } from './permission.decorator.js';
import { pendingOr, SERIOUS_SERVICES } from './serious-services.js';

/**
 * Feature switches in admin (owner, 14 Nov 2026; docs/runbooks/settings-and-switches.md). Reading is
 * `switches.manage` without a fresh code: names, states, reasons and staff ids, nobody's private
 * details. A money switch is the serious action `feature_switch.set` (a second person when there is
 * one); any other changes here with a reason and a fresh code, audited. One exception (spec
 * 2026-12-14, owner's answers): a switch that only closes (`closesAlone`, live_payments) is turned
 * off here at once by the one asking, with the same reason and fresh code; on needs a second person.
 */
@Controller('v1/ops/switches')
export class OpsSwitchesController {
  constructor(
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
    @Inject(SERIOUS_SERVICES) private readonly services: SeriousActionServices,
    @Inject(FeatureSwitches) private readonly switches: FeatureSwitches,
    @Inject(API_CONFIG) private readonly config: ApiConfig,
    @Inject(SignInCheckStatus) private readonly signInCheck: SignInCheckStatus,
  ) {}

  private async read(): Promise<OpsFeatureSwitches> {
    const [switches, display, dashboardPreview, signInCheck] =
      await Promise.all([
        featureSwitchOverview(this.database.db),
        displaySettingOverview(this.database.db),
        listDashboardPreviewEmails(this.database.db),
        this.signInCheck.seen(),
      ]);
    return { switches, display, dashboardPreview, signInCheck };
  }

  @Get()
  @RateLimit('ops_read')
  @OpsPermission('switches.manage')
  async list(): Promise<ApiDataResponse<OpsFeatureSwitches>> {
    return { data: await this.read() };
  }

  /**
   * A display setting (owner, 14 Nov 2026, #216): the pilot notice or the launch time. Not money: a
   * reason and a fresh code, audited. The web reads it on /health/release within its minute's cache.
   */
  @Post('display/:key')
  @HttpCode(200)
  @RateLimit('ops_request')
  @FreshCode()
  @OpsPermission('switches.manage')
  async setDisplay(
    @CurrentOps() ops: OpsContext,
    @Param('key') key: string,
    @Body(new ZodValidationPipe(opsDisplaySettingSetSchema))
    body: OpsDisplaySettingSetRequest,
  ): Promise<ApiDataResponse<OpsFeatureSwitches>> {
    if (!isDisplaySetting(key)) throw new CodedHttpException(404, 'NOT_FOUND');
    await this.database.db.transaction((tx) =>
      setDisplaySetting(tx, {
        key,
        value: body.value,
        staffUserId: ops.userId,
        reason: body.reason,
        now: new Date(),
      }),
    );
    this.switches.changed();
    return { data: await this.read() };
  }

  /**
   * The dashboard_poster switch's preview emails (owner, 13 Dec 2026): people who may try the new
   * dashboard while the switch is off. The same permission as setting that switch, a reason and a
   * fresh code, audited. Not money. A malformed address, or one listed already, is VALIDATION_FAILED
   * on `email`.
   */
  @Post('dashboard-preview/emails')
  @HttpCode(200)
  @RateLimit('ops_request')
  @FreshCode()
  @OpsPermission('switches.manage')
  async addPreviewEmail(
    @CurrentOps() ops: OpsContext,
    @Body(new ZodValidationPipe(opsDashboardPreviewAddSchema))
    body: OpsDashboardPreviewAddRequest,
  ): Promise<ApiDataResponse<OpsFeatureSwitches>> {
    const added = await addDashboardPreviewEmail(this.database.db, {
      staffId: ops.userId,
      email: body.email,
      reason: body.reason,
    });
    if (!added.ok) throw new ValidationFailedException(['email']);
    return { data: await this.read() };
  }

  /** Takes one off the list: that person sees today's dashboard from their next page load. */
  @Post('dashboard-preview/emails/:id/remove')
  @HttpCode(200)
  @RateLimit('ops_request')
  @FreshCode()
  @OpsPermission('switches.manage')
  async removePreviewEmail(
    @CurrentOps() ops: OpsContext,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(opsDashboardPreviewRemoveSchema))
    body: OpsDashboardPreviewRemoveRequest,
  ): Promise<ApiDataResponse<OpsFeatureSwitches>> {
    const removed = await removeDashboardPreviewEmail(this.database.db, {
      staffId: ops.userId,
      id,
      reason: body.reason,
    });
    if (!removed) throw new CodedHttpException(404, 'NOT_FOUND');
    return { data: await this.read() };
  }

  @Post(':key')
  @HttpCode(200)
  @RateLimit('ops_request')
  @FreshCode()
  @OpsPermission('switches.manage')
  async set(
    @CurrentOps() ops: OpsContext,
    @Param('key') key: string,
    @Body(new ZodValidationPipe(opsFeatureSwitchSetSchema))
    body: OpsFeatureSwitchSetRequest,
    @Res({ passthrough: true }) response: Response,
  ): Promise<
    ApiDataResponse<(OpsFeatureSwitches & OpsActedAlone) | OpsSeriousPending>
  > {
    if (!isFeatureSwitch(key)) throw new CodedHttpException(404, 'NOT_FOUND');
    const name: FeatureSwitch = key;
    // Refused before any approval is asked: nobody should approve a switch with nothing behind it.
    if (body.on && !featureSwitchBuilt(name))
      throw new CodedHttpException(409, 'SWITCH_NOT_BUILT');
    // The same: a change the order refuses never waits for a second person. Checked again, under a
    // lock, when it is made.
    await assertFeatureSwitchOrder(this.database.db, {
      key: name,
      on: body.on,
    });
    if (body.on && name === 'sign_in_bot_check')
      await this.assertBotCheckReady();
    const entry = FEATURE_SWITCH_CATALOGUE[name];
    if (entry.money && !(entry.closesAlone && !body.on)) {
      const answer = pendingOr(
        await requestSeriousAction(this.database.db, {
          name: 'feature_switch.set',
          payload: { key: name, on: body.on },
          actorId: ops.userId,
          grantId: ops.grantId,
          reason: body.reason,
          services: this.services,
        }),
        response,
      );
      if ('pending' in answer) return { data: answer.pending };
      this.switches.changed();
      return {
        data: {
          ...(await this.read()),
          ...(answer.result.actedAlone ? { actedAlone: true as const } : {}),
        },
      };
    }
    await this.database.db.transaction((tx) =>
      setFeatureSwitch(tx, {
        key: name,
        on: body.on,
        staffUserId: ops.userId,
        approvedBy: null,
        reason: body.reason,
        production: this.services.production ?? true,
        // An emergency stop: closing needs no second person (owner, 14 Dec 2026).
        // Every owner hears who, when and why, as when a lone admin acts (review item 4).
        ...(entry.closesAlone
          ? {
              auditNote: `${entry.label} closed by one person at once: closing needs no second person; turning it on does`,
              alertOwners: true,
            }
          : {}),
        now: new Date(),
      }),
    );
    this.switches.changed();
    // Off: an issue about it protecting nothing is over.
    if (name === 'sign_in_bot_check') await this.signInCheck.switched();
    return { data: await this.read() };
  }

  /** On only with both keys, and only once Cloudflare has just accepted them (review of #568, S1). */
  private async assertBotCheckReady(): Promise<void> {
    if (!signInCheckKeys(this.config))
      throw new CodedHttpException(409, 'SIGN_IN_CHECK_NOT_SET_UP');
    const verdict = await this.signInCheck.prove();
    if (verdict !== 'proven')
      throw new CodedHttpException(
        409,
        verdict === 'keys_refused'
          ? 'SIGN_IN_CHECK_KEYS_REFUSED'
          : 'SIGN_IN_CHECK_UNREACHABLE',
      );
  }
}
