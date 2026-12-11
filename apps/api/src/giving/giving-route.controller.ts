import {
  Controller,
  Get,
  Header,
  HttpCode,
  Inject,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import type {
  ApiDataResponse,
  GivingDirectAccountStart,
  GivingRouteView,
} from '@tipme/contracts';
import {
  directAccountStateOf,
  givingAdminOf,
  givingDirectFacts,
  givingReadinessFor,
  givingSeatOf,
  organisationPaymentAccounts,
  type GiftCollections,
} from '@tipme/database';
import { givingMay } from '@tipme/domain';
import { recordedProviderName } from '@tipme/contracts';
import { CsrfGuard } from '../auth/csrf.guard.js';
import {
  CurrentUser,
  SessionGuard,
  type AuthContext,
} from '../auth/session.guard.js';
import { RateLimit } from '../checkout/rate-limit.guard.js';
import { API_CONFIG, type ApiConfig } from '../config.js';
import { CodedHttpException } from '../http/coded.exception.js';
import { DatabaseProvider } from '../infra/database.js';
import { GIFT_COLLECTIONS } from './gift-collection.provider.js';
import { GivingDirectAccountService } from './giving-direct-account.service.js';
import { GivingEnabledGuard } from './giving-enabled.guard.js';
import { givingReadinessNow } from './giving-readiness.js';

/**
 * TipMe Giving, phase 2 slice 2 (§5.1): how gifts reach the organisation, and the owner setting up
 * the organisation's own account with our payment partner. Anyone who is not on the organisation
 * reads it as an unknown organisation; an HQ admin sees the account and may re-check it, but only
 * the owner starts it (S5). With the `giving` switch off, every route here is an unknown path.
 */
@Controller('v1/me/giving/organisations/:id/route')
@UseGuards(GivingEnabledGuard, SessionGuard, CsrfGuard)
export class GivingRouteController {
  constructor(
    @Inject(API_CONFIG) private readonly config: ApiConfig,
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
    @Inject(GivingDirectAccountService)
    private readonly accounts: GivingDirectAccountService,
    @Inject(GIFT_COLLECTIONS) private readonly collections: GiftCollections,
  ) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  async read(
    @CurrentUser() auth: AuthContext,
    @Param('id') id: string,
  ): Promise<ApiDataResponse<GivingRouteView>> {
    const seat = await givingAdminOf(this.database.db, auth.userId, id, {
      action: 'view_all',
    });
    return { data: await this.view(id, seat.role === 'owner') };
  }

  /** Owner only. Answers where to go on to finish at the partner, unless the account is ACTIVE. */
  @Post('direct-account')
  @HttpCode(200)
  @RateLimit('intents')
  @Header('Cache-Control', 'private, no-store')
  async setUp(
    @CurrentUser() auth: AuthContext,
    @Param('id') id: string,
  ): Promise<ApiDataResponse<GivingDirectAccountStart>> {
    const seat = await givingSeatOf(this.database.db, auth.userId, id);
    if (!givingMay(seat.role, 'manage_verification_plan', { ownBranch: false }))
      throw new CodedHttpException(403, 'GIVING_OWNER_REQUIRED');
    return {
      data: await this.accounts.open(id, {
        returnPath: `/dashboard/giving?org=${id}&direct-account=return#route`,
        actorUserId: auth.userId,
      }),
    };
  }

  /** The owner or an HQ admin: reads the account back from the partner. */
  @Post('direct-account/refresh')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  async refresh(
    @CurrentUser() auth: AuthContext,
    @Param('id') id: string,
  ): Promise<ApiDataResponse<GivingRouteView>> {
    const seat = await givingAdminOf(this.database.db, auth.userId, id, {
      action: 'edit_profile',
    });
    await this.accounts.refresh(id);
    return { data: await this.view(id, seat.role === 'owner') };
  }

  private async view(
    organisationId: string,
    isOwner: boolean,
  ): Promise<GivingRouteView> {
    const db = this.database.db;
    const facts = await givingDirectFacts(db, organisationId);
    const taking = await givingReadinessFor(db, {
      organisationId,
      verified: facts.verified,
      route: facts.route,
      readiness: await givingReadinessNow(db, this.collections),
    });
    const provider =
      this.accounts.providerName() ??
      recordedProviderName(this.config.PAYMENT_PROVIDER);
    const { merchant } = await organisationPaymentAccounts(db, {
      organisationId,
      provider,
    });
    const canSetUp = isOwner && this.accounts.port !== null;
    // Shown when the route is direct or a merchant row exists (S14); a live copy can't make one.
    const directAccount =
      facts.route === 'direct' || merchant
        ? {
            state: merchant
              ? directAccountStateOf(merchant)
              : this.accounts.port
                ? ('none' as const)
                : ('unavailable' as const),
            requirementsDue: merchant?.requirementsDue.length ?? 0,
          }
        : null;
    return {
      route: facts.route,
      takingGifts: taking.takingGifts,
      notTakingReason: taking.reason,
      directAccount,
      canSetUp,
    };
  }
}
