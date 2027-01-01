import { Inject, Injectable, Optional } from '@nestjs/common';
import { proChanged, tipChanged, type MockWebhook } from '@tipme/contracts';
import {
  bachsAccountReadiness,
  disputeAsReversal,
  type BachsProvider,
  type NormalizedProviderEvent,
} from '@tipme/payments';
import { z } from 'zod';
import {
  applyDisputeEvent,
  applyPayoutSignal,
  applyProRefundEvent,
  attachFoundCharge,
  applyTipRefundEvent,
  findTipRefund,
  tipRefundIdOf,
  recordBusinessSavedCard,
  recordSavedCard,
  confirmProCheckout,
  confirmGift,
  findGiftByReference,
  giftVerifiedOf,
  matchCollectGift,
  matchDirectGift,
  organisationPaymentAccounts,
  recordGiftEvent,
  type GiftCollection,
  type GiftCollections,
  type GiftVerified,
  givingSlugOf,
  endProForReversal,
  findProPurchaseByReference,
  flagPaymentReversal,
  recordProEvent,
  type ProVerified,
  findBachsAttemptByOperationReference,
  ensurePayoutSetup,
  featureOn,
  askOldAccountNow,
  findPaymentAccountByReference,
  getPayoutDestination,
  isArchivedAccountReference,
  openIssue,
  refreshPendingDestination,
  paymentAccountSetupInFlight,
  updatePaymentAccountStatus,
  findBachsAttemptByReference,
  findAttemptByReference,
  findAttemptStart,
  findPayoutByReference,
  hasWaitingCollectTransfers,
  matchCollectAttempt,
  OperationError,
  reconcileAttempts,
  recordPayoutOutcome,
  recordProviderEvent,
  recordUnmatchedEvent,
  releaseWaitingTransfers,
  collectBankFacts,
  settleCollectVerification,
} from '@tipme/database';
import type { Logger } from '@tipme/observability';
import { DatabaseProvider } from '../infra/database.js';
import { LOGGER } from '../tokens.js';
import { MAIL_SEALING } from '../mail/mail-providers.provider.js';
import type { EventResult, MailSealing } from '@tipme/database';
import { LIVE_PUBLISHER, type PublishLive } from '../live/live-publisher.js';
import { ProfileRevalidator } from '../profiles/revalidate.js';
import { signalBusiness } from '../business/business-live.js';
import { PAYMENT_PROVIDER_TOKEN } from '../checkout/payment-provider.provider.js';
import { GIFT_COLLECTIONS } from '../giving/gift-collection.provider.js';
import { refreshDirectAccount } from '../giving/giving-direct-refresh.js';
import { AccountSetupInFlightError } from './retryable.js';

const PROVIDER = 'mock';

/**
 * How long after its claim an account setup still holds back account events for unknown
 * references. A setup is two partner calls of at most 10 s each (the client's timeout) before
 * the reference is saved, so a real one is over in well under a minute; 10 minutes leaves room
 * for a slow one and covers the partner's first two retries (about 1 and 6 minutes after the
 * first try). A claim left CREATING longer (a crash mid-setup, which the worker's sweep marks
 * UNKNOWN for staff) stops holding events back, so its events are recorded, not retried for ever.
 */
const ACCOUNT_SETUP_WINDOW_MS = 10 * 60_000;

/**
 * Applies a verified provider message through the PR-005 operations. Matching is by the provider's
 * reference (recorded when the payment or payout started), never by an ID the message claims.
 */
@Injectable()
export class WebhookService {
  constructor(
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
    @Inject(MAIL_SEALING) private readonly sealing: MailSealing,
    @Inject(LOGGER) private readonly logger: Pick<Logger, 'warn'>,
    // Optional: integration tests build this service by hand, without the live module.
    @Optional()
    @Inject(LIVE_PUBLISHER)
    private readonly publishLive: PublishLive = async () => undefined,
    // Paid Pro: the public page changes with the plan. Optional, as above.
    @Optional()
    @Inject(ProfileRevalidator)
    private readonly revalidator:
      | (Pick<ProfileRevalidator, 'revalidate'> &
          Partial<
            Pick<ProfileRevalidator, 'revalidateGiving' | 'revalidateBusiness'>
          >)
      | null = null,
    // The pretend provider, to read a pretend Pro payment back as Bachs' would be.
    @Optional()
    @Inject(PAYMENT_PROVIDER_TOKEN)
    private readonly mockProvider: {
      verifyTransaction(reference: string): Promise<ProVerified>;
    } | null = null,
    // TipMe Giving (Task 18): the collection a gift is read back from. Optional, as above.
    @Optional()
    @Inject(GIFT_COLLECTIONS)
    private readonly giftCollections: GiftCollections | null = null,
  ) {}

  /**
   * TipMe Giving (Task 18): an event about a pretend gift checkout. Stored once per event id against
   * its gift, then it only triggers a read-back, which decides (plan Review Focus 3). A failed read
   * throws, so the event comes again; reconciliation asks too. A paid gift is recorded even with the
   * `giving` switch off: the money was taken (confirmGift says what the switch still changes).
   * `collection` is the gift's route's: the direct route's pretend checkouts (`mock_gift_`), or You
   * collect's on TipMe's own pretend account (`platform:mock_collect_`, phase 2 Task 8).
   */
  private async applyGiftEvent(
    event: MockWebhook,
    collection: GiftCollection | undefined,
  ): Promise<string> {
    const { db } = this.database;
    const { giftId } = await recordGiftEvent(db, {
      provider: PROVIDER,
      providerEventId: event.id,
      eventType: event.type,
      providerReference: event.data.reference,
      payload: event,
    });
    if (!giftId) return 'gift_unmatched';
    // Only a pretend collection reads a pretend gift back; any other copy just keeps the event.
    if (collection?.name !== PROVIDER) return 'gift_stored';
    const verified = await collection.verify(event.data.reference);
    const result = await confirmGift(db, {
      giftId,
      verified,
      sealing: this.sealing,
      now: new Date(),
      givingOn: await featureOn(db, 'giving'),
    });
    return `gift_${result.outcome}`;
  }

