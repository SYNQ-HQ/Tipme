import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import type {
  TipIntentCreated,
  TipIntentRequest,
  DollarTipQuoteRequest,
  TipPaymentOpened,
  TipPaymentRequest,
  TipPaymentView,
  TipQuote,
  TipQuoteRequest,
} from '@tipme/contracts';
import { checkoutMethodsFor } from '@tipme/domain';
import {
  businessFreeLimitsOn,
  apiCheckoutReturnOf,
  cardCostAt,
  claimAttemptStart,
  createPaymentIntent,
  createQuote,
  dollarChargeView,
  pageHandleOf,
  quoteHandleOf,
  findAttemptStart,
  findQuoteCharge,
  findTipPayment,
  getReadyPaymentAccount,
  markAttemptStartFailed,
  markAttemptUnknown,
  markAttemptInitiated,
  OperationError,
  featureOn,
  previewCollectionMode,
  quotablePageOf,
  screenCollectionMode,
  tipFeeBpsNow,
  tipStatusView,
  guarded,
  type DollarQuote,
  type QuoteApp,
} from '@tipme/database';
import {
  BachsApiError,
  BachsRequestNotSentError,
  PlatformCheckoutUnavailableError,
  UncertainProviderOutcomeError,
  isLiveProvider,
  liveCheckoutOpenFor,
  recordedProviderName,
  type BachsProvider,
  type CheckoutSession,
  type CollectCheckoutInput,
  type DollarCheckoutInput,
  type MockProvider,
  type PaymentProvider,
} from '@tipme/payments';
import type { Logger } from '@tipme/observability';
import { API_CONFIG, type ApiConfig } from '../config.js';
import { CodedHttpException } from '../http/coded.exception.js';
import { DatabaseProvider } from '../infra/database.js';
import { LOGGER } from '../tokens.js';
import {
  BACHS_PROVIDER_TOKEN,
  CHECKOUT_PROVIDER_TOKEN,
  PAYMENT_PROVIDER_TOKEN,
  type CheckoutPaymentProvider,
} from './payment-provider.provider.js';
import { intentAddressKey } from './address-key.js';
import { quoteRouting } from './collection-mode.js';
import { DollarRates, dollarTipsOpen } from './dollar-tips.js';
import { createStatusToken } from './status-token.js';

/** Guest checkout through the PR-005 operations; prices and fees only ever come from the server. */
/**
 * Whether a failed Bachs checkout start is a definite refusal (nothing was created, so the
 * attempt can fail) or ambiguous (the checkout may exist, so it stays UNKNOWN and is never
 * retried). Only allowlisted fields go into diagnostics: never messages, bodies or PII.
 */
export function classifyBachsStartError(error: unknown): {
  outcome: 'failed' | 'unknown';
  diagnostic: Record<string, string | number>;
} {
  // Refused before it was sent: Bachs never saw it, so nothing can have started.
  if (error instanceof BachsRequestNotSentError)
    return { outcome: 'failed', diagnostic: { error: error.name } };
  // You collect: TipMe's own account definitely refused the checkout (not activated); none exists.
  if (error instanceof PlatformCheckoutUnavailableError)
    return {
      outcome: 'failed',
      diagnostic: {
        error: error.name,
        ...(error.providerCode ? { provider_code: error.providerCode } : {}),
      },
    };
  // A 4xx is a refusal; 408 (timeout) and 409 (conflict) may hide an accepted request.
  if (
    error instanceof BachsApiError &&
    error.statusCode >= 400 &&
    error.statusCode < 500 &&
    error.statusCode !== 408 &&
    error.statusCode !== 409
  ) {
    return {
      outcome: 'failed',
      diagnostic: {
        error: error.name,
        provider_http_status: error.statusCode,
        ...(error.providerCode ? { provider_code: error.providerCode } : {}),
      },
    };
  }
  const cause =
    error instanceof UncertainProviderOutcomeError
      ? error.diagnostic
      : undefined;
  return {
    outcome: 'unknown',
    diagnostic: {
      error: error instanceof Error ? error.name : typeof error,
      ...(cause
        ? {
            reason: cause.cause,
            ...(cause.httpStatus === undefined
              ? {}
              : { provider_http_status: cause.httpStatus }),
            ...(cause.providerCode
              ? { provider_code: cause.providerCode }
              : {}),
          }
        : {}),
    },
  };
}

type CheckoutUi = TipPaymentRequest['ui'];

