import {
  Body,
  Controller,
  Get,
  Header,
  Headers,
  HttpCode,
  Inject,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  givingLapseKeepRequestSchema,
  givingProPurchaseRequestSchema,
  type ApiDataResponse,
  type GivingLapseKeep,
  type GivingLapseKeepRequest,
  type GivingPro,
  type GivingProPurchaseRequest,
  type ProPurchase,
} from '@tipme/contracts';
import {
  buyGivingPro,
  featureOn,
  givingLapseKeep,
  givingProSoldThrough,
  givingProState,
  setLapseKeep,
  type GivingLapseKeep as GivingLapseKeepState,
  type ProPurchaseView,
} from '@tipme/database';
import { z } from 'zod';
import { CsrfGuard } from '../auth/csrf.guard.js';
import {
  CurrentUser,
  SessionGuard,
  type AuthContext,
} from '../auth/session.guard.js';
import { API_CONFIG, type ApiConfig } from '../config.js';
import { heldAsBillingOff } from '../pro/held.js';
import { ZodValidationPipe } from '../http/zod-validation.pipe.js';
import { DatabaseProvider } from '../infra/database.js';
import { PRO_CHECKOUT_TOKEN, type ProCheckout } from '../pro/pro-provider.js';
import { GivingEnabledGuard } from './giving-enabled.guard.js';

const idempotencyKeyPipe = new ZodValidationPipe(z.uuid());

const wire = (purchase: ProPurchaseView): ProPurchase => ({
  purchaseId: purchase.purchaseId,
  status: purchase.status,
  amountMinor: String(purchase.amountMinor),
  currency: purchase.currency,
  checkoutUrl: purchase.checkoutUrl,
  expiresAt: purchase.expiresAt?.toISOString() ?? null,
  paidAt: purchase.paidAt?.toISOString() ?? null,
});

const wireKeep = (state: GivingLapseKeepState): GivingLapseKeep => ({
  limit: state.limit,
  categories: state.categories.map((row) => ({
    id: row.id,
    name: row.name,
    icon: row.icon as GivingLapseKeep['categories'][number]['icon'],
    position: row.position,
    giftsLast90Days: row.giftsLast90Days,
  })),
  admins: state.admins.map((row) => ({
    adminId: row.adminId,
    name: row.name,
    joinedAt: row.joinedAt.toISOString(),
  })),
  chosen: state.chosen,
  categoriesChosen: state.categoriesChosen,
  keep: state.keep,
  paused: state.paused,
});

/**
 * TipMe Giving, Task 13 (spec §7): Giving Pro for the organisation's owner, at the price staff set
 * (none by default, O3: then it isn't for sale and the partner is never asked). Paid by card or
 * bank transfer on our payment partner's checkout, on TipMe's own account; a month starts only
 * from the partner's confirmed payment, read back. Anyone but the owner reads it as an unknown
 * organisation. Giving is pretend money only (ruling G-R40): a copy wired to the real partner,
 * its sandbox included, doesn't sell it (`givingProSoldThrough`; TODO(giving-live)).
 * TODO(giving-auto-renew): no auto-renew (ruling G-R23). With the `giving` switch off, every route
 * here is an unknown path. Task 14: `keep` is the owner's choice of what stays when Pro's grace
 * ends (spec §7.1).
 */
@Controller('v1/me/giving/organisations/:id/pro')
@UseGuards(GivingEnabledGuard, SessionGuard, CsrfGuard)
export class GivingProController {
  private readonly webOrigin: string;

  constructor(
    @Inject(API_CONFIG) config: ApiConfig,
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
    @Inject(PRO_CHECKOUT_TOKEN) private readonly checkout: ProCheckout,
  ) {
    this.webOrigin = new URL(config.WEB_ORIGIN).origin;
  }