  /**
   * After a Pro payment changed a page's plan: its public page and open tabs re-read. A business's
   * public pages follow its own plan (its people's tabs are told by signalBusinessPro). A Giving
   * organisation's purchase sends no signal (ruling G-R26).
   */
  private signalPlan(result: {
    planChanged: boolean;
    /** Null for a business's (Business Pro) or an organisation's (Giving Pro) purchase. */
    profileId: string | null;
    handleLower: string | null;
    /** Set for an organisation's (Giving Pro) purchase. */
    organisationId?: string | null;
    /** Set when a business's (Business Pro) month started or ended. */
    businessSlug?: string | null;
  }): void {
    if (result.planChanged && result.organisationId)
      this.refreshGiving(result.organisationId);
    if (result.planChanged && result.businessSlug)
      this.revalidator?.revalidateBusiness?.(result.businessSlug);
    if (!result.planChanged || result.profileId === null) return;
    if (result.handleLower) this.revalidator?.revalidate(result.handleLower);
    void this.publishLive({
      to: { profile: result.profileId },
      type: 'profile.changed',
    });
  }

  /**
   * Giving Pro started again (Task 14): a renewal restored what the lapse archived and the look, so
   * the organisation's cached giving page is told after commit. Best effort, as for pages; no live
   * signal goes for an organisation (ruling G-R26).
   */
  private refreshGiving(organisationId: string): void {
    const revalidateGiving = this.revalidator?.revalidateGiving;
    if (!revalidateGiving) return;
    void givingSlugOf(this.database.db, organisationId)
      .then((slug) => {
        if (slug) revalidateGiving.call(this.revalidator, slug);
      })
      .catch(() =>
        this.logger.warn({ event: 'giving.revalidate_lookup_failed' }),
      );
  }

  /**
   * After this call settled a Pro purchase (it left PENDING, COLLECTING or UNKNOWN, whatever the
   * outcome): the buyer's open Settings re-read it (addendum §3.7). A business's purchase has no
   * page. Called once confirmProCheckout has resolved, so after its commit; never awaited.
   */
  private signalPurchase(result: {
    settled: boolean;
    profileId: string | null;
  }): void {
    if (!result.settled || result.profileId === null) return;
    void this.publishLive(proChanged(result.profileId));
  }

  /**
   * After a business's purchase settled or its plan changed (Business Pro): its owners', managers'
   * and staff's open pages re-read the business. Never `pro.changed`, which is a page's own Pro.
   */
  private signalBusinessPro(result: {
    settled?: boolean;
    planChanged: boolean;
    businessId?: string | null;
  }): void {
    if (!result.businessId || !(result.settled || result.planChanged)) return;
    signalBusiness(this.database.db, this.publishLive, {
      businessId: result.businessId,
    });
  }

  /**
   * Paid Pro (ADR-0015): an event about a purchase on TipMe's own account. It is stored against the
   * purchase (once per partner event) and only triggers a read-back, which decides. A refund or
   * dispute is flagged to staff; a paid refund or a lost dispute ends that Pro month.
   */
  private async applyProEvent(
    event: Extract<NormalizedProviderEvent, { kind: 'payment' | 'reversal' }>,
    provider: string,
    reader: {
      verifyTransaction(reference: string): Promise<ProVerified>;
    } | null,
    /**
     * A platform dispute the partner ruled against TipMe (`dispute.updated`, status lost), which
     * reaches Pro in the reversal shape: it ends Pro as a `*.lost` event does (Task 9).
     */
    disputeLost = false,
  ): Promise<string> {
    const { db } = this.database;
    const purchaseId = await findProPurchaseByReference(db, {
      provider,
      providerReference: event.providerReference,
      operationReference: event.operationReference,
      chargeReference: event.chargeReference ?? null,
    });
    if (!purchaseId) return this.unmatchedPro(event, provider);
    const { eventRowId } = await recordProEvent(db, {
      provider,
      providerEventId: event.eventId,
      eventType: event.eventType,
      purchaseId,
      payload: event,
    });
    const now = new Date();
    // A refund's own events (plan Task 9): only refund.paid books it and ends that month.
    if (event.kind === 'reversal' && event.refundState) {
      const result = await applyProRefundEvent(db, {
        purchaseId,
        eventRowId,
        refundState: event.refundState,
        partnerRefundId: event.partnerReversalId,
        operationReference: event.operationReference,
        currency: event.currency ?? null,
        refundedMinor: event.refundedMinor,
        refundFeeMinor: event.refundFeeMinor,
        now,
      });
      this.signalPlan(result);
      this.signalBusinessPro(result);
      return `pro_refund_${result.outcome}`;
    }
    if (event.kind === 'reversal') {
      const endPro =
        event.refundState === 'paid' ||
        (!event.disputeWon &&
          (disputeLost || /chargeback|\.lost$/.test(event.eventType)));
      const ended = await endProForReversal(db, {
        purchaseId,
        eventRowId,
        endPro,
        now,
      });
      this.signalPlan(ended);
      this.signalBusinessPro(ended);
      return 'pro_reversed';
    }
    if (!reader || !event.providerReference) return 'pro_stored';
    // A failed read throws: the partner delivers the event again, and reconciliation asks too.
    const verified = await reader.verifyTransaction(event.providerReference);
    const result = await confirmProCheckout(db, {
      purchaseId,
      verified,
      now,
      sealing: this.sealing,
      providerEventRowId: eventRowId,
    });
    // A renewal whose answer was lost, still processing: the partner has this charge, so keep it.
    if (result.outcome === 'pending' && verified.status === 'pending')
      await attachFoundCharge(db, {
        purchaseId,
        providerReference: event.providerReference,
        now,
      });
    this.signalPurchase(result);
    this.signalPlan(result);
    this.signalBusinessPro(result);
    return `pro_${result.outcome}`;
  }

  private async unmatchedPro(
    event: { eventId: string; eventType: string },
    provider: string,
  ): Promise<string> {
    await recordUnmatchedEvent(this.database.db, {
      provider,
      providerEventId: event.eventId,
      eventType: event.eventType,
      payload: event,
      reason: 'unknown_attempt',
    });
    return 'unmatched';
  }

  /**
   * After a provider event moved a tip to "still being confirmed": its page's dashboards and its
   * open receipt re-read. Called once recordProviderEvent has resolved, so outside its
   * transaction. A paid or failed tip is signalled by the outbox relay instead.
   */
  private signalPending(result: EventResult): void {
    if (
      result.outcome !== 'applied' ||
      result.tipStatus !== 'PENDING_VERIFICATION'
    )
      return;
    void this.publishLive({
      to: { profile: result.profileId },
      type: 'tips.changed',
    });
    void this.publishLive(tipChanged(result.tipId));
  }