/** A payment that passed every check made before a provider is asked: `begin` asks it. */
interface OpeningPlan {
  provider: 'bachs' | 'mock';
  collect: boolean;
  /** Charged in dollars (ADR-0018): only ever on TipMe's own page. */
  dollars: boolean;
  quoteExpiresAt: Date;
  /** A direct start's account, re-checked by the claim under the page's profile lock. */
  recipientAccountReference?: string;
  begin(ui: CheckoutUi): Promise<{
    providerReference: string;
    checkoutUrl?: string | null;
    clientSecret?: string;
    expiresAt?: Date;
  }>;
}

@Injectable()
export class CheckoutService {
  private readonly webOrigin: string;
  private readonly dollarRates: DollarRates;

  constructor(
    @Inject(API_CONFIG) private readonly config: ApiConfig,
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
    @Inject(CHECKOUT_PROVIDER_TOKEN)
    private readonly defaultProvider: CheckoutPaymentProvider,
    @Inject(PAYMENT_PROVIDER_TOKEN) private readonly mockProvider: MockProvider,
    @Inject(BACHS_PROVIDER_TOKEN)
    private readonly bachsProvider: BachsProvider | null,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {
    this.webOrigin = new URL(config.WEB_ORIGIN).origin;
    this.dollarRates = new DollarRates(
      database.db,
      defaultProvider.name === 'mock' ? mockProvider : bachsProvider,
      quoteRouting(defaultProvider.name, bachsProvider?.environment),
      logger,
    );
  }

  /**
   * A production copy may run Bachs live with checkout closed (switched off), or open only to named
   * pages (LIVE_CHECKOUT_HANDLES). Closed, quotes and new tips are refused before any database write or
   * provider call. Webhooks and status checks for earlier activity are unaffected. mock and
   * bachs-sandbox never close for this reason. Unknown pages get the same answer as closed ones.
   * The live payments hold (the `live_payments` switch, spec 2026-12-14) closes every copy, test
   * providers included, with the same answer; on, it changes nothing here. The config gate refuses
   * before anything, a retry by key included (as always); the hold only after the replay, so a tip
   * already started (its idempotency key) still gets its tip and checkout link back and can finish.
   */
  private async closedNow(
    currentHandle: () => Promise<string | null>,
  ): Promise<boolean> {
    return (
      !(await featureOn(this.database.db, 'live_payments')) ||
      (await this.closedByConfig(currentHandle))
    );
  }

  /** The config gate alone (PAYMENTS_LIVE_ENABLED, LIVE_CHECKOUT_HANDLES), without the hold. */
  private async closedByConfig(
    currentHandle: () => Promise<string | null>,
  ): Promise<boolean> {
    const { PAYMENT_PROVIDER, PAYMENTS_LIVE_ENABLED, LIVE_CHECKOUT_HANDLES } =
      this.config;
    if (!isLiveProvider(PAYMENT_PROVIDER)) return false;
    if (PAYMENTS_LIVE_ENABLED && LIVE_CHECKOUT_HANDLES === '*') return false;
    const handle = PAYMENTS_LIVE_ENABLED ? await currentHandle() : null;
    return !handle || !liveCheckoutOpenFor(this.config, handle);
  }

  /**
   * `options.app` (public API step 9) is the hosted checkout's own: an OAuth app's checkout, whose
   * fee the quote prices on top of the tip. Never from a request body.
   */
  async quote(
    request: TipQuoteRequest,
    options: { app?: QuoteApp } = {},
  ): Promise<TipQuote> {
    if (
      await this.closedNow(async () =>
        pageHandleOf(this.database.db, request.handle),
      )
    )
      throw new CodedHttpException(409, 'TIPPING_NOT_OPEN');
    const dollars =
      request.chargeCurrency === 'USD'
        ? await this.dollarQuote(request, options.app)
        : null;
    const businessMemberId =
      request.chargeCurrency === 'USD' ? undefined : request.businessMemberId;
    const sharesOn = businessMemberId ? await this.sharesOn() : false;
    // You collect (R7): read once per quote. On, an undecided recipient is decided against this
    // copy's partner accounts; off, the quote takes their mode as it stands.
    const youCollectOn = await featureOn(this.database.db, 'you_collect');
    const result = await createQuote(this.database.db, {
      handle: request.handle,
      ...(dollars ? { dollars } : { tipMinor: BigInt(request.amountMinor) }),
      currency: 'NGN',
      // Fee waivers (W6): this adapter's reserve readings can pause tip waivers.
      activeProvider: this.config.PAYMENT_PROVIDER,
      ...(sharesOn && businessMemberId
        ? { businessMemberId, sharesOn: true }
        : {}),
      // The same inputs every screen's preview uses (collection-mode.ts), so they never disagree.
      ...(youCollectOn
        ? {
            youCollectOn: true,
            ...quoteRouting(
              this.defaultProvider.name,
              this.bachsProvider?.environment,
            ),
          }
        : { youCollectOn: false }),
      ...(options.app ? { app: options.app } : {}),
    });
    const { breakdown } = result;
    const appFeeMinor = result.appFee?.feeMinor ?? 0n;
    return {
      quoteId: result.quoteId,
      handle: result.handle,
      displayName: result.displayName,
      currency: result.currency,
      tipMinor: breakdown.tipMinor.toString(),
      platformFeeMinor: breakdown.platformFeeMinor.toString(),
      providerFeeMinor: breakdown.providerFeeMinor.toString(),
      recipientNetMinor: breakdown.recipientNetMinor.toString(),
      payerTotalMinor: (breakdown.payerTotalMinor + appFeeMinor).toString(),
      expiresAt: result.expiresAt.toISOString(),
      feePolicyVersion: result.feePolicyVersion,
      feeFree: result.feeFree,
      ...(result.share
        ? {
            share: {
              businessPercent: result.share.businessBps / 100,
              personKeepsPercent: 100 - result.share.businessBps / 100,
              businessName: result.share.businessName,
            },
          }
        : {}),
      ...(result.collectionMode === 'collect'
        ? { collectedByTipMe: true as const }
        : {}),
      ...(result.appFee
        ? {
            appFee: {
              appName: result.appFee.appName,
              feeMinor: result.appFee.feeMinor.toString(),
            },
          }
        : {}),
      ...(result.charge ? { charge: dollarChargeView(result.charge) } : {}),
    };
  }

  /**
   * What a tip from abroad is priced with (ADR-0018): the settings in force and the partner's rate now.
   * Every check that needs no rate comes first, so a page that takes no dollars never costs a request
   * to the partner. A developer app's checkout takes none.
   */
  private async dollarQuote(
    request: DollarTipQuoteRequest,
    app: QuoteApp | undefined,
  ): Promise<DollarQuote> {
    const { db } = this.database;
    const settings = app ? null : await dollarTipsOpen(db, this.config);
    if (!settings) throw new CodedHttpException(409, 'DOLLAR_TIPS_CLOSED');
    const profileId = await quotablePageOf(db, request.handle);
    if (!profileId) throw new OperationError('PROFILE_NOT_FOUND');
    if (!(await this.paysOnOwnPage(profileId)))
      throw new CodedHttpException(409, 'DOLLAR_TIPS_CLOSED');
    const tipMinor = BigInt(request.amountMinor);
    if (tipMinor < settings.minMinor)
      throw new OperationError('AMOUNT_OUT_OF_RANGE');
    const reading = await this.dollarRates.now(settings);
    if (!reading) throw new CodedHttpException(409, 'DOLLAR_TIPS_CLOSED');
    return { tipMinor, settings, reading };
  }

  /** Business release 2: shares need both switches; off, nothing about a share is read or fixed. */
  private async sharesOn(): Promise<boolean> {
    const { db } = this.database;
    const [business, shares] = await Promise.all([
      featureOn(db, 'business'),
      featureOn(db, 'business_shares'),
    ]);
    return business && shares;
  }

  /** Creates or replays an intent, keeping external writes tied to one durable attempt claim. */
  async createIntent(
    request: TipIntentRequest,
    idempotencyKey: string,
    /** The supporter's address, as the rate limit sees it; stored only as a keyed hash. */
    ip?: string,
    /** Absent when the browser asked not to be measured (see visitor.ts). */
    visitor?: { device: 'mobile' | 'desktop' },
  ): Promise<TipIntentCreated> {
    // The config gate first, as always: a closed copy or page answers nothing, a replay included.
    if (
      await this.closedByConfig(() =>
        quoteHandleOf(this.database.db, request.quoteId),
      )
    )
      throw new CodedHttpException(409, 'TIPPING_NOT_OPEN');
    // The hold: only a replay by this key answers.
    const closed = !(await featureOn(this.database.db, 'live_payments'));
    const { db } = this.database;
    const [
      recognitionOn,
      businessOn,
      sharesOn,
      freeLimitsOn,
      measureOn,
      dollars,
    ] = await Promise.all([
      featureOn(db, 'supporter_recognition'),
      featureOn(db, 'business'),
      featureOn(db, 'business_shares'),
      // Business Free's limits: unreadable, they are off and the tip goes ahead.
      businessFreeLimitsOn(db),
      // A measurement never fails a tip: a switch that can't be read records nothing.
      request.measure && visitor
        ? featureOn(db, 'analytics').catch(() => false)
        : false,
      dollarTipsOpen(db, this.config),
    ]);
    // Keyed with the receipt-token secret under its own label (see intentAddressKey).
    const addressKey = intentAddressKey(this.config.STATUS_TOKEN_SECRET, ip);
    const intent = await createPaymentIntent(db, {
      quoteId: request.quoteId,
      idempotencyKey,
      // Closed: only a replay by this key answers; nothing new is written.
      held: closed,
      dollarsOpen: dollars !== null,
      message: request.message,
      payerDisplayLabel: request.payerDisplayLabel,
      purpose: request.purpose,
      celebrationMomentId: request.celebrationMomentId,
      noteMayShow: request.noteMayShow,
      supporterKey: request.supporterKey,
      recognitionOn,
      ...(addressKey ? { addressKey } : {}),
      // Campaign Studio: which campaign link the page was opened from; ignored when not one.
      ...(request.campaign ? { campaign: request.campaign } : {}),
      // The tip link's source tag (public API step 7): kept for the page owner; never refuses.
      ...(request.tag ? { tag: request.tag } : {}),
      // With the business feature off, the label never reaches the database (plan, the flag).
      ...(businessOn && request.businessMemberId
        ? { businessMemberId: request.businessMemberId }
        : {}),
      ...(businessOn && sharesOn ? { sharesOn: true } : {}),
      ...(businessOn && freeLimitsOn ? { freeLimitsOn: true } : {}),
      ...(measureOn && visitor
        ? { measure: { ...request.measure, device: visitor.device } }
        : {}),
    }).catch((error: unknown) => {
      // Closed, every refusal reads the same (an unknown quote too): only a replay gets through.
      if (closed && error instanceof OperationError)
        throw new CodedHttpException(409, 'TIPPING_NOT_OPEN');
      throw error;
    });
    // The event name alone: nothing about the tip, what was sent or the database's error.
    if (intent.measureFailed)
      this.logger.warn({ event: 'checkout.measure_failed' });
    const start = await findAttemptStart(db, intent.attemptId);
    if (!start) throw new OperationError('ATTEMPT_NOT_FOUND');
    // Rows record 'bachs' for either environment; this copy's adapter is the one configured.
    const providerName =
      start.provider ?? recordedProviderName(this.defaultProvider.name);

    if (start.reference) {
      const session = await this.openedAt(providerName, start.reference);
      // Opened for TipMe's own page: it finishes there, whatever the switch says now.
      return this.intentResponse(
        intent.tipId,
        session.ui === 'embedded'
          ? this.payPage(intent.tipId)
          : session.checkoutUrl,
      );
    }
    // A replay with no checkout yet would call the provider: closed, that is new, so it waits.
    if (closed) throw new CodedHttpException(409, 'TIPPING_NOT_OPEN');
    this.refuseStarted(start.status);

    const opening = {
      tipId: intent.tipId,
      attemptId: intent.attemptId,
      quoteId: request.quoteId,
    };
    const plan = await this.planOpening(opening, providerName);
    if (
      plan.dollars ||
      (plan.collect && (await featureOn(db, 'own_checkout')))
    ) {
      // Paid on TipMe's own page, which opens the payment itself (openPayment). A courtesy check:
      // the claim's binds when it opens.
      if (plan.quoteExpiresAt.getTime() <= Date.now())
        throw new OperationError('QUOTE_EXPIRED');
      return this.intentResponse(intent.tipId, this.payPage(intent.tipId));
    }
    const opened = await this.open(opening, plan, 'hosted');
    return this.intentResponse(
      intent.tipId,
      opened.ui === 'embedded'
        ? this.payPage(intent.tipId)
        : opened.checkoutUrl,
    );
  }

  /** Whether a new tip to this page would be paid on TipMe's own page: a preview, writing nothing. */
  async paysOnOwnPage(profileId: string): Promise<boolean> {
    const { db } = this.database;
    return (
      (await featureOn(db, 'own_checkout')) &&
      (await previewCollectionMode(db, {
        profileId,
        switchOn: await featureOn(db, 'you_collect'),
        ...quoteRouting(
          this.defaultProvider.name,
          this.bachsProvider?.environment,
        ),
      })) === 'collect'
    );
  }

  /**
   * TipMe's fee on a tip to this page, for the page to say before paying (`refundFeeBps`): null when
   * TipMe's own payment page will say it in naira, or when no fee is taken.
   */
  async refundFeeBps(profileId: string): Promise<number | null> {
    if (await this.paysOnOwnPage(profileId)) return null;
    return tipFeeBpsNow(this.database.db, {
      profileId,
      activeProvider: this.config.PAYMENT_PROVIDER,
    });
  }

  /** What TipMe's own payment page shows. The caller has checked the receipt token. */
  async payment(tipId: string): Promise<TipPaymentView> {
    const { db } = this.database;
    const [tip, view] = await Promise.all([
      findTipPayment(db, tipId),
      tipStatusView(db, tipId, new Date()),
    ]);
    if (!tip || !view) throw new NotFoundException();
    const [quote, start, back] = await Promise.all([
      findQuoteCharge(db, tip.quoteId),
      findAttemptStart(db, tip.attemptId),
      apiCheckoutReturnOf(db, tipId),
    ]);
    if (!quote || !start) throw new NotFoundException();
    const provider =
      start.provider ?? recordedProviderName(this.defaultProvider.name);
    let payment: TipPaymentView['payment'] = {
      open: false,
      ui: null,
      expiresAt: null,
    };
    if (tip.payable && start.reference)
      payment = await this.openedAt(provider, start.reference).then(
        ({ ui, open, expiresAt }) => ({
          open,
          ui,
          expiresAt: expiresAt?.toISOString() ?? null,
        }),
        (error: unknown) => {
          // The page still shows the tip; what is open is then only what TipMe itself recorded.
          this.logger.warn({
            event: 'payment.read_failed',
            provider,
            attempt_id: tip.attemptId,
            error: error instanceof Error ? error.name : typeof error,
          });
          return { open: true, ui: null, expiresAt: null };
        },
      );
    // TipMe's whole fee on the tip: what a refund gives back is the rest (tipRefundParts).
    const refundFeeMinor = quote.platformFeeMinor + quote.providerFeeMinor;
    return {
      state: view.state,
      recipient: view.recipient,
      currency: view.currency,
      amountMinor: view.amountMinor,
      ...(view.appFee
        ? {
            appFee: {
              appName: view.appFee.appName,
              feeMinor: view.appFee.feeMinor,
            },
          }
        : {}),
      totalMinor: quote.payerTotalMinor.toString(),
      ...(view.charge ? { charge: view.charge } : {}),
      // In naira, so never said about a card charged in dollars.
      ...(refundFeeMinor > 0n && !quote.charge
        ? { refundFeeMinor: refundFeeMinor.toString() }
        : {}),
      supporterLabel: tip.supporterLabel,
      methods: await this.methodsOf(quote),
      ...(back ? { returnHost: back.host, returnUrl: back.url } : {}),
      now: new Date().toISOString(),
      payment,
      scriptUrl:
        (provider === 'bachs'
          ? this.bachsProvider?.checkoutScriptUrl
          : this.mockProvider.checkoutScriptUrl) ?? null,
    };
  }

  /**
   * Opens a tip's payment for the page asking, or returns the one already open: the first `ui` wins,
   * since a payment can't change page. The caller has checked the receipt token. Refused like a new
   * start (createIntent), and also when the recipient's page stopped taking tips since the tip was
   * made. Only a tip TipMe collects opens on TipMe's page, and only while `own_checkout` is on.
   */
  async openPayment(tipId: string, ui: CheckoutUi): Promise<TipPaymentOpened> {
    const { db } = this.database;
    const tip = await findTipPayment(db, tipId);
    if (!tip) throw new NotFoundException();
    if (await this.closedByConfig(() => quoteHandleOf(db, tip.quoteId)))
      throw new CodedHttpException(409, 'TIPPING_NOT_OPEN');
    if (!tip.payable) throw new OperationError('TIP_NOT_PAYABLE');
    const start = await findAttemptStart(db, tip.attemptId);
    if (!start) throw new OperationError('ATTEMPT_NOT_FOUND');
    const providerName =
      start.provider ?? recordedProviderName(this.defaultProvider.name);
    if (start.reference) return this.openAnswer(providerName, start.reference);
    // The hold: a payment already open answers above; opening one now would be new money in.
    if (!(await featureOn(db, 'live_payments')))
      throw new CodedHttpException(409, 'TIPPING_NOT_OPEN');
    this.refuseStarted(start.status);
    if (!tip.pageOpen) throw new CodedHttpException(409, 'PAGE_PAUSED');
    const opening = {
      tipId,
      attemptId: tip.attemptId,
      quoteId: tip.quoteId,
    };
    const plan = await this.planOpening(opening, providerName);
    // Never the partner's page for a tip in dollars. One already made is finished here whatever the
    // switches say now, as its price is fixed.
    if (plan.dollars && ui === 'hosted')
      throw new CodedHttpException(502, 'PAYMENT_START_REJECTED');
    const own =
      plan.dollars || (plan.collect && (await featureOn(db, 'own_checkout')));
    return this.open(opening, plan, own ? ui : 'hosted');
  }

  /** An attempt with no checkout that is past CREATED: its start is unknown, or it is finished. */
  private refuseStarted(status: string): void {
    if (status === 'CREATED') return;
    if (status === 'STARTING' || status === 'UNKNOWN')
      throw new CodedHttpException(503, 'PROVIDER_OUTCOME_UNKNOWN');
    throw new OperationError('TIP_NOT_PAYABLE');
  }

  // Profit guards (Part 2): card only when TipMe's quoted share covers the card cost as it stood
  // when the quote was made, so every start of this attempt sends the same list (the idempotency
  // key does not include it). Bank transfer always. A database error fails the start.
  private async methodsOf(
    quote: NonNullable<Awaited<ReturnType<typeof findQuoteCharge>>>,
  ) {
    // A tip from abroad is paid by card alone.
    if (quote.charge) return ['card' as const];
    return checkoutMethodsFor({
      amountMinor: quote.payerTotalMinor,
      tipmeShareMinor: quote.platformFeeMinor + quote.providerFeeMinor,
      card: await guarded(() => cardCostAt(this.database.db, quote.createdAt)),
    });
  }

  /** Every check made before a provider is asked, for either page; it asks and writes nothing. */
  private async planOpening(
    o: { tipId: string; attemptId: string; quoteId: string },
    providerName: string,
  ): Promise<OpeningPlan> {
    const { db } = this.database;
    const quote = await findQuoteCharge(db, o.quoteId);
    if (!quote) throw new OperationError('QUOTE_NOT_FOUND');
    // Fix round 3 (re-review 2, m1): a direct quote made while You collect was off is not paid once
    // the page's screens say "Tips start soon" (the switch turned on during the sign-ups pause): the
    // same condition the screens and the quote use, on every provider.
    // Routed as this checkout's own quote is.
    if (
      quote.collectionMode !== 'collect' &&
      (await featureOn(db, 'you_collect')) &&
      (
        await screenCollectionMode(db, {
          profileId: quote.profileId,
          switchOn: true,
          ...quoteRouting(
            this.defaultProvider.name,
            this.bachsProvider?.environment,
          ),
        })
      ).startsSoon
    )
      throw new CodedHttpException(409, 'PAGE_PAUSED');
    const paymentMethods = await this.methodsOf(quote);
    if (providerName !== 'bachs' && providerName !== 'mock')
      throw new CodedHttpException(503, 'DEPENDENCY_UNAVAILABLE');
    const receipt = new URL(`/tip/${o.tipId}`, this.webOrigin).toString();
    const urls = {
      successUrl: receipt,
      cancelUrl: receipt,
      idempotencyKey: `tipme-checkout-${o.attemptId}`,
    };
    // The mode fixed on the quote, never the person's mode now (plan, "mode is fixed per tip").
    const collect = quote.collectionMode === 'collect';
    const plan = {
      provider: providerName,
      collect,
      dollars: quote.charge !== null,
      quoteExpiresAt: quote.expiresAt,
    } as const;
    if (providerName === 'bachs' && !this.bachsProvider)
      throw new CodedHttpException(503, 'DEPENDENCY_UNAVAILABLE');

    if (collect) {
      // You collect: on TipMe's own account, so the recipient needs no partner account yet (the
      // pretend provider's is `platform:mock_collect_…`).
      const provider: Pick<PaymentProvider, 'initializeCollectCheckout'> =
        providerName === 'bachs' ? this.bachsProvider! : this.mockProvider;
      if (!provider.initializeCollectCheckout)
        throw new CodedHttpException(503, 'DEPENDENCY_UNAVAILABLE');
      const { charge, currency } = quote;
      if (charge) {
        const input: DollarCheckoutInput = {
          attemptId: o.attemptId,
          amountMinor: charge.totalMinor,
          currency: charge.currency,
          ...urls,
          paymentMethods: ['international_card'],
        };
        return {
          ...plan,
          begin: () =>
            provider.initializeCollectCheckout!({ ...input, ui: 'embedded' }),
        };
      }
      if (currency !== 'NGN') throw new OperationError('TIP_NOT_PAYABLE');
      const input: CollectCheckoutInput = {
        attemptId: o.attemptId,
        amountMinor: quote.payerTotalMinor,
        currency,
        ...urls,
        paymentMethods,
      };
      return {
        ...plan,
        begin: (ui) =>
          ui === 'embedded'
            ? provider.initializeCollectCheckout!({ ...input, ui })
            : provider.initializeCollectCheckout!(input),
      };
    }
    if (providerName === 'mock')
      return {
        ...plan,
        begin: () =>
          this.mockProvider.initializePayment({
            attemptId: o.attemptId,
            amountMinor: quote.payerTotalMinor,
            currency: quote.currency,
            paymentMethods,
          }),
      };
    const bachs = this.bachsProvider!;
    const accountReference = await getReadyPaymentAccount(db, {
      profileId: quote.profileId,
      provider: 'bachs',
      environment: bachs.environment,
    });
    if (!accountReference)
      throw new CodedHttpException(409, 'PAYMENT_ACCOUNT_REQUIRED');
    return {
      ...plan,
      recipientAccountReference: accountReference,
      begin: () =>
        bachs.initializePayment({
          attemptId: o.attemptId,
          amountMinor: quote.payerTotalMinor,
          currency: quote.currency,
          recipientAccountReference: accountReference,
          tipmeShareMinor: quote.platformFeeMinor + quote.providerFeeMinor,
          ...urls,
          paymentMethods,
        }),
    };
  }

  /**
   * The one place a tip's payment is opened, for the tip form and for TipMe's own page: once per
   * attempt, under its claim. Whoever loses the claim gets the payment that won.
   */
  private open(
    o: { attemptId: string },
    plan: OpeningPlan,
    ui: CheckoutUi,
  ): Promise<TipPaymentOpened> {
    return plan.provider === 'bachs'
      ? this.openAtPartner(o.attemptId, plan, ui)
      : this.openPretend(o.attemptId, plan, ui);
  }

  private async openAtPartner(
    attemptId: string,
    plan: OpeningPlan,
    ui: CheckoutUi,
  ): Promise<TipPaymentOpened> {
    const { db } = this.database;
    const { recipientAccountReference } = plan;
    // Logged only for collect and for TipMe's own page, so other starts log exactly as before.
    const mode = {
      ...(plan.collect ? { collection_mode: 'collect' } : {}),
      ...(ui === 'embedded' ? { ui } : {}),
    };

    const claim = await claimAttemptStart(db, {
      attemptId,
      provider: 'bachs',
      ...(recipientAccountReference ? { recipientAccountReference } : {}),
    });
    // Account reset (Task 12): a reset archived the account after it was read. The attempt stays
    // CREATED and nothing reached the provider; answered as if the account had never been read.
    if (claim.outcome === 'account_changed')
      throw new CodedHttpException(409, 'PAYMENT_ACCOUNT_REQUIRED');
    if (claim.outcome !== 'claimed') {
      const current = await findAttemptStart(db, attemptId);
      if (current?.reference)
        return this.openAnswer(current.provider ?? 'bachs', current.reference);
      if (current?.status === 'STARTING' || current?.status === 'UNKNOWN') {
        throw new CodedHttpException(503, 'PROVIDER_OUTCOME_UNKNOWN');
      }
      throw new OperationError('TIP_NOT_PAYABLE');
    }

    // Started once per claimed attempt; an uncertain start stays UNKNOWN and is never retried here.
    let started: Awaited<ReturnType<OpeningPlan['begin']>>;
    try {
      started = await plan.begin(ui);
    } catch (error) {
      const { outcome, diagnostic } = classifyBachsStartError(error);
      if (outcome === 'failed') {
        await markAttemptStartFailed(db, { attemptId, provider: 'bachs' });
        this.logger.warn({
          event: 'payment.start_rejected',
          provider: 'bachs',
          attempt_id: attemptId,
          ...mode,
          ...diagnostic,
        });
        throw new CodedHttpException(502, 'PAYMENT_START_REJECTED');
      }
      await markAttemptUnknown(db, { attemptId, provider: 'bachs' });
      this.logger.warn({
        event: 'payment.start_unknown',
        provider: 'bachs',
        attempt_id: attemptId,
        ...mode,
        ...diagnostic,
      });
      return this.recordedElsewhere(attemptId);
    }

    const outcome = await markAttemptInitiated(db, {
      attemptId,
      provider: 'bachs',
      providerReference: started.providerReference,
    });
    if (outcome !== 'initiated' && outcome !== 'already')
      return this.recordedElsewhere(attemptId);
    if (started.clientSecret)
      return {
        ui: 'embedded',
        clientSecret: started.clientSecret,
        expiresAt: started.expiresAt?.toISOString() ?? null,
      };
    return started.checkoutUrl
      ? { ui: 'hosted', checkoutUrl: started.checkoutUrl }
      : this.openAnswer('bachs', started.providerReference);
  }

  /** After an uncertain start: a signed event may have recorded the checkout meanwhile. */
  private async recordedElsewhere(
    attemptId: string,
  ): Promise<TipPaymentOpened> {
    const current = await findAttemptStart(this.database.db, attemptId);
    if (current?.reference && current.provider === 'bachs')
      return this.openAnswer('bachs', current.reference);
    throw new CodedHttpException(503, 'PROVIDER_OUTCOME_UNKNOWN');
  }

  private async openPretend(
    attemptId: string,
    plan: OpeningPlan,
    ui: CheckoutUi,
  ): Promise<TipPaymentOpened> {
    // A courtesy before the pretend provider is asked; markAttemptInitiated's check binds.
    if (plan.collect && plan.quoteExpiresAt.getTime() <= Date.now())
      throw new OperationError('QUOTE_EXPIRED');
    const started = await plan.begin(ui);
    // You collect (fix round 4): opening a checkout, so an expired collect quote is refused here
    // as the partner's claim refuses it. A direct tip is unaffected.
    const outcome = await markAttemptInitiated(this.database.db, {
      attemptId,
      provider: 'mock',
      providerReference: started.providerReference,
      opensCheckout: true,
    });
    const reference =
      outcome === 'initiated'
        ? started.providerReference
        : ((await findAttemptStart(this.database.db, attemptId))?.reference ??
          null);
    if (!reference) throw new OperationError('ATTEMPT_NOT_FOUND');
    return this.openAnswer('mock', reference);
  }

  /** The payment behind a recorded reference, as its page needs it; refused once it is closed. */
  private async openAnswer(
    provider: string,
    reference: string,
  ): Promise<TipPaymentOpened> {
    const session = await this.openedAt(provider, reference);
    if (!session.open) throw new OperationError('TIP_NOT_PAYABLE');
    if (session.ui === 'hosted')
      return { ui: 'hosted', checkoutUrl: session.checkoutUrl };
    return {
      ui: 'embedded',
      clientSecret: session.clientSecret,
      expiresAt: session.expiresAt?.toISOString() ?? null,
    };
  }

  /**
   * How a recorded checkout was opened, asked of the provider: nothing about it, its secret least of
   * all, is stored. A direct tip's is always the partner's own page, read as it always was.
   */
  private async openedAt(
    provider: string,
    reference: string,
  ): Promise<CheckoutSession> {
    const collect = reference.startsWith('platform:');
    if (provider === 'mock') {
      const session =
        collect && this.mockProvider.readCheckoutSession
          ? await this.mockProvider.readCheckoutSession(reference)
          : null;
      if (session?.ui === 'embedded') return session;
      return {
        ui: 'hosted',
        checkoutUrl: `${this.webOrigin}/mock-checkout/${encodeURIComponent(reference)}`,
        open: session?.open ?? true,
        expiresAt: session?.expiresAt ?? null,
      };
    }
    if (provider === 'bachs' && this.bachsProvider)
      return collect
        ? this.bachsProvider.readCheckoutSession(reference)
        : {
            ui: 'hosted',
            checkoutUrl: await this.bachsProvider.getCheckoutUrl(reference),
            open: true,
            expiresAt: null,
          };
    throw new CodedHttpException(503, 'DEPENDENCY_UNAVAILABLE');
  }

  private payPage(tipId: string): string {
    return `${this.webOrigin}/pay/${tipId}`;
  }

  private intentResponse(tipId: string, checkoutUrl: string): TipIntentCreated {
    return {
      tipId,
      statusToken: createStatusToken(this.config.STATUS_TOKEN_SECRET, tipId),
      checkoutUrl,
    };
  }
}
