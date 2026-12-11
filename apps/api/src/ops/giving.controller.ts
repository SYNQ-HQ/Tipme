import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Inject,
  Optional,
  Param,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import {
  opsGiftLookupQuerySchema,
  opsGivingListQuerySchema,
  opsGivingQueueQuerySchema,
  opsGivingRequestMoreSchema,
  opsGivingSettingsChangeSchema,
  opsReasonSchema,
  type ApiDataResponse,
  type OpsActedAlone,
  type OpsGiftLookupQuery,
  type OpsGiftRow,
  type OpsGivingContact,
  type OpsGivingListQuery,
  type OpsGivingOrganisationDetail,
  type OpsGivingOrganisationRow,
  type OpsGivingOverview,
  type OpsGivingQueueQuery,
  type OpsGivingQueueRow,
  type OpsGivingRequestMore,
  type OpsGivingSettings,
  type OpsGivingSettingsChange,
  type OpsReasonRequest,
  type OpsSeriousPending,
} from '@tipme/contracts';
import {
  GIVING_GRACE_DAYS_MAX,
  GIVING_GRACE_DAYS_MIN,
  givingSettingsHistory,
  givingSettingsInForce,
  listOpsGivingOrganisations,
  openGivingDocument,
  opsGiftByReference,
  opsGivingOrganisation,
  opsGivingOverview,
  opsGivingVerificationQueue,
  requestMoreVerification,
  requestSeriousAction,
  restoreGivingOrganisation,
  revealGivingContact,
  setGivingSettings,
  suspendGivingOrganisation,
  type GiftCollections,
  type PhotoStore,
  type SeriousActionServices,
} from '@tipme/database';
import { CURRENT_FEE_POLICY } from '@tipme/domain';
import { RateLimit } from '../checkout/rate-limit.guard.js';
import { GivingEnabledGuard } from '../giving/giving-enabled.guard.js';
import { CodedHttpException } from '../http/coded.exception.js';
import { ZodValidationPipe } from '../http/zod-validation.pipe.js';
import { DatabaseProvider } from '../infra/database.js';
import { GIFT_COLLECTIONS } from '../giving/gift-collection.provider.js';
import { givingReadinessNow } from '../giving/giving-readiness.js';
import { PHOTO_STORE } from '../profiles/photo-store.provider.js';
import { ProfileRevalidator } from '../profiles/revalidate.js';
import { FreshCode } from './fresh-code.guard.js';
import { CurrentOps, type OpsContext } from './ops.guard.js';
import { OpsPermission } from './permission.decorator.js';
import { pendingOr, SERIOUS_SERVICES } from './serious-services.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const organisationIdOf = (value: string) => {
  if (!UUID.test(value))
    throw new CodedHttpException(404, 'GIVING_ORGANISATION_NOT_FOUND');
  return value;
};

type Detail = ApiDataResponse<OpsGivingOrganisationDetail>;

/**
 * TipMe Giving, Task 5 (spec §6.7): the verification queue and an organisation's page, with
 * contacts masked (`search.view`); verifying is a serious action (`giving.verify`); asking for more,
 * suspending and restoring are one person with a fresh code and a reason (`giving.manage`); opening
 * a document, or revealing the contacts, is `private.view` with a fresh code and a reason, audited
 * (rulings G-R2, G-R28). Staff never act here on an organisation they run (G-R29). With the
 * `giving` switch off, every route here is an unknown path. Refreshing the public page after a
 * change is Task 8's (ruling G-R17): the actions already return the slug for it. Task 16 adds the
 * overview, the organisations list and the gift lookup (`search.view`, masked) and the settings
 * (`fees.manage`).
 */
@Controller('v1/ops/giving')
@UseGuards(GivingEnabledGuard)
export class OpsGivingController {
  constructor(
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
    @Inject(SERIOUS_SERVICES) private readonly services: SeriousActionServices,
    @Inject(ProfileRevalidator)
    private readonly revalidator: ProfileRevalidator,
    @Inject(GIFT_COLLECTIONS) private readonly collections: GiftCollections,
    @Optional()
    @Inject(PHOTO_STORE)
    private readonly store: PhotoStore | null = null,
  ) {}

  /** Task 16: the Giving overview's counts. */
  @Get('overview')
  @OpsPermission('search.view')
  @Header('Cache-Control', 'private, no-store')
  async overview(): Promise<ApiDataResponse<OpsGivingOverview>> {
    return { data: await opsGivingOverview(this.database.db) };
  }

  /** Task 16: every organisation, newest first, contacts masked; by status, name or slug. */
  @Get('organisations')
  @OpsPermission('search.view')
  @Header('Cache-Control', 'private, no-store')
  async organisations(
    @Query(new ZodValidationPipe(opsGivingListQuerySchema))
    query: OpsGivingListQuery,
  ): Promise<ApiDataResponse<OpsGivingOrganisationRow[]>> {
    return { data: await listOpsGivingOrganisations(this.database.db, query) };
  }