  async apply(event: MockWebhook): Promise<string> {
    const { db } = this.database;
    const { reference } = event.data;
    // TipMe Giving: a pretend gift checkout (Task 18).
    if (reference.startsWith('mock_gift_') && event.type.startsWith('payment.'))
      return this.applyGiftEvent(event, this.giftCollections?.direct);
    // A pretend You collect checkout (phase 2 Task 8): a gift's when a gift holds it (collect tips
    // use the same prefix), read back on the gift's own route.
    if (
      reference.startsWith('platform:mock_collect_') &&
      event.type.startsWith('payment.') &&
      (await findGiftByReference(db, {
        provider: PROVIDER,
        providerReference: reference,
      }))
    )
      return this.applyGiftEvent(event, this.giftCollections?.collect);
    // Paid Pro on pretend money: the same path as TipMe's own Bachs account.
    if (
      (reference.startsWith('mock_pro_') ||
        reference.startsWith('mock_charge_')) &&
      event.type.startsWith('payment.')
    )
      return this.applyProEvent(
        {
          kind: 'payment',
          eventId: event.id,
          eventType: event.type,
          scope: 'platform',
          providerReference: reference,
          operationReference: null,
          accountReference: null,
          status: 'pending',
          feePaidBy: 'unknown',
        },
        PROVIDER,
        this.mockProvider,
      );
    if (event.type.startsWith('payment.')) {
      const attemptId = await findAttemptByReference(db, PROVIDER, reference);
      if (!attemptId) return this.unmatched(event, 'unknown_attempt');
      const result = await recordProviderEvent(db, {
        provider: PROVIDER,
        providerEventId: event.id,
        eventType: event.type as
          'payment.pending' | 'payment.succeeded' | 'payment.failed',
        attemptId,
        providerReference: reference,
        amountMinor: BigInt(event.data.amountMinor),
        currency: event.data.currency,
        providerFeeMinor: BigInt(event.data.feeMinor),
        signatureVerified: true,
        payload: event,
      });
      this.signalPending(result);
      return result.outcome;
    }
    // You collect (plan Task 5): the pretend partner's disputes and capability changes are stored
    // for review until Task 9 routes them; they never reach the payout path below.
    if (!event.type.startsWith('payout.'))
      return this.unmatched(event, 'unknown_attempt');
    const payoutId = await findPayoutByReference(db, PROVIDER, reference);
    if (!payoutId) return this.unmatched(event, 'unknown_payout');
    const result = await recordPayoutOutcome(db, {
      payoutId,
      provider: PROVIDER,
      providerEventId: event.id,
      providerReference: reference,
      outcome: event.type.slice('payout.'.length) as
        'processing' | 'paid' | 'failed',
      signatureVerified: true,
      payload: event,
    });
    return result.outcome;
  }

  /**
   * `bachs` is the adapter that verified the event: its environment decides which accounts the
   * event can match, so a live event never touches a sandbox row or the reverse.
   */
  async applyBachs(
    event: NormalizedProviderEvent,
    bachs: Pick<BachsProvider, 'environment'> &
      Partial<
        Pick<
          BachsProvider,
          | 'getRecipientAccount'
          | 'holdLocalCurrency'
          | 'verifyTransaction'
          | 'fetchPayoutStatus'
          | 'name'
          | 'payoutDestinationStatus'
          | 'payoutCapability'
        >
      >,
  ): Promise<string> {
    if (event.kind === 'ignored') return 'ignored';
    // Partner event gaps (spec 2026-12-11): neither is about money, so neither reaches the matching below.
    if (event.kind === 'payout_destination')
      return this.refreshBachsDestination(event, bachs);
    if (event.kind === 'app_deauthorized')
      return this.flagAppDeauthorized(event, bachs.environment);
    // You collect (plan Task 7, R2, P6). TipMe's own account carries Pro purchases, collect tips and
    // You collect gifts. C11 (Giving phase 2 Task 8): a refund TipMe asked for is matched by its own
    // reference first, so it always reaches the tip refund and never a payment or Pro. Then a collect
    // tip is matched, then a collect gift; only an event that matches none goes to Pro billing.
    if (event.kind === 'reversal' && event.scope === 'platform') {
      const refunded = await this.applyTipRefund(event);
      if (refunded) return refunded;
    }
    let disputeLost = false;
    if (event.kind === 'dispute') {
      // A collect tip's dispute is TipMe's (plan Task 9): modelled, held and recovered there.
      if (await this.matchCollect(event)) {
        const { outcome } = await applyDisputeEvent(this.database.db, {
          event,
          provider: 'bachs',
          now: new Date(),
        });
        return `dispute_${outcome}`;
      }
      // A You collect gift's dispute isn't modelled in slice 1: kept for staff, never Pro's.
      if (await this.matchGift(event, bachs)) return this.storeGiftEvent(event);
      // Task 5 (P5): one that matches no tip reaches Pro billing in today's reversal shape. A lost
      // one ends Pro, as a `*.lost` event always did (Task 9 closes that gap).
      disputeLost = event.status === 'lost';
      event = disputeAsReversal(event);
    }
    // Auto-renew (plan Task 10): a card saved on TipMe's own account. Only an opted-in customer
    // turns auto-renew on; any other is unmatched.
    if (event.kind === 'saved_method') {
      const saved = {
        provider: 'bachs',
        customerReference: event.customerReference,
        paymentMethodReference: event.paymentMethodReference,
        now: new Date(),
      };
      // A page's own customer, or the one an owner opted in with for a business. Each takes the card
      // only for a purchase that ticked auto-renew, so one customer for both reaches the right one.
      const known =
        (await recordSavedCard(this.database.db, saved)) ??
        (await recordBusinessSavedCard(this.database.db, saved));
      return known ? 'pro_card_saved' : this.unmatchedBachs(event);
    }
    // TipMe's own account: a collect tip's, a collect gift's, or else paid Pro's; never a
    // recipient's account.
    if (
      (event.kind === 'payment' || event.kind === 'reversal') &&
      event.scope === 'platform'
    ) {
      const attemptId = await this.matchCollect(event);
      if (attemptId)
        return event.kind === 'payment'
          ? this.applyCollectPayment(event, attemptId, bachs)
          : // A refund or dispute TipMe did not ask for (Tasks 9 and 10 model them): for staff.
            this.storeCollectEvent(event);
      const gift = await this.matchGift(event, bachs);
      if (gift)
        return event.kind === 'payment'
          ? this.applyCollectGift(event, gift, bachs)
          : // Gift refunds and disputes aren't modelled in slice 1 (Review Focus 5): for staff.
            this.storeGiftEvent(event);
      return this.applyProEvent(
        event,
        'bachs',
        bachs.verifyTransaction
          ? {
              verifyTransaction: (reference) =>
                bachs.verifyTransaction!(reference),
            }
          : null,
        disputeLost,
      );
    }
    if (event.kind === 'payout') return this.applyBachsPayout(event, bachs);
    const { environment } = bachs;
    if (event.kind === 'account') return this.refreshBachsAccount(event, bachs);
    // Giving phase 2, slice 2 (S18): an event on an organisation's account is looked up first. On a
    // live adapter none is (no live organisation account exists in this slice), so it goes on as before.
    if (
      (event.kind === 'payment' || event.kind === 'reversal') &&
      event.accountReference &&
      environment !== 'live'
    ) {
      const known = await findPaymentAccountByReference(this.database.db, {
        provider: 'bachs',
        environment,
        providerAccountReference: event.accountReference,
      });
      if (known?.organisationId) {
        if (event.kind === 'payment')
          return this.applyDirectGift(event, known.organisationId);
        // A refund or dispute on a direct gift isn't modelled yet (S15): kept for staff.
        const gift = await matchDirectGift(this.database.db, {
          organisationId: known.organisationId,
          providerReference: event.providerReference,
          operationReference: event.operationReference,
        });
        return gift ? this.storeGiftEvent(event) : this.unmatchedBachs(event);
      }
    }
    if (event.kind === 'reversal')
      return this.flagBachsReversal(event, environment);
    const { providerReference } = event;
    const attemptId = await this.matchBachsAttempt(event, environment);
    if (!attemptId || !providerReference) return this.unmatchedBachs(event);
    return this.applyTipPayment(event, attemptId, providerReference, bachs);
  }

