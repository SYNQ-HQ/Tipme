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
  myProPurchaseRequestSchema,
  type ApiDataResponse,
  type MyPro,
  type ProAutoRenew,
  type ProPurchase,
  type MyProPurchaseRequest,
  type FeatureSwitch,
} from '@tipme/contracts';
import {
  buyProByCheckout,
  buyProFromBalance,
  prepareProAutoRenew,
  proAutoRenewState,
  turnOffProAutoRenew,
  type MailSealing,
  myProfileId,
  myProPurchase,
  myProState,
  proSavings,
  ownerProviderSet,
  providerRoleIn,
  pageHandleLower,
  type PayoutProviderSet,
  type ProPurchaseView,
  featureOn,
  guarded,
} from '@tipme/database';
import type { Logger } from '@tipme/observability';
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
import { heldAsBillingOff } from './held.js';
import { ZodValidationPipe } from '../http/zod-validation.pipe.js';
import { RateLimitGuard } from '../checkout/rate-limit.guard.js';
import { PAYOUT_PROVIDERS_TOKEN } from '../checkout/payment-provider.provider.js';
import { DatabaseProvider } from '../infra/database.js';
import { MAIL_SEALING } from '../mail/mail-providers.provider.js';
import { oldPriceOf } from '../profiles/pro-price.controller.js';
import { LOGGER } from '../tokens.js';
import { PRO_CHECKOUT_TOKEN, type ProCheckout } from './pro-provider.js';
import { savingsOrNull } from './pro-savings-wire.js';

const idempotencyKeyPipe = new ZodValidationPipe(z.uuid());
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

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
 * Paid Pro for the signed-in recipient (ADR-0015). The price and every status come from the
 * server; Pro comes only from the payment partner's confirmed payment, read back, never from the
 * page a payer returns to. Users only ever see "our payment partner".
 */
@Controller('v1/me/pro')
@UseGuards(SessionGuard, CsrfGuard)
export class ProController {
  private readonly webOrigin: string;

