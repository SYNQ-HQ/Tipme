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
  givingProPurchaseRequestSchema,
  type ApiDataResponse,
  type GivingPro,
  type GivingProPurchaseRequest,
  type ProPurchase,
} from '@tipme/contracts';
import {
  buyGivingPro,
  givingProSoldThrough,
  givingProState,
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

/**
 * TipMe Giving, Task 13 (spec §7): Giving Pro for the organisation's owner, at the price staff set
 * (none by default, O3: then it isn't for sale and the partner is never asked). Paid by card or
 * bank transfer on our payment partner's checkout, on TipMe's own account; a month starts only
 * from the partner's confirmed payment, read back. Anyone but the owner reads it as an unknown
 * organisation. Giving is pretend money only (ruling G-R40): a copy wired to the real partner,
 * its sandbox included, doesn't sell it (`givingProSoldThrough`; TODO(giving-live)).
 * TODO(giving-auto-renew): no auto-renew (ruling G-R23). With the `giving` switch off, every route
 * here is an unknown path.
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
        billingOn: givingProSoldThrough(this.checkout.name),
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
    );
    return { data: this.absolute(wire(bought)) };
  }
}