  /** R2: the collect tip a platform-scoped event is about, by TipMe's reference, checkout or charge. */
  private matchCollect(event: {
    providerReference: string | null;
    operationReference: string | null;
    chargeReference?: string | null;
  }): Promise<string | null> {
    return matchCollectAttempt(this.database.db, {
      providerReference: event.providerReference,
      operationReference: event.operationReference,
      chargeReference: event.chargeReference ?? null,
    });
  }

  /**
   * C11: the You collect gift a platform-scoped event is about. Never on a live adapter: no live gift
   * can exist in this slice (a live copy has no gift collection), so a live event goes on as before.
   */
  private matchGift(
    event: {
      providerReference: string | null;
      operationReference: string | null;
      chargeReference?: string | null;
    },
    bachs: Pick<BachsProvider, 'environment'>,
  ): Promise<{ giftId: string; providerReference: string | null } | null> {
    if (bachs.environment === 'live') return Promise.resolve(null);
    return matchCollectGift(this.database.db, {
      providerReference: event.providerReference,
      operationReference: event.operationReference,
      chargeReference: event.chargeReference ?? null,
    });
  }

  /**
   * A payment event for a You collect gift (Giving phase 2 Task 8): stored once against the gift as
   * the adapter's normalised event (never the partner's raw body), then only a trigger for a
   * read-back, which decides (confirmGift). The gift's own checkout is read back; an event never
   * supplies another one for a gift that has its own. A gift whose start never got its answer (no
   * reference: Review Focus 3) adopts the `platform:` checkout the event names, unless another gift
   * holds it (the column is unique, and that payment is the other gift's): that event is kept for
   * staff instead. A failed read throws, so the event comes again; reconciliation asks too.
   */
  private async applyCollectGift(
    event: Extract<NormalizedProviderEvent, { kind: 'payment' }>,
    gift: { giftId: string; providerReference: string | null },
    bachs: Pick<BachsProvider, 'environment'> &
      Partial<Pick<BachsProvider, 'verifyTransaction'>>,
  ): Promise<string> {
    const named = event.providerReference?.startsWith('platform:')
      ? event.providerReference
      : null;
    if (!bachs.verifyTransaction) return this.storeGiftEvent(event);
    const { verifyTransaction } = bachs;
    return this.confirmGiftFromEvent(
      event,
      gift,
      named,
      (reference) =>
        Promise.resolve(verifyTransaction.call(bachs, reference)).then(
          giftVerifiedOf,
        ),
      bachs.environment,
    );
  }

  /**
   * The exactly-once steps both routes' payment events share. The gift's own checkout is read back
   * (`named`, the one the event names, is adopted only by a gift that has none, unless another gift
   * holds it: that event is kept for staff); the event is stored against the gift; `verify` reads
   * the payment back and confirmGift decides. `rereadAfterAdopting`: a read that cannot yet find
   * the gift's fee by its reference (a lost start's gift) is repeated once the reference is stored.
   */
  private async confirmGiftFromEvent(
    event: Extract<NormalizedProviderEvent, { kind: 'payment' }>,
    gift: { giftId: string; providerReference: string | null },
    named: string | null,
    verify: (reference: string) => Promise<GiftVerified>,
    environment: 'sandbox' | 'live' | undefined,
    rereadAfterAdopting = false,
  ): Promise<string> {
    const { db } = this.database;
    const reference = gift.providerReference ?? named;
    const adopt = gift.providerReference === null;
    if (!reference) return this.storeGiftEvent(event);
    if (adopt) {
      const holder = await findGiftByReference(db, {
        provider: 'bachs',
        providerReference: reference,
      });
      if (holder && holder.giftId !== gift.giftId)
        return this.storeGiftEvent(event);
    }
    const record = () =>
      recordGiftEvent(db, {
        provider: 'bachs',
        providerEventId: event.eventId,
        eventType: event.eventType,
        providerReference: reference,
        payload: event,
      });
    // Matched by the gift's reference, so a lost start's event is stored once it has adopted one.
    if (!adopt) await record();
    const givingOn = await featureOn(db, 'giving');
    const confirm = async () =>
      confirmGift(db, {
        giftId: gift.giftId,
        verified: await verify(reference),
        sealing: this.sealing,
        now: new Date(),
        givingOn,
        // The adapter that took the payment: a You collect gift's transfer is sent in its environment.
        environment,
        ...(adopt ? { adoptReference: reference } : {}),
      });
    let result = await confirm();
    if (adopt && rereadAfterAdopting && result.outcome === 'still_pending')
      result = await confirm();
    if (adopt) await record();
    return `gift_${result.outcome}`;
  }