  /**
   * Task 16 (§8): one gift by its whole reference, for support. Masked only: never the giver's
   * name, email or note. Null when no gift has that reference.
   */
  @Get('gifts')
  @RateLimit('ops_read')
  @OpsPermission('search.view')
  @Header('Cache-Control', 'private, no-store')
  async gift(
    @Query(new ZodValidationPipe(opsGiftLookupQuerySchema))
    query: OpsGiftLookupQuery,
  ): Promise<ApiDataResponse<OpsGiftRow | null>> {
    return {
      data: await opsGiftByReference(this.database.db, query.reference),
    };
  }

  /**
   * Task 16: the grace days and the largest gift, with their history. `fees.manage` without a
   * fresh code (OPS_FRESH_CODE_EXEMPT): days, amounts, reasons and staff ids. TODO(O1): the
   * documents an organisation sends are added here once O1 is answered (ruling G-R41).
   */
  @Get('settings')
  @RateLimit('ops_read')
  @OpsPermission('fees.manage')
  @Header('Cache-Control', 'private, no-store')
  async settings(): Promise<ApiDataResponse<OpsGivingSettings>> {
    return { data: await this.readSettings() };
  }

  /** In force at once, audited (`giving_settings.change`). One person: neither moves money. */
  @Post('settings')
  @HttpCode(200)
  @RateLimit('ops_request')
  @FreshCode()
  @OpsPermission('fees.manage')
  @Header('Cache-Control', 'private, no-store')
  async changeSettings(
    @CurrentOps() ops: OpsContext,
    @Body(new ZodValidationPipe(opsGivingSettingsChangeSchema))
    body: OpsGivingSettingsChange,
  ): Promise<ApiDataResponse<OpsGivingSettings>> {
    await setGivingSettings(this.database.db, {
      graceDays: body.graceDays,
      maxGiftMinor:
        body.maxGiftMinor === null ? null : BigInt(body.maxGiftMinor),
      staffUserId: ops.userId,
      reason: body.reason,
    });
    return { data: await this.readSettings() };
  }

  @Get('verifications')
  @OpsPermission('search.view')
  @Header('Cache-Control', 'private, no-store')
  async queue(
    @Query(new ZodValidationPipe(opsGivingQueueQuerySchema))
    query: OpsGivingQueueQuery,
  ): Promise<ApiDataResponse<OpsGivingQueueRow[]>> {
    return {
      data: await opsGivingVerificationQueue(this.database.db, query),
    };
  }

  @Get('organisations/:id')
  @OpsPermission('search.view')
  @Header('Cache-Control', 'private, no-store')
  async detail(@Param('id') id: string): Promise<Detail> {
    return {
      data: await this.organisation(organisationIdOf(id)),
    };
  }

