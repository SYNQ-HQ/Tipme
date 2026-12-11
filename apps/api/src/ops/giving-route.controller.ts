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
  opsGivingDefaultRouteSchema,
  opsGivingRouteSwitchSchema,
  opsReasonSchema,
  type ApiDataResponse,
  type OpsActedAlone,
  type OpsGivingDefaultRoute,
  type OpsGivingDefaultRouteInput,
  type OpsGivingRoutePanel,
  type OpsGivingRouteSwitchInput,
  type OpsOrgAccount,
  type OpsReasonRequest,
  type OpsSeriousPending,
} from '@tipme/contracts';
import {
  collectionChosen,
  givingDefaultRouteHistory,
  givingRouteSwitchHistory,
  givingSettingsInForce,
  OperationError,
  opsGivingOrganisation,
  organisationPaymentAccounts,
  pendingGivingRouteSwitch,
  providersOf,
  readFeatureSwitch,
  recordAudit,
  requestSeriousAction,
  routeAccountReady,
  setGivingDefaultRoute,
  tellOwnerDirectAccount,
  wiredRoutes,
  type GiftCollections,
  type OrganisationAccountRow,
  type SeriousActionServices,
} from '@tipme/database';
import { RateLimit } from '../checkout/rate-limit.guard.js';
import { GIFT_COLLECTIONS } from '../giving/gift-collection.provider.js';
import { GivingDirectAccountService } from '../giving/giving-direct-account.service.js';
import { GivingEnabledGuard } from '../giving/giving-enabled.guard.js';
import { GivingPageRefresher } from '../giving/giving-page-refresher.js';
import { ZodValidationPipe } from '../http/zod-validation.pipe.js';
import { DatabaseProvider } from '../infra/database.js';
import { FreshCode } from './fresh-code.guard.js';
import { CurrentOps, type OpsContext } from './ops.guard.js';
import { OpsPermission } from './permission.decorator.js';
import { pendingOr, SERIOUS_SERVICES } from './serious-services.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const organisationIdOf = (value: string) => {
  if (!UUID.test(value))
    throw new OperationError('GIVING_ORGANISATION_NOT_FOUND');
  return value;
};
/** Staff ids are shown masked, as the settings page does. */
const maskedStaff = (id: string) => `…${id.slice(-6)}`;
const accountView = (
  row: OrganisationAccountRow | null,
): OpsOrgAccount | null =>
  row
    ? {
        status: row.status,
        chargesEnabled: row.chargesEnabled,
        manualPayouts: row.manualPayouts,
        requirementsDue: row.requirementsDue.length,
      }
    : null;

/**
 * Giving phase 2, slice 2: staff and the route an organisation's gifts take. This task adds the
 * default for new organisations (P2-2); the route panel, the switch and the open-account actions
 * join it. Behind the `giving` switch, like the rest of Giving in admin.
 */
@Controller('v1/ops/giving')
@UseGuards(GivingEnabledGuard)
export class OpsGivingRouteController {
  constructor(
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
    @Inject(SERIOUS_SERVICES) private readonly services: SeriousActionServices,
    @Inject(GIFT_COLLECTIONS) private readonly collections: GiftCollections,
    @Inject(GivingDirectAccountService)
    private readonly directAccounts: GivingDirectAccountService,
    @Inject(GivingPageRefresher) private readonly pages: GivingPageRefresher,
  ) {}

  private async readDefault(): Promise<OpsGivingDefaultRoute> {
    const { db } = this.database;
    const [inForce, history, collectOn] = await Promise.all([
      givingSettingsInForce(db),
      givingDefaultRouteHistory(db),
      readFeatureSwitch(db, 'giving_collect'),
    ]);
    return {
      route: inForce.defaultRoute,
      collectOn,
      history: history.map((row) => ({
        route: row.route,
        at: row.effectiveFrom.toISOString(),
        reason: row.reason,
      })),
    };
  }

  /** The route a new organisation starts on, with its history. `collectOn` false means direct wins. */
  @Get('default-route')
  @RateLimit('ops_read')
  @OpsPermission('giving.manage')
  @Header('Cache-Control', 'private, no-store')
  async defaultRoute(): Promise<ApiDataResponse<OpsGivingDefaultRoute>> {
    return { data: await this.readDefault() };
  }

  /** In force at once, audited (`giving_settings.default_route`). One person: it moves no money. */
  @Post('default-route')
  @HttpCode(200)
  @RateLimit('ops_request')
  @FreshCode()
  @OpsPermission('giving.route')
  @Header('Cache-Control', 'private, no-store')
  async changeDefaultRoute(
    @CurrentOps() ops: OpsContext,
    @Body(new ZodValidationPipe(opsGivingDefaultRouteSchema))
    body: OpsGivingDefaultRouteInput,
  ): Promise<ApiDataResponse<OpsGivingDefaultRoute>> {
    await setGivingDefaultRoute(this.database.db, {
      route: body.route,
      staffUserId: ops.userId,
      reason: body.reason,
    });
    return { data: await this.readDefault() };
  }