  /**
   * A payment event on an organisation's own merchant account (slice 2, S18): shares
   * applyCollectGift's steps (confirmGiftFromEvent). The gift is matched through the organisation (never by an id the event claims
   * for another), stored once as the adapter's normalised event, then read back through the direct
   * collection, which decides (confirmGift). A gift whose start never got its answer adopts the
   * event's reference only when it is scoped to that organisation's merchant account and no other
   * gift holds it; any other event is kept for staff. A failed read throws, so the event comes
   * again; reconciliation asks too. Never reached on a live adapter.
   */
  private async applyDirectGift(
    event: Extract<NormalizedProviderEvent, { kind: 'payment' }>,
    organisationId: string,
  ): Promise<string> {
    const { db } = this.database;
    const gift = await matchDirectGift(db, {
      organisationId,
      providerReference: event.providerReference,
      operationReference: event.operationReference,
    });
    if (!gift) return this.unmatchedBachs(event);
    const collection = this.giftCollections?.direct;
    // Only the partner's direct collection reads a gift back (a pretend one never gets this event).
    if (!collection || collection.name !== 'bachs')
      return this.storeGiftEvent(event);
    const { merchant } = await organisationPaymentAccounts(db, {
      organisationId,
      provider: 'bachs',
    });
    const scope = merchant?.providerAccountReference
      ? `${merchant.providerAccountReference}:`
      : null;
    const named =
      scope &&
      event.accountReference === merchant?.providerAccountReference &&
      event.providerReference?.startsWith(scope)
        ? event.providerReference
        : null;
    // The read-back finds the gift's fee snapshot by its reference, which a lost start's gift had
    // not stored until the first confirm adopted it: it is read once more after adopting.
    return this.confirmGiftFromEvent(
      event,
      gift,
      named,
      (reference) => collection.verify(reference),
      collection.environment,
      true,
    );
  }

  /**
   * An event on a You collect gift that TipMe doesn't apply: a refund or dispute (not modelled in
   * slice 1), or a payment it can't read back for the gift. Kept for staff as `gift_event` (the issues
   * inbox raises it), never sent to Pro billing; nothing is booked.
   */
  private async storeGiftEvent(
    event: NormalizedProviderEvent,
  ): Promise<string> {
    await recordUnmatchedEvent(this.database.db, {
      provider: 'bachs',
      providerEventId: event.eventId,
      eventType: event.eventType,
      payload: event,
      reason: 'gift_event',
    });
    return 'gift_event_stored';
  }

  /**
   * A payment event for a collect tip, on TipMe's own checkout: the tip path, as a direct tip's. The
   * attempt's own checkout reference is used, so an event naming only the charge matches it too.
   */
  private async applyCollectPayment(
    event: Extract<NormalizedProviderEvent, { kind: 'payment' }>,
    attemptId: string,
    bachs: Pick<BachsProvider, 'environment'> &
      Partial<Pick<BachsProvider, 'verifyTransaction'>>,
  ): Promise<string> {
    const stored = await findAttemptStart(this.database.db, attemptId);
    const named = event.providerReference?.startsWith('platform:')
      ? event.providerReference
      : null;
    // An event naming another checkout than the attempt's own is never applied to it.
    if (stored?.reference && named && named !== stored.reference)
      return this.unmatchedBachs(event);
    const providerReference = stored?.reference ?? named;
    if (!providerReference) return this.unmatchedBachs(event);
    return this.applyTipPayment(event, attemptId, providerReference, bachs);
  }

  /**
   * A collect tip's refund (or a dispute event the adapter could not read) that TipMe does not model
   * yet (plan Task 10; Task 9 models readable disputes): kept for
   * staff as its own kind of unmatched event (the issues inbox raises it), and never sent to Pro
   * billing or the payment path. Nothing is booked.
   */
  private async storeCollectEvent(
    event: NormalizedProviderEvent,
  ): Promise<string> {
    await recordUnmatchedEvent(this.database.db, {
      provider: 'bachs',
      providerEventId: event.eventId,
      eventType: event.eventType,
      payload: event,
      reason: 'collect_event',
    });
    return 'collect_event_stored';
  }

  /**
   * The tip path for a payment event: stored once against the attempt, then the payment is read back
   * from the partner with the worker's own checks, so the receipt turns paid at once.
   */
  private async applyTipPayment(
    event: Extract<NormalizedProviderEvent, { kind: 'payment' }>,
    attemptId: string,
    providerReference: string,
    bachs: Pick<BachsProvider, 'environment'> &
      Partial<Pick<BachsProvider, 'verifyTransaction'>>,
  ): Promise<string> {
    try {
      const result = await recordProviderEvent(this.database.db, {
        provider: 'bachs',
        providerEventId: event.eventId,
        eventType: 'payment.pending',
        attemptId,
        providerReference,
        ...(event.amountMinor === undefined
          ? {}
          : { amountMinor: event.amountMinor }),
        ...(event.currency === undefined ? {} : { currency: event.currency }),
        ...(event.feeMinor === undefined
          ? {}
          : { providerFeeMinor: event.feeMinor }),
        signatureVerified: true,
        payload: event,
      });
      this.signalPending(result);
      // The webhook only proves something happened; read the payment back from Bachs now, with
      // the worker's own checks (quoted share, fee bearer), so the receipt turns paid at once.
      // A failed read changes nothing: the worker keeps checking.
      if (bachs.verifyTransaction) {
        const { verifyTransaction, environment } = bachs;
        const checked = await reconcileAttempts({
          db: this.database.db,
          provider: {
            environment,
            verifyTransaction: (reference, expectation) =>
              verifyTransaction(reference, expectation),
          },
          now: new Date(),
          minAgeMs: 0,
          attemptId,
        });
        if (checked.applied > 0) return 'confirmed';
      }
      return result.outcome;
    } catch (error) {
      if (error instanceof OperationError && error.code === 'INVALID_INPUT') {
        return this.unmatchedBachs(event);
      }
      throw error;
    }
  }

