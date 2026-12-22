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
  proPurchaseRequestSchema,
  type ApiDataResponse,
  type BusinessPro,
  type BusinessProAutoRenew,
  type ProPaidByName,
  type ProPurchase,
  type ProPurchaseRequest,
} from '@tipme/contracts';
import {
  businessAutoRenewState,
  businessForPro,
  businessPlanPath,
  businessProPurchase,
  businessProState,
  businessUsage,
  buyBusinessPro,
  guarded,
  managerOf,
  turnOffBusinessAutoRenew,
  type ProPurchaseView,
} from '@tipme/database';
import { liveCheckoutOpenFor } from '@tipme/payments';
import { z } from 'zod';
import { CsrfGuard } from '../auth/csrf.guard.js';
import {
  CurrentUser,
  SessionGuard,
  type AuthContext,
} from '../auth/session.guard.js';
import { API_CONFIG, type ApiConfig } from '../config.js';
import { CodedHttpException } from '../http/coded.exception.js';
import { ZodValidationPipe } from '../http/zod-validation.pipe.js';
import { DatabaseProvider } from '../infra/database.js';
import { heldAsBillingOff } from '../pro/held.js';
import { PRO_CHECKOUT_TOKEN, type ProCheckout } from '../pro/pro-provider.js';
import { oldPriceOf } from '../profiles/pro-price.controller.js';
import { FeatureSwitches } from '../switches/feature-switches.service.js';
import { BusinessProEnabledGuard } from './business-pro-enabled.guard.js';

const idempotencyKeyPipe = new ZodValidationPipe(z.uuid());
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * Buying Business Pro (plan 2026-11-14-business-pro-and-signup, Task B1), as personal Pro is bought
 * (ADR-0015): the price and every status come from the server, and Business Pro comes only from the
 * payment partner's confirmed payment, read back, never from the page an owner returns to. It never
 * touches the owner's own Pro. Owners buy; a location manager only reads the plan.
 */
@Controller('v1/me/businesses/:id/pro')
@UseGuards(BusinessProEnabledGuard, SessionGuard, CsrfGuard)
export class BusinessProController {
  private readonly webOrigin: string;

  constructor(
    @Inject(API_CONFIG) private readonly config: ApiConfig,
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
    @Inject(PRO_CHECKOUT_TOKEN) private readonly checkout: ProCheckout,
    @Inject(FeatureSwitches) private readonly switches: FeatureSwitches,
  ) {
    this.webOrigin = new URL(config.WEB_ORIGIN).origin;
  }

  /**
   * Whether this copy lets this business buy, besides the live payments hold (buying checks the hold
   * after its replay, so a retry still answers). Real money also has its own list of who may be
   * charged: `liveCheckoutOpenFor` takes a page's username, and here it is given the business's slug,
   * so a business is let through by naming its slug there.
   */
  private async billingOpenBesidesHold(slug: string): Promise<boolean> {
    const [pro, businessPro] = await Promise.all([
      this.switches.on('pro_billing'),
      this.switches.on('business_pro_billing'),
    ]);
    if (!pro || !businessPro) return false;
    return !this.checkout.live || liveCheckoutOpenFor(this.config, slug);
  }

  /** The pretend partner's page lives in the web app; a real one is the partner's own URL. */
  private wire(purchase: ProPurchaseView): ProPurchase {
    return {
      purchaseId: purchase.purchaseId,
      status: purchase.status,
      amountMinor: String(purchase.amountMinor),
      currency: purchase.currency,
      checkoutUrl: purchase.checkoutUrl?.startsWith('/')
        ? `${this.webOrigin}${purchase.checkoutUrl}`
        : purchase.checkoutUrl,
      expiresAt: purchase.expiresAt?.toISOString() ?? null,
      paidAt: purchase.paidAt?.toISOString() ?? null,
    };
  }

  private owner(auth: AuthContext, businessId: string) {
    return guarded(() =>
      managerOf(this.database.db, auth.userId, businessId, { owner: true }),
    );
  }

