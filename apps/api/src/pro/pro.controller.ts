import {
  Body,
  Controller,
  Get,
  Header,
  Headers,
  HttpCode,
  Inject,
  Optional,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  myProPurchaseRequestSchema,
  PRO_STORE_PRODUCTS,
  storePurchaseRequestSchema,
  type ApiDataResponse,
  type MyPro,
  type ProAutoRenew,
  type ProPurchase,
  type MyProPurchaseRequest,
  type FeatureSwitch,
  type StorePurchaseRequest,
  type StorePurchaseResult,
} from '@tipme/contracts';
import {
  buyProByCheckout,
  buyProFromBalance,
  linkStorePurchase,
  prepareProAutoRenew,
  proAutoRenewState,
  turnOffProAutoRenew,
  type MailSealing,
  myProfileId,
  myProPurchase,
  myProState,
  proSavings,
  proWorth,
  ownerProviderSet,
  providerRoleIn,
  pageHandleLower,
  type PayoutProviderSet,
  type ProPurchaseView,
  featureOn,
  guarded,
} from '@tipme/database';
import type { Logger } from '@tipme/observability';
import { StoreUnavailableError, type StoreReaders } from '@tipme/payments';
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
import { LIVE_PUBLISHER, type PublishLive } from '../live/live-publisher.js';
import { ProfileRevalidator } from '../profiles/revalidate.js';
import { oldPriceOf } from '../profiles/pro-price.controller.js';
import { LOGGER } from '../tokens.js';
import {
  proBillingOpen,
  proBillingOpenBesidesHold,
  proStoreSalesOpen,
} from './pro-open.js';
import { PRO_CHECKOUT_TOKEN, type ProCheckout } from './pro-provider.js';
import { savingsOrNull, worthOrNull } from './pro-savings-wire.js';
import { STORE_READERS_TOKEN, testPurchasesCountFor } from './store-readers.js';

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
    @Inject(STORE_READERS_TOKEN) private readonly stores: StoreReaders,
    @Inject(ProfileRevalidator)
    private readonly revalidator: ProfileRevalidator,
    @Optional()
    @Inject(LIVE_PUBLISHER)
    private readonly publishLive: PublishLive = async () => undefined,
  ) {
    this.webOrigin = new URL(config.WEB_ORIGIN).origin;
  }

  /**
   * Whether this copy lets this page buy: the switch, and live money's own gates. The live payments
   * hold (spec 2026-12-14) closes it for every copy and every way to pay, card and balance alike.
   */
  private billingOpenFor(handle: string | null): Promise<boolean> {
    return proBillingOpen(this.billing(), handle);
  }

  /** The same without the hold: buying checks the hold after its replay, so a retry still answers. */
  private billingOpenBesidesHold(handle: string | null): Promise<boolean> {
    return proBillingOpenBesidesHold(this.billing(), handle);
  }

  private billing() {
    return {
      db: this.database.db,
      config: this.config,
      live: this.checkout.live,
    };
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
    const [fromBalance, autoRenew, billingOn, savings, storesOn, worth] =
      await Promise.all([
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
        proStoreSalesOpen(this.database.db, this.stores),
        state.plan === 'free' && state.price
          ? this.worthOf(profileId, state.price.amountMinor)
          : null,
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
        store: state.store && {
          ...state.store,
          paidUntil: state.store.paidUntil.toISOString(),
        },
        storeSales: storesOn
          ? {
              account: profileId,
              products: {
                apple: this.stores.apple && PRO_STORE_PRODUCTS.apple,
                google: this.stores.google && PRO_STORE_PRODUCTS.google,
              },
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
        worth,
      },
    };
  }

  /** Whether Pro is worth it for them, while suggestions are on. */
  private async worthOf(profileId: string, priceMinor: bigint) {
    if (!(await this.switchOn('pro_suggestions'))) return null;
    return worthOrNull(
      proWorth(this.database.db, { profileId, priceMinor, now: new Date() }),
      this.logger,
    );
  }

  /**
   * Something the phone's store says was bought (ADR-0019). The server asks the store, and only its
   * answer starts Pro. Taken whatever the switches say: the store has already charged for it.
   */
  @Post('store-purchases')
  @HttpCode(200)
  async storePurchase(
    @CurrentUser() auth: AuthContext,
    @Body(new ZodValidationPipe(storePurchaseRequestSchema))
    body: StorePurchaseRequest,
  ): Promise<ApiDataResponse<StorePurchaseResult>> {
    const reader = this.stores[body.store];
    if (!reader) throw new CodedHttpException(404, 'STORE_SALES_OFF');
    await this.limits.consumeForPerson('store_purchase', auth.userId);
    const profileId = await myProfileId(this.database.db, auth.userId);
    const result = await linkStorePurchase(this.database.db, {
      profileId,
      purchase: body.purchase,
      reader,
      sandbox: testPurchasesCountFor(
        this.config,
        await this.handleOf(profileId),
      ),
      now: new Date(),
    }).catch((error: unknown) => {
      if (error instanceof StoreUnavailableError) {
        this.logger.warn({
          event: 'store.unavailable',
          store: error.store,
          reason: error.message,
        });
        throw new CodedHttpException(503, 'STORE_UNAVAILABLE');
      }
      throw error;
    });
    if (!result.confirmed)
      this.logger.warn({ event: 'store.confirm_failed', store: body.store });
    for (const change of result.changes) {
      this.revalidator.revalidate(change.handleLower);
      void this.publishLive({
        to: { profile: change.profileId },
        type: 'profile.changed',
      });
    }
    const { plan } = await myProState(this.database.db, profileId);
    return { data: { plan } };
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