  /**
   * A payout event for an account of ours. One TipMe has no reference for yet may be answering a
   * start still in flight, so it is parked for reconciliation rather than called unexpected.
   */
  private async applyBachsPayout(
    event: Extract<NormalizedProviderEvent, { kind: 'payout' }>,
    bachs: Pick<BachsProvider, 'environment'> &
      Partial<Pick<BachsProvider, 'fetchPayoutStatus'>>,
  ): Promise<string> {
    const { db } = this.database;
    const account = await findPaymentAccountByReference(db, {
      provider: 'bachs',
      environment: bachs.environment,
      providerAccountReference: event.accountReference,
      moved: true,
    });
    if (!account) return this.unmatchedBachs(event);
    const payoutId = await findPayoutByReference(
      db,
      'bachs',
      event.providerReference,
    );
    if (!payoutId) {
      await recordUnmatchedEvent(db, {
        provider: 'bachs',
        providerEventId: event.eventId,
        eventType: event.eventType,
        payload: event,
        reason: 'unknown_payout',
      });
      return 'parked';
    }
    return applyPayoutSignal(db, {
      payoutId,
      provider: 'bachs',
      providerReference: event.providerReference,
      eventId: event.eventId,
      status: event.status,
      contradicted: event.contradicted === true,
      claims: {
        ...(event.amountMinor === undefined
          ? {}
          : { amountMinor: event.amountMinor }),
        ...(event.currency === undefined ? {} : { currency: event.currency }),
        ...(event.operationReference
          ? { operationReference: event.operationReference }
          : {}),
      },
      ...(event.feeMinor === undefined ? {} : { feeMinor: event.feeMinor }),
      reader: bachs,
      payload: event,
      now: new Date(),
    });
  }

  private async unmatched(
    event: MockWebhook,
    reason: 'unknown_attempt' | 'unknown_payout',
  ): Promise<string> {
    await recordUnmatchedEvent(this.database.db, {
      provider: PROVIDER,
      providerEventId: event.id,
      eventType: event.type,
      payload: event,
      reason,
    });
    return 'unmatched';
  }

  /** The attempt a Bachs event is about, matched only through the persisted account mapping. */
  private async matchBachsAttempt(
    event: {
      accountReference: string | null;
      operationReference: string | null;
      providerReference: string | null;
    },
    environment: BachsProvider['environment'],
  ): Promise<string | null> {
    const { accountReference, operationReference, providerReference } = event;
    if (!accountReference || !providerReference) return null;
    if (operationReference) {
      if (!z.uuid().safeParse(operationReference).success) return null;
      return findBachsAttemptByOperationReference(this.database.db, {
        attemptId: operationReference,
        accountReference,
        environment,
      });
    }
    return findBachsAttemptByReference(this.database.db, {
      providerReference,
      accountReference,
      environment,
    });
  }

  /**
   * A refund TipMe asked for (staff "Refund tip", owner 14 Nov 2026): the partner repeats TipMe's
   * reference, and its refund.paid books it. Not a staff money issue: two staff already approved it.
   * From a recipient's account (a direct tip) or TipMe's own (a collect tip, P6). Null when the event
   * is not one.
   */
  private async applyTipRefund(
    event: Extract<NormalizedProviderEvent, { kind: 'reversal' }>,
  ): Promise<string | null> {
    const tipRefundId = tipRefundIdOf(event.operationReference);
    if (!tipRefundId || !event.refundState) return null;
    const known = await findTipRefund(this.database.db, tipRefundId);
    if (!known) return this.unmatchedBachs(event);
    const outcome = await applyTipRefundEvent(this.database.db, {
      tipRefundId,
      refundState: event.refundState,
      partnerReversalId: event.partnerReversalId,
      currency: event.currency ?? null,
      refundedMinor: event.refundedMinor,
      refundFeeMinor: event.refundFeeMinor,
      now: new Date(),
    });
    return `tip_refund_${outcome}`;
  }

  /**
   * Refunds and disputes raise a money issue for staff, once per partner refund or dispute, and
   * pause that recipient's withdrawals. They never change a balance or the ledger here: staff
   * reverse a paid refund from the issue (`tip.reverse`, business release 2).
   */
  private async flagBachsReversal(
    event: Extract<NormalizedProviderEvent, { kind: 'reversal' }>,
    environment: BachsProvider['environment'],
  ): Promise<string> {
    const refunded = await this.applyTipRefund(event);
    if (refunded) return refunded;
    const attemptId = await this.matchBachsAttempt(event, environment);
    if (!attemptId) return this.unmatchedBachs(event);
    // The `refund_fee_return` switch (owner, 12 and 14 Nov 2026): with it on, a final refund is
    // recorded in the ledger at once instead of waiting for two staff.
    const feeReturnOn = await featureOn(this.database.db, 'refund_fee_return');
    const flagged = await flagPaymentReversal(this.database.db, {
      attemptId,
      eventId: event.eventId,
      eventType: event.eventType,
      partnerReversalId: event.partnerReversalId,
      disputeWon: event.disputeWon,
      refundState: event.refundState,
      currency: event.currency ?? null,
      refundedMinor: event.refundedMinor,
      refundFeeMinor: event.refundFeeMinor,
      ...(feeReturnOn ? { feeReturnOn: true } : {}),
    });
    return flagged === 'dispute_won' ? 'dispute_won' : 'reversal_flagged';
  }