  constructor(
    @Inject(API_CONFIG) private readonly config: ApiConfig,
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
    @Inject(PRO_CHECKOUT_TOKEN) private readonly checkout: ProCheckout,
    @Inject(MAIL_SEALING) private readonly sealing: MailSealing,
    @Inject(PAYOUT_PROVIDERS_TOKEN)
    private readonly payoutProviders: PayoutProviderSet,
    @Inject(RateLimitGuard) private readonly limits: RateLimitGuard,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {
    this.webOrigin = new URL(config.WEB_ORIGIN).origin;
  }

  /**
   * Whether this copy lets this page buy: the switch, and live money's own gates. The live payments
   * hold (spec 2026-12-14) closes it for every copy and every way to pay, card and balance alike.
   */
  private async billingOpenFor(handle: string | null): Promise<boolean> {
    return (
      (await this.switchOn('live_payments')) &&
      (await this.billingOpenBesidesHold(handle))
    );
  }

  /** The same without the hold: buying checks the hold after its replay, so a retry still answers. */
  private async billingOpenBesidesHold(
    handle: string | null,
  ): Promise<boolean> {
    if (!(await this.switchOn('pro_billing'))) return false;
    if (!this.checkout.live) return true;
    return handle !== null && liveCheckoutOpenFor(this.config, handle);
  }

  private switchOn(key: FeatureSwitch): Promise<boolean> {
    return featureOn(this.database.db, key);
  }

  /** The pretend partner's page lives in the web app; a real one is the partner's own URL. */
  private absolute(purchase: ProPurchase): ProPurchase {
    return purchase.checkoutUrl?.startsWith('/')
      ? { ...purchase, checkoutUrl: `${this.webOrigin}${purchase.checkoutUrl}` }
      : purchase;
  }

  @Get()
  @Header('Cache-Control', 'private, no-store')
  async mine(
    @CurrentUser() auth: AuthContext,
  ): Promise<ApiDataResponse<MyPro>> {
    const profileId = await myProfileId(this.database.db, auth.userId);
    const state = await myProState(this.database.db, profileId);
    const handle = await this.handleOf(profileId);
    const [fromBalance, autoRenew, billingOn, savings] = await Promise.all([
      this.switchOn('pro_pay_from_balance'),
      this.switchOn('pro_auto_renew'),
      this.billingOpenFor(handle),
      // What Pro kept, or would have kept, in the last 12 weeks (owner, 13 Dec 2026), on the plan
      // read above, so the words and the number agree. A failed read is null, never a failed page.
      savingsOrNull(
        proSavings(this.database.db, {
          profileId,
          basis: state.plan,
          now: new Date(),
        }),
        this.logger,
      ),
    ]);
    return {
      data: {
        plan: state.plan,
        source: state.staffPro ? 'staff' : state.current ? 'paid' : null,
        current: state.current
          ? {
              startsAt: state.current.startsAt.toISOString(),
              endsAt: state.current.endsAt.toISOString(),
              graceEndsAt: state.current.graceEndsAt.toISOString(),
              paidBy: state.current.paidBy as NonNullable<
                MyPro['current']
              >['paidBy'],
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
        price: state.price
          ? {
              amountMinor: String(state.price.amountMinor),
              ...oldPriceOf(state.price),
              currency: 'NGN',
              interval: 'month',
            }
          : null,
        // Paying from the TipMe balance waits on the partner's answer (plan Task 8; ruling 8).
        methods: fromBalance ? ['card', 'balance'] : ['card'],
        billingOn,
        autoRenew: {
          available: autoRenew,
          on:
            autoRenew &&
            (await proAutoRenewState(this.database.db, profileId)).on,
          refused: autoRenew && state.renewalRefused,
        },
        // Nothing counted, or the read failed: nothing said, never a made-up number.
        savings,
      },
    };
  }

  /** "Turn off auto-renew" (plan Task 10): always allowed, even with the switch off. */
  @Post('auto-renew/off')
  @HttpCode(200)
  async autoRenewOff(
    @CurrentUser() auth: AuthContext,
  ): Promise<ApiDataResponse<ProAutoRenew>> {
    const profileId = await myProfileId(this.database.db, auth.userId);
    const state = await turnOffProAutoRenew(this.database.db, {
      profileId,
      now: new Date(),
    });
    return { data: { on: state.on } };
  }

  @Post('purchases')
  @HttpCode(201)
  async buy(
    @CurrentUser() auth: AuthContext,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body(new ZodValidationPipe(myProPurchaseRequestSchema))
    body: MyProPurchaseRequest,
  ): Promise<ApiDataResponse<ProPurchase>> {
    const key = idempotencyKeyPipe.transform(idempotencyKey, {
      type: 'custom',
      data: 'idempotency-key',
    });
    const profileId = await myProfileId(this.database.db, auth.userId);
    if (!(await this.billingOpenBesidesHold(await this.handleOf(profileId))))
      throw new CodedHttpException(404, 'PRO_BILLING_OFF');
    // The live payments hold: a retry by its key still gets the purchase it opened (so a checkout
    // already started can finish); anything new is refused as billing off, the partner never asked.
    const held = !(await this.switchOn('live_payments'));
    const expectedAmountMinor = BigInt(body.expectedAmountMinor);
    if (body.method === 'balance') {
      // Off: as if the way to pay didn't exist (ruling 8).
      if (!(await this.switchOn('pro_pay_from_balance')) || body.autoRenew)
        throw new CodedHttpException(400, 'VALIDATION_FAILED');
      if (body.pin !== undefined)
        await this.limits.consumeForPerson('withdrawal_pin', auth.userId);
      // Every provider that may hold this person's money, in drain order; exactly one pays (§8).
      const reach = await guarded(() =>
        ownerProviderSet(this.database.db, { profileId }, this.payoutProviders),
      );
      const bought = await buyProFromBalance(this.database.db, {
        profileId,
        expectedAmountMinor,
        idempotencyKey: key,
        // Each with its role, by comparing the adapter with the active one (as a withdrawal does).
        providers: reach.providers.map((reader) => ({
          reader,
          role: providerRoleIn(reach, reader, this.payoutProviders.active),
        })),
        sealing: this.sealing,
        pin: {
          entered: body.pin,
          secret: this.config.AUTH_CODE_SECRET,
          sealing: this.sealing,
        },
        ...(held ? { held: true } : {}),
        now: new Date(),
      }).catch(heldAsBillingOff);
      return { data: wire(bought) };
    }
    if (body.autoRenew && !(await this.switchOn('pro_auto_renew')))
      throw new CodedHttpException(400, 'VALIDATION_FAILED');
    const settings = `${this.webOrigin}/dashboard/settings#plan`;
    // Held, no partner customer is made: only a replay can answer, and it needs none.
    const customerReference =
      body.autoRenew && !held
        ? await prepareProAutoRenew(this.database.db, {
            profileId,
            provider: this.checkout.money,
            providerName: this.checkout.name,
          })
        : null;
    const bought = await buyProByCheckout(this.database.db, {
      profileId,
      expectedAmountMinor,
      idempotencyKey: key,
      provider: this.checkout.provider,
      providerName: this.checkout.name,
      successUrl: settings,
      cancelUrl: settings,
      ...(customerReference ? { saveCard: { customerReference } } : {}),
      ...(held ? { held: true } : {}),
      now: new Date(),
    }).catch(heldAsBillingOff);
    return { data: this.absolute(wire(bought)) };
  }

  @Get('purchases/:purchaseId')
  @Header('Cache-Control', 'private, no-store')
  async purchase(
    @CurrentUser() auth: AuthContext,
    @Param('purchaseId') purchaseId: string,
  ): Promise<ApiDataResponse<ProPurchase>> {
    if (!UUID.test(purchaseId)) throw new CodedHttpException(404, 'NOT_FOUND');
    const profileId = await myProfileId(this.database.db, auth.userId);
    const found = await myProPurchase(this.database.db, {
      profileId,
      purchaseId,
    });
    if (!found) throw new CodedHttpException(404, 'NOT_FOUND');
    return { data: this.absolute(wire(found)) };
  }

  private handleOf(profileId: string): Promise<string | null> {
    return pageHandleLower(this.database.db, profileId);
  }
}