  /** An organisation's route, whether each route is ready, its accounts (apart) and its switches. */
  private async readPanel(
    organisationId: string,
  ): Promise<OpsGivingRoutePanel> {
    const { db } = this.database;
    const wired = wiredRoutes(this.collections);
    const providers = providersOf(this.collections);
    const collectOn = await readFeatureSwitch(db, 'giving_collect');
    const org = await opsGivingOrganisation(db, organisationId, {
      wired,
      providers,
      collectOn,
    });
    const ready = async (route: 'direct' | 'collect') =>
      wired[route] &&
      (route !== 'collect' || collectOn) &&
      (await routeAccountReady(db, {
        organisationId,
        route,
        provider: providers[route],
      }));
    const accounts = await organisationPaymentAccounts(db, {
      organisationId,
      provider: providers.direct,
    });
    const [direct, collect, pending, switches] = await Promise.all([
      ready('direct'),
      ready('collect'),
      pendingGivingRouteSwitch(db, organisationId),
      givingRouteSwitchHistory(db, organisationId),
    ]);
    return {
      route: org.route,
      takingGifts: org.takingGifts,
      notTakingReason: org.notTakingReason,
      collectOn,
      ready: { direct, collect },
      accounts: {
        merchant: accountView(accounts.merchant),
        receiveOnly: accountView(accounts.receiveOnly),
      },
      pending: pending
        ? {
            requestId: pending.requestId,
            to: pending.to,
            createdAt: pending.createdAt.toISOString(),
          }
        : null,
      switches: switches.map((row) => ({
        id: row.id,
        from: row.from,
        to: row.to,
        reason: row.reason,
        requestedBy: maskedStaff(row.requestedBy),
        approvedBy: row.approvedBy ? maskedStaff(row.approvedBy) : null,
        at: row.createdAt.toISOString(),
      })),
    };
  }

  @Get('organisations/:id/route')
  @RateLimit('ops_read')
  @OpsPermission('giving.manage')
  @Header('Cache-Control', 'private, no-store')
  async panel(
    @Param('id') id: string,
  ): Promise<ApiDataResponse<OpsGivingRoutePanel>> {
    return { data: await this.readPanel(organisationIdOf(id)) };
  }

  /**
   * Two people when possible (202 while it waits); a lone holder of `giving.route` switches alone,
   * with the alert. Refused before asking when this copy has no collection chosen for the new route.
   */
  @Post('organisations/:id/route/switch')
  @HttpCode(200)
  @RateLimit('ops_request')
  @FreshCode()
  @OpsPermission('giving.route')
  @Header('Cache-Control', 'private, no-store')
  async switchRoute(
    @CurrentOps() ops: OpsContext,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(opsGivingRouteSwitchSchema))
    body: OpsGivingRouteSwitchInput,
    @Res({ passthrough: true }) response: Response,
  ): Promise<
    ApiDataResponse<(OpsGivingRoutePanel & OpsActedAlone) | OpsSeriousPending>
  > {
    const organisationId = organisationIdOf(id);
    const collection = this.collections[body.to];
    if (!collectionChosen(collection))
      throw new OperationError('GIVING_ROUTE_UNAVAILABLE');
    const answer = pendingOr<{ slug: string; revalidateGiving: string }>(
      await requestSeriousAction(this.database.db, {
        name: 'giving_route.switch',
        payload: { organisationId, to: body.to, provider: collection.name },
        actorId: ops.userId,
        grantId: ops.grantId,
        reason: body.reason,
        services: this.services,
      }),
      response,
    );
    if ('pending' in answer) return { data: answer.pending };
    // After the commit: the page says whether gifts can be taken, which the route decides.
    this.pages.refreshSlug(answer.result.revalidateGiving);
    return {
      data: {
        ...(await this.readPanel(organisationId)),
        ...(answer.result.actedAlone ? { actedAlone: true as const } : {}),
      },
    };
  }

  /**
   * Staff read the organisation's account back from the partner (R18), for an account whose events
   * never arrived. It moves no money, but it asks the partner and writes what it hears back under a
   * sensitive permission, so it asks for a fresh code like every other such action.
   */
  @Post('organisations/:id/route/direct-account/refresh')
  @HttpCode(200)
  @RateLimit('ops_request')
  @FreshCode()
  @OpsPermission('giving.manage')
  @Header('Cache-Control', 'private, no-store')
  async refreshDirectAccount(
    @Param('id') id: string,
  ): Promise<ApiDataResponse<OpsGivingRoutePanel>> {
    const organisationId = organisationIdOf(id);
    // Not found answers 404 before anything is asked of the partner.
    await this.readPanel(organisationId);
    await this.directAccounts.refresh(organisationId);
    return { data: await this.readPanel(organisationId) };
  }

  /**
   * Staff open the organisation's own account for it (S14): the same set-up its owner would do, with
   * no link handed to staff. One person with a reason; audited, and the owner is told in-app.
   */
  @Post('organisations/:id/route/direct-account')
  @HttpCode(200)
  @RateLimit('ops_request')
  @FreshCode()
  @OpsPermission('giving.route')
  @Header('Cache-Control', 'private, no-store')
  async openDirectAccount(
    @CurrentOps() ops: OpsContext,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(opsReasonSchema)) body: OpsReasonRequest,
  ): Promise<ApiDataResponse<OpsGivingRoutePanel>> {
    const organisationId = organisationIdOf(id);
    // Not found answers 404 before anything is asked of the partner.
    await this.readPanel(organisationId);
    const { state } = await this.directAccounts.open(organisationId, {
      returnPath: '/dashboard/giving',
    });
    const now = new Date();
    const provider = this.directAccounts.providerName();
    const { merchant } = provider
      ? await organisationPaymentAccounts(this.database.db, {
          organisationId,
          provider,
        })
      : { merchant: null };
    await this.database.db.transaction(async (tx) => {
      await recordAudit(tx, {
        staffUserId: ops.userId,
        action: 'giving_direct_account.open',
        permission: 'giving.route',
        subjectType: 'giving_organisation',
        subjectId: organisationId,
        reason: body.reason,
        now,
      });
      if (merchant && state !== 'ready')
        await tellOwnerDirectAccount(tx, {
          organisationId,
          kind: 'giving_direct_account_action_needed',
          key: `giving_direct_account_action_needed.open.${merchant.id}`,
          now,
        });
    });
    return { data: await this.readPanel(organisationId) };
  }
}