  /**
   * An account or capability event is only a trigger: the account is read back from Bachs and
   * that answer decides readiness, so a later restriction stops new checkouts. Repeats re-read.
   */
  private async refreshBachsAccount(
    event: Extract<NormalizedProviderEvent, { kind: 'account' }>,
    accounts: Pick<BachsProvider, 'environment'> &
      Partial<
        Pick<
          BachsProvider,
          | 'getRecipientAccount'
          | 'holdLocalCurrency'
          | 'name'
          | 'setManualPayouts'
          | 'payoutCapability'
          | 'requestPayoutCapabilities'
          | 'payoutDestinationStatus'
        >
      >,
  ): Promise<string> {
    const { db } = this.database;
    const { environment } = accounts;
    const known = await findPaymentAccountByReference(db, {
      provider: 'bachs',
      environment,
      providerAccountReference: event.accountReference,
    });
    if (!known) {
      // An account someone moved from with money on it: nothing here is theirs to set up any more, but
      // it may be able to send now, so it is asked again at the next run.
      if (
        await askOldAccountNow(db, {
          provider: 'bachs',
          environment,
          reference: event.accountReference,
          now: new Date(),
        })
      )
        return 'ignored';
      // A never-used account a reset archived (spec 2026-11-27 §4.3): the partner may still send
      // updates for it. They change nothing and are not parked; the log leaves the reference out.
      if (
        await isArchivedAccountReference(db, {
          provider: 'bachs',
          environment,
          reference: event.accountReference,
        })
      ) {
        this.logger?.warn({ event: 'payment_account.archived_event' });
        return 'ignored';
      }
      return this.unknownBachsAccount(event, environment);
    }
    // An organisation's account: never a person's, and not parked as unknown (so checked before
    // the read guard below).
    if (known.organisationId !== null)
      return this.refreshOrganisationAccount(
        event.accountReference,
        known.organisationId,
        accounts,
      );
    if (!accounts.getRecipientAccount) return this.unmatchedBachs(event);
    // A business's receive-only account: re-read when its owner opens the Money section.
    if (known.profileId === null) return 'ignored';
    // A failed read throws, so Bachs retries the delivery later.
    const remote = await accounts.getRecipientAccount(event.accountReference);
    const { status, chargesEnabled } = bachsAccountReadiness(remote);
    await updatePaymentAccountStatus(db, {
      sealing: this.sealing,
      profileId: known.profileId,
      provider: 'bachs',
      environment,
      providerAccountReference: remote.accountReference,
      status,
      chargesEnabled,
      payoutsEnabled: false,
      feeCollector: remote.feeCollector,
      requirementsDue: remote.requirementsDue,
    });
    // A failure here is left for the worker's sweep: retrying the delivery would not help it.
    if (
      accounts.name &&
      accounts.setManualPayouts &&
      accounts.payoutCapability &&
      accounts.requestPayoutCapabilities &&
      accounts.payoutDestinationStatus
    )
      await ensurePayoutSetup(db, {
        profileId: known.profileId,
        provider: {
          name: accounts.name,
          environment,
          setManualPayouts: accounts.setManualPayouts,
          payoutCapability: accounts.payoutCapability,
          requestPayoutCapabilities: accounts.requestPayoutCapabilities,
          payoutDestinationStatus: accounts.payoutDestinationStatus,
        },
        log: (entry) => this.logger?.warn(entry),
      });
    await this.settleCollect(
      known.profileId,
      remote.accountReference,
      accounts,
    );
    // After the account's status (and its payout setup) committed: Settings and the notices re-read.
    void this.publishLive({
      to: { profile: known.profileId },
      type: 'payments.changed',
    });
    return 'account_refreshed';
  }

  /**
   * An organisation's merchant account event (slice 2): only a trigger, as for a person's. The
   * account is read back and recorded through the same steps as the owner's own refresh, then the
   * giving page is told. A receive-only reference (F8), a live adapter or a handle that cannot read
   * accounts is ignored. A failed read throws, so the partner retries the delivery.
   */
  private async refreshOrganisationAccount(
    reference: string,
    organisationId: string,
    accounts: Pick<BachsProvider, 'environment'> &
      Partial<
        Pick<
          BachsProvider,
          | 'getRecipientAccount'
          | 'holdLocalCurrency'
          | 'setManualPayouts'
          | 'payoutCapability'
          | 'requestPayoutCapabilities'
        >
      >,
  ): Promise<string> {
    const { db } = this.database;
    const {
      getRecipientAccount,
      holdLocalCurrency,
      setManualPayouts,
      payoutCapability,
      requestPayoutCapabilities,
    } = accounts;
    if (
      accounts.environment === 'live' ||
      !getRecipientAccount ||
      !holdLocalCurrency ||
      !setManualPayouts ||
      !payoutCapability ||
      !requestPayoutCapabilities
    )
      return 'ignored';
    const { merchant } = await organisationPaymentAccounts(db, {
      organisationId,
      provider: 'bachs',
    });
    if (merchant?.providerAccountReference !== reference) return 'ignored';
    await refreshDirectAccount({
      db,
      port: {
        getRecipientAccount: (ref) => getRecipientAccount.call(accounts, ref),
        holdLocalCurrency: (ref) => holdLocalCurrency.call(accounts, ref),
        setManualPayouts: (ref) => setManualPayouts.call(accounts, ref),
        payoutCapability: (ref) => payoutCapability.call(accounts, ref),
        requestPayoutCapabilities: (ref) =>
          requestPayoutCapabilities.call(accounts, ref),
      },
      accountId: merchant.id,
      reference,
      now: new Date(),
      log: (entry) => this.logger?.warn(entry),
    });
    this.refreshGiving(organisationId);
    return 'giving_account_refreshed';
  }

  /**
   * A payout destination review (spec 2026-12-11) is only a trigger: the partner's read-back
   * decides, through the same settle path as the sweep, so a repeat or a race tells nobody twice.
   * A failed read is logged there and left for the sweep, so the delivery is still answered 200.
   */
  private async refreshBachsDestination(
    event: Extract<NormalizedProviderEvent, { kind: 'payout_destination' }>,
    bachs: Pick<BachsProvider, 'environment'> &
      Partial<
        Pick<
          BachsProvider,
          'name' | 'payoutDestinationStatus' | 'payoutCapability'
        >
      >,
  ): Promise<string> {
    const { db } = this.database;
    const { environment } = bachs;
    const known = await findPaymentAccountByReference(db, {
      provider: 'bachs',
      environment,
      providerAccountReference: event.accountReference,
    });
    if (!known) {
      if (
        await isArchivedAccountReference(db, {
          provider: 'bachs',
          environment,
          reference: event.accountReference,
        })
      ) {
        this.logger?.warn({ event: 'payment_account.archived_event' });
        return 'ignored';
      }
      return this.unknownBachsAccount(event, environment);
    }
    // Business destinations are not read back today (spec non-goal): re-read from the Money section.
    // An organisation's account has no person's bank to read back either.
    if (known.profileId === null) return 'ignored';
    if (!bachs.name || !bachs.payoutDestinationStatus)
      return this.unmatchedBachs(event);
    const current = await getPayoutDestination(db, {
      provider: 'bachs',
      profileId: known.profileId,
    });
    // A stale event, or the bank was replaced since: only the current bank is read back.
    if (current?.destinationRef !== event.destinationReference)
      return 'ignored';
    await refreshPendingDestination(
      db,
      {
        name: bachs.name,
        payoutDestinationStatus: (accountRef, destinationRef) =>
          bachs.payoutDestinationStatus!(accountRef, destinationRef),
      },
      {
        profileId: known.profileId,
        accountReference: event.accountReference,
        log: (entry) => this.logger?.warn(entry),
      },
    );
    // An approved bank may be the last step of a You collect check, as on an account event. Its
    // failures are logged and left for the sweep (settleCollect never throws).
    await this.settleCollect(known.profileId, event.accountReference, bachs);
    void this.publishLive({
      to: { profile: known.profileId },
      type: 'payments.changed',
    });
    return 'destination_refreshed';
  }