  /** The pretend partner's page lives in the web app; a real one is the partner's own URL. */
  private absolute(purchase: ProPurchase): ProPurchase {
    return purchase.checkoutUrl?.startsWith('/')
      ? { ...purchase, checkoutUrl: `${this.webOrigin}${purchase.checkoutUrl}` }
      : purchase;
  }

  @Get()
  @Header('Cache-Control', 'private, no-store')
  async state(
    @CurrentUser() auth: AuthContext,
    @Param('id') id: string,
  ): Promise<ApiDataResponse<GivingPro>> {
    const state = await givingProState(this.database.db, auth.userId, id);
    return {
      data: {
        plan: state.plan,
        priceMinor: state.priceMinor,
        period: state.period
          ? {
              startsAt: state.period.startsAt.toISOString(),
              endsAt: state.period.endsAt.toISOString(),
              graceEndsAt: state.period.graceEndsAt.toISOString(),
              status: state.period.status,
            }
          : null,
        next: state.next
          ? {
              startsAt: state.next.startsAt.toISOString(),
              endsAt: state.next.endsAt.toISOString(),
            }
          : null,
        openPurchase: state.openPurchase
          ? this.absolute(wire(state.openPurchase))
          : null,
        lapsedAt: state.lapsedAt?.toISOString() ?? null,
        billingOn:
          givingProSoldThrough(this.checkout.name) &&
          (await featureOn(this.database.db, 'live_payments')),
      },
    };
  }

  @Post('purchases')
  @HttpCode(201)
  @Header('Cache-Control', 'private, no-store')
  async buy(
    @CurrentUser() auth: AuthContext,
    @Param('id') id: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body(new ZodValidationPipe(givingProPurchaseRequestSchema))
    body: GivingProPurchaseRequest,
  ): Promise<ApiDataResponse<ProPurchase>> {
    const key = idempotencyKeyPipe.transform(idempotencyKey, {
      type: 'custom',
      data: 'idempotency-key',
    });
    // The live payments hold (spec 2026-12-14): no new Pro checkout starts, as Pro's own refusal; a
    // retry by its key still gets the purchase it opened, so a checkout already started can finish.
    const held = !(await featureOn(this.database.db, 'live_payments'));
    // Pretend money only (G-R40): buyGivingPro refuses any provider but the pretend one with
    // GIVING_PRO_NOT_FOR_SALE, before the partner is asked. TODO(giving-live).
    const plan = `${this.webOrigin}/dashboard/giving?org=${encodeURIComponent(id)}#plan`;
    const bought = await buyGivingPro(
      this.database.db,
      auth.userId,
      id,
      {
        method: body.method,
        expectedAmountMinor: BigInt(body.expectedAmountMinor),
        idempotencyKey: key,
      },
      { provider: this.checkout.provider, name: this.checkout.name },
      { successUrl: plan, cancelUrl: plan },
      new Date(),
      held,
    ).catch(heldAsBillingOff);
    return { data: this.absolute(wire(bought)) };
  }

  /** What stays when Giving Pro's grace ends (Task 14, spec §7.1), for the owner only. */
  @Get('keep')
  @Header('Cache-Control', 'private, no-store')
  async keep(
    @CurrentUser() auth: AuthContext,
    @Param('id') id: string,
  ): Promise<ApiDataResponse<GivingLapseKeep>> {
    return {
      data: wireKeep(await givingLapseKeep(this.database.db, auth.userId, id)),
    };
  }

  /** The owner saves what stays (G-R13: the kept admin is an open HQ admin). */
  @Post('keep')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  async chooseKeep(
    @CurrentUser() auth: AuthContext,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(givingLapseKeepRequestSchema))
    body: GivingLapseKeepRequest,
  ): Promise<ApiDataResponse<GivingLapseKeep>> {
    await setLapseKeep(this.database.db, auth.userId, id, {
      categoryIds: body.categoryIds,
      adminId: body.adminId,
    });
    return {
      data: wireKeep(await givingLapseKeep(this.database.db, auth.userId, id)),
    };
  }
}