  @Get()
  @Header('Cache-Control', 'private, no-store')
  async read(
    @CurrentUser() auth: AuthContext,
    @Param('id') businessId: string,
  ): Promise<ApiDataResponse<BusinessPro>> {
    const { db } = this.database;
    const { role } = await guarded(() =>
      managerOf(db, auth.userId, businessId),
    );
    const isOwner = role === 'owner';
    const now = new Date();
    const business = await businessForPro(db, businessId);
    const [state, usage, renew, cardRenewOn, live, open] = await Promise.all([
      businessProState(db, businessId, now),
      businessUsage(db, businessId, now),
      businessAutoRenewState(db, businessId),
      this.switches.on('pro_auto_renew'),
      this.switches.on('live_payments'),
      this.billingOpenBesidesHold(business.slug),
    ]);
    const renewing = isOwner && cardRenewOn && renew.on;
    return {
      data: {
        plan: state.plan,
        usage,
        current: state.current
          ? {
              startsAt: state.current.startsAt.toISOString(),
              endsAt: state.current.endsAt.toISOString(),
              graceEndsAt: state.current.graceEndsAt.toISOString(),
              paidBy: state.current.paidBy as ProPaidByName,
            }
          : null,
        next: state.next
          ? {
              startsAt: state.next.startsAt.toISOString(),
              endsAt: state.next.endsAt.toISOString(),
            }
          : null,
        openPurchase:
          isOwner && state.openPurchase
            ? {
                ...this.wire(state.openPurchase),
                startsAutoRenew: state.openPurchase.startsAutoRenew,
              }
            : null,
        paymentUnderReview: isOwner && state.paymentUnderReview,
        price:
          isOwner && state.price
            ? {
                amountMinor: String(state.price.amountMinor),
                ...oldPriceOf(state.price),
                currency: 'NGN',
                interval: 'month',
              }
            : null,
        // Paying from the business's balance waits on the partner's answer (ruling R9), so neither
        // it nor the balance is ever offered here yet.
        methods: isOwner ? ['card'] : [],
        balanceMinor: null,
        billingOn: live && open,
        canBuy: isOwner && business.verified,
        autoRenew: {
          available: {
            // One card at a time: another owner's is turned off before this one's can be saved.
            card:
              isOwner &&
              cardRenewOn &&
              (!renew.on || renew.setBy === auth.userId),
            balance: false,
          },
          on: renewing,
          refused: renewing && state.renewalRefused,
          source: renewing ? renew.source : null,
        },
        lapsedAt: state.lapsedAt?.toISOString() ?? null,
        ownerName: isOwner ? null : business.ownerName,
      },
    };
  }

  @Post('purchases')
  @HttpCode(201)
  async buy(
    @CurrentUser() auth: AuthContext,
    @Param('id') businessId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body(new ZodValidationPipe(proPurchaseRequestSchema))
    body: ProPurchaseRequest,
  ): Promise<ApiDataResponse<ProPurchase>> {
    const { db } = this.database;
    const key = idempotencyKeyPipe.transform(idempotencyKey, {
      type: 'custom',
      data: 'idempotency-key',
    });
    await this.owner(auth, businessId);
    const { slug } = await businessForPro(db, businessId);
    if (!(await this.billingOpenBesidesHold(slug)))
      throw new CodedHttpException(404, 'PRO_BILLING_OFF');
    // Not built: as if the way to pay didn't exist (ruling R9).
    if (body.method === 'balance')
      throw new CodedHttpException(400, 'VALIDATION_FAILED');
    if (body.autoRenew && !(await this.switches.on('pro_auto_renew')))
      throw new CodedHttpException(400, 'VALIDATION_FAILED');
    const back = `${this.webOrigin}${businessPlanPath(businessId)}`;
    // The live payments hold: a retry by its key still gets the purchase it opened; anything new is
    // refused as billing off, and the partner is never asked.
    const held = !(await this.switches.on('live_payments'));
    const bought = await buyBusinessPro(db, {
      businessId,
      userId: auth.userId,
      expectedAmountMinor: BigInt(body.expectedAmountMinor),
      idempotencyKey: key,
      provider: this.checkout.provider,
      providerName: this.checkout.name,
      successUrl: back,
      cancelUrl: back,
      ...(body.autoRenew ? { autoRenew: this.checkout.money } : {}),
      ...(held ? { held: true } : {}),
      now: new Date(),
    }).catch(heldAsBillingOff);
    return { data: this.wire(bought) };
  }

  @Get('purchases/:purchaseId')
  @Header('Cache-Control', 'private, no-store')
  async purchase(
    @CurrentUser() auth: AuthContext,
    @Param('id') businessId: string,
    @Param('purchaseId') purchaseId: string,
  ): Promise<ApiDataResponse<ProPurchase>> {
    await this.owner(auth, businessId);
    const found = UUID.test(purchaseId)
      ? await businessProPurchase(this.database.db, { businessId, purchaseId })
      : null;
    if (!found) throw new CodedHttpException(404, 'NOT_FOUND');
    return { data: this.wire(found) };
  }

  /** "Turn off auto-renew", for any owner: allowed even with the auto-renew switch off. */
  @Post('auto-renew/off')
  @HttpCode(200)
  async autoRenewOff(
    @CurrentUser() auth: AuthContext,
    @Param('id') businessId: string,
  ): Promise<ApiDataResponse<BusinessProAutoRenew>> {
    await this.owner(auth, businessId);
    return {
      data: await turnOffBusinessAutoRenew(this.database.db, {
        businessId,
        now: new Date(),
      }),
    };
  }
}