  /**
   * The partner documents `app.deauthorized` for app connections TipMe doesn't use, so staff look
   * at one if it ever comes (spec 2026-12-11). One issue per authorization; the log has ids only.
   */
  private async flagAppDeauthorized(
    event: Extract<NormalizedProviderEvent, { kind: 'app_deauthorized' }>,
    environment: BachsProvider['environment'],
  ): Promise<string> {
    const { db } = this.database;
    const known = event.accountReference
      ? await findPaymentAccountByReference(db, {
          provider: 'bachs',
          environment,
          providerAccountReference: event.accountReference,
          moved: true,
        })
      : null;
    await openIssue(db, {
      dedupeKey: `partner_app_deauthorized.${event.authorizationReference ?? event.eventId}`,
      kind: 'partner_app_deauthorized',
      subject: known?.profileId
        ? { profileId: known.profileId }
        : known?.businessId
          ? { businessId: known.businessId }
          : {},
      now: new Date(),
    });
    this.logger?.warn({
      event: 'webhook.app_deauthorized',
      provider: 'bachs',
      eventId: event.eventId,
      reason: event.reason,
    });
    return 'issue_opened';
  }

  /**
   * You collect (plan Task 13, P12): a recipient whose bank check hasn't finished is checked again
   * (a bank under review read, the capability read), and verified once both say so, which releases
   * their shares. Anyone else goes on as Task 8 has it. A failure is left for the next event or
   * visit, never a reason to refuse the delivery.
   */
  private async settleCollect(
    profileId: string,
    accountReference: string,
    accounts: Partial<
      Pick<
        BachsProvider,
        'name' | 'payoutCapability' | 'payoutDestinationStatus'
      >
    >,
  ): Promise<void> {
    const { db } = this.database;
    const { name, payoutCapability, payoutDestinationStatus } = accounts;
    try {
      const facts = await collectBankFacts(db, profileId);
      if (
        facts.mode === 'collect' &&
        !facts.verifiedAt &&
        name &&
        payoutCapability &&
        payoutDestinationStatus
      ) {
        await settleCollectVerification(db, {
          profileId,
          provider: {
            name,
            payoutCapability: (ref) => payoutCapability.call(accounts, ref),
            payoutDestinationStatus: (ref, dest) =>
              payoutDestinationStatus.call(accounts, ref, dest),
          },
          accountReference,
          sealing: this.sealing,
          now: new Date(),
          log: (entry) => this.logger?.warn(entry),
        });
        return;
      }
    } catch (error) {
      this.logger?.warn({
        event: 'collect_bank.settle_failed',
        error: error instanceof Error ? error.name : 'unknown',
      });
      return;
    }
    await this.releaseCollectShares(profileId, accountReference, accounts);
  }

  /**
   * You collect (plan Task 8, spec §5): a recipient's held shares start moving once their account
   * can receive transfers. The event only triggers it: the account's `transfers` capability is read
   * now, and that answer decides, so an older event delivered after a newer one can't release
   * shares the account can't take. Only worth the read with shares waiting. A failure is left for
   * the worker's sweep (it releases them after their wait), never a reason to refuse the delivery.
   */
  private async releaseCollectShares(
    profileId: string,
    accountReference: string,
    accounts: Partial<Pick<BachsProvider, 'payoutCapability'>>,
  ): Promise<void> {
    if (!accounts.payoutCapability) return;
    const { db } = this.database;
    try {
      if (!(await hasWaitingCollectTransfers(db, profileId))) return;
      const { status } = await accounts.payoutCapability(accountReference);
      if (status !== 'active') return;
      await releaseWaitingTransfers(db, { profileId, now: new Date() });
    } catch (error) {
      this.logger?.warn({
        event: 'collect_transfers.release_failed',
        error: error instanceof Error ? error.name : 'unknown',
      });
    }
  }

  /**
   * An account event for a reference TipMe has no account for. The partner sends account events
   * while an account is still being created, before the onboarding request has saved its
   * reference; while any setup in this environment is in flight the event is refused as
   * retryable, so it comes back once the reference is saved and then matches normally.
   *
   * The partner's webhook docs (https://docs.bachs.io/guides/webhooks, read 15 Nov 2026): a
   * delivery succeeds only on a 2xx within 10 seconds; timeouts, 5xx, 408 and 429 are retried,
   * other 4xx are not. Up to 5 tries: retries about 1, 5, 15 and 60 minutes after each failed
   * one (the last about 80 minutes after the first), then it stops. So the controller answers
   * 503 (the same as a database outage).
   *
   * Otherwise the account is not one of ours (or its setup ended without one): the event is kept
   * for audit as `unknown_account`, which is not raised to staff, since it only ever triggers a
   * read-back and there is nothing for a person to do.
   */
  private async unknownBachsAccount(
    event: Extract<
      NormalizedProviderEvent,
      { kind: 'account' } | { kind: 'payout_destination' }
    >,
    environment: BachsProvider['environment'],
  ): Promise<string> {
    const { db } = this.database;
    if (
      await paymentAccountSetupInFlight(db, {
        provider: 'bachs',
        environment,
        claimedSince: new Date(Date.now() - ACCOUNT_SETUP_WINDOW_MS),
      })
    )
      throw new AccountSetupInFlightError();
    await recordUnmatchedEvent(db, {
      provider: 'bachs',
      providerEventId: event.eventId,
      eventType: event.eventType,
      payload: event,
      reason: 'unknown_account',
    });
    return 'unmatched';
  }

  private async unmatchedBachs(
    event: NormalizedProviderEvent,
  ): Promise<string> {
    await recordUnmatchedEvent(this.database.db, {
      provider: 'bachs',
      providerEventId: event.eventId,
      eventType: event.eventType,
      payload: event,
      reason: 'unknown_attempt',
    });
    return 'unmatched';
  }
}