  /**
   * The full contact and the submission's contact person and authority note: `private.view`, a
   * fresh code and a reason, audited (ruling G-R28, as a business's reveal).
   */
  @Post('organisations/:id/reveal')
  @HttpCode(200)
  @FreshCode()
  @OpsPermission('private.view')
  @Header('Cache-Control', 'private, no-store')
  async reveal(
    @CurrentOps() ops: OpsContext,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(opsReasonSchema)) body: OpsReasonRequest,
  ): Promise<ApiDataResponse<OpsGivingContact>> {
    return {
      data: await revealGivingContact(this.database.db, {
        organisationId: organisationIdOf(id),
        staffUserId: ops.userId,
        reason: body.reason,
      }),
    };
  }

  /** Two people when possible (202 while it waits); a lone admin acts alone, with the alert. */
  @Post('organisations/:id/verify')
  @HttpCode(200)
  @RateLimit('ops_request')
  @FreshCode()
  @OpsPermission('giving.manage')
  async verify(
    @CurrentOps() ops: OpsContext,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(opsReasonSchema)) body: OpsReasonRequest,
    @Res({ passthrough: true }) response: Response,
  ): Promise<
    ApiDataResponse<
      (OpsGivingOrganisationDetail & OpsActedAlone) | OpsSeriousPending
    >
  > {
    const organisationId = organisationIdOf(id);
    const answer = pendingOr<{ slug: string; revalidateGiving: string }>(
      await requestSeriousAction(this.database.db, {
        name: 'giving.verify',
        payload: { organisationId },
        actorId: ops.userId,
        grantId: ops.grantId,
        reason: body.reason,
        services: this.services,
      }),
      response,
    );
    if ('pending' in answer) return { data: answer.pending };
    // After the commit: the organisation's public page goes live (the second person's approval
    // does the same, in the approvals controller).
    this.revalidator.revalidateGiving(answer.result.revalidateGiving);
    return {
      data: {
        ...(await this.organisation(organisationId)),
        ...(answer.result.actedAlone ? { actedAlone: true as const } : {}),
      },
    };
  }

  /** The organisation reads the note (by email and on its verification) and sends again. */
  @Post('organisations/:id/request-more')
  @HttpCode(200)
  @FreshCode()
  @OpsPermission('giving.manage')
  async requestMore(
    @CurrentOps() ops: OpsContext,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(opsGivingRequestMoreSchema))
    body: OpsGivingRequestMore,
  ): Promise<Detail> {
    const organisationId = organisationIdOf(id);
    await requestMoreVerification(this.database.db, {
      organisationId,
      staffUserId: ops.userId,
      note: body.note,
      reason: body.reason,
      sealing: this.services.sealing,
    });
    return { data: await this.organisation(organisationId) };
  }

  @Post('organisations/:id/suspend')
  @HttpCode(200)
  @FreshCode()
  @OpsPermission('giving.manage')
  async suspend(
    @CurrentOps() ops: OpsContext,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(opsReasonSchema)) body: OpsReasonRequest,
  ): Promise<Detail> {
    const organisationId = organisationIdOf(id);
    await suspendGivingOrganisation(this.database.db, {
      organisationId,
      staffUserId: ops.userId,
      reason: body.reason,
    });
    return this.refreshed(organisationId);
  }

  @Post('organisations/:id/restore')
  @HttpCode(200)
  @FreshCode()
  @OpsPermission('giving.manage')
  async restore(
    @CurrentOps() ops: OpsContext,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(opsReasonSchema)) body: OpsReasonRequest,
  ): Promise<Detail> {
    const organisationId = organisationIdOf(id);
    await restoreGivingOrganisation(this.database.db, {
      organisationId,
      staffUserId: ops.userId,
      reason: body.reason,
    });
    return this.refreshed(organisationId);
  }

  /**
   * One verification document, inline, as it was sent; never cached. Audited with the reason
   * (`giving_document.open`). A POST, so the reason travels in the body and no link can open it.
   */
  @Post('organisations/:id/documents/:docId/open')
  @HttpCode(200)
  @FreshCode()
  @OpsPermission('private.view')
  async open(
    @CurrentOps() ops: OpsContext,
    @Param('id') id: string,
    @Param('docId') docId: string,
    @Body(new ZodValidationPipe(opsReasonSchema)) body: OpsReasonRequest,
    @Res() response: Response,
  ): Promise<void> {
    if (!UUID.test(docId))
      throw new CodedHttpException(404, 'GIVING_DOCUMENT_NOT_FOUND');
    const document = await openGivingDocument(
      this.database.db,
      {
        organisationId: organisationIdOf(id),
        documentId: docId,
        staffUserId: ops.userId,
        reason: body.reason,
      },
      this.store ?? undefined,
    );
    response
      .status(200)
      .setHeader('Content-Type', document.contentType)
      .setHeader('Content-Disposition', 'inline')
      .setHeader('Cache-Control', 'private, no-store')
      .setHeader('X-Content-Type-Options', 'nosniff')
      .setHeader('Content-Security-Policy', "default-src 'none'")
      .end(document.bytes);
  }

  /** The organisation as staff see it, with what this copy can take gifts on right now. */
  private async organisation(
    organisationId: string,
  ): Promise<OpsGivingOrganisationDetail> {
    return opsGivingOrganisation(
      this.database.db,
      organisationId,
      await givingReadinessNow(this.database.db, this.collections),
    );
  }

  private async readSettings(): Promise<OpsGivingSettings> {
    const db = this.database.db;
    const [current, history] = await Promise.all([
      givingSettingsInForce(db),
      givingSettingsHistory(db),
    ]);
    const now = Date.now();
    const inForce = history.find((row) => row.effectiveFrom.getTime() <= now);
    return {
      current: {
        graceDays: current.graceDays,
        maxGiftMinor: current.maxGiftMinor?.toString() ?? null,
        effectiveFrom: inForce?.effectiveFrom.toISOString() ?? null,
      },
      history: history.map((row) => ({
        id: row.id,
        graceDays: row.graceDays,
        maxGiftMinor: row.maxGiftMinor?.toString() ?? null,
        effectiveFrom: row.effectiveFrom.toISOString(),
        setBy: row.setBy,
        reason: row.reason,
      })),
      minGiftMinor: CURRENT_FEE_POLICY.minTipMinor.toString(),
      graceDaysMin: GIVING_GRACE_DAYS_MIN,
      graceDaysMax: GIVING_GRACE_DAYS_MAX,
    };
  }

  /** The organisation as staff see it, after its public page was refreshed (suspend, restore). */
  private async refreshed(organisationId: string): Promise<Detail> {
    const detail = await this.organisation(organisationId);
    this.revalidator.revalidateGiving(detail.slug);
    return { data: detail };
  }
}
