import {
  Body,
  Controller,
  Get,
  Inject,
  NotFoundException,
  Param,
  Post,
  Req,
} from '@nestjs/common';
import {
  hostedCheckoutPaySchema,
  type ApiDataResponse,
  type HostedCheckoutPayment,
  type HostedCheckoutView,
} from '@tipme/contracts';
import {
  API_CHECKOUT_ID,
  apiCheckoutIntentKey,
  apiCheckoutGrantStopped,
  apiCheckoutKeyRevoked,
  appCardTestingPause,
  cardTestingPause,
  claimApiCheckout,
  featureOn,
  findApiCheckout,
  hostedAppFeeOf,
  OperationError,
  releaseApiCheckoutClaim,
  type ApiCheckoutRecord,
} from '@tipme/database';
import type { Request } from 'express';
import type { Redis } from 'ioredis';
import { randomUUID } from 'node:crypto';
import { API_CONFIG, type ApiConfig } from '../config.js';
import { CheckoutService } from '../checkout/checkout.service.js';
import { RateLimit } from '../checkout/rate-limit.guard.js';
import { CodedHttpException } from '../http/coded.exception.js';
import { DatabaseProvider } from '../infra/database.js';
import { REDIS } from '../infra/infra.module.js';

/**
 * A press holds its checkout's lock for at most this long: past the payment partner's start timeout
 * (10 s) with room, so the lock never lapses while its press is still working.
 */
const PAY_LOCK_MS = 60_000;
/** How long a second press waits for the first before answering PAYMENT_IN_PROGRESS. */
const PAY_LOCK_WAIT_MS = 15_000;
const PAY_LOCK_POLL_MS = 100;
/** Deletes the lock only while it is still this press's. */
const RELEASE = `if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) end return 0`;

/** The return link: the registered URL with the checkout's id added, once there is an outcome. */
export function hostedReturnLinkOf(record: ApiCheckoutRecord): string | null {
  if (
    !record.returnUrl ||
    record.status === 'pending' ||
    record.status === 'paying'
  )
    return null;
  const url = new URL(record.returnUrl);
  url.searchParams.set('checkout_id', record.publicId);
  return url.toString();
}

export const viewOf = (
  record: ApiCheckoutRecord,
  /** App fees (step 9, F6): the app's fee shown before Pay, or null with none. */
  appFee: { appName: string; feeMinor: bigint } | null = null,
): HostedCheckoutView => ({
  status: record.status,
  amountMinor: record.amountMinor.toString(),
  currency: record.currency,
  recipientDisplayName: record.displayName,
  recipientHandle: record.handle,
  recipientAvatarPath: record.avatarPath,
  // A developer's checkout is for a person's own page (spec, owner 16 Dec 2026): no business page.
  recipientVerifiedBusiness: false,
  supporterName: record.supporterName,
  returnUrl: hostedReturnLinkOf(record),
  returnHost: record.returnUrl ? new URL(record.returnUrl).host : null,
  expiresAt: record.expiresAt.toISOString(),
  // Only once paid; the receipt's token stays in the tab that paid.
  tipId: record.receiptTipId,
  // Only on an app's checkout, so a key's page reads exactly as before.
  ...(record.grantUuid
    ? {
        appFee: appFee
          ? {
              appName: appFee.appName,
              feeMinor: appFee.feeMinor.toString(),
              totalMinor: (record.amountMinor + appFee.feeMinor).toString(),
            }
          : null,
      }
    : {}),
});

/**
 * TipMe's hosted page for public API live checkouts (spec 2026-12-16-public-api-design, "Checkouts:
 * hosted pending checkout"; step 3). The checkout holds no money until the supporter presses Pay here:
 * then the tip page's own checkout service makes the quote and the intent, from the supporter's
 * request and address, exactly as `/v1/tip-quotes` and `/v1/tip-intents` do. So the live payments
 * hold, the config gate, plan fees and waivers, quote expiry, the minimum, You collect routing and
 * its limits, the per-address limits and success only from the partner's signed events all apply
 * unchanged (spec "Checkout through the API: rules that apply unchanged"). Closed (404) while
 * `developer_api` is off. The checkout's 24-character id is the capability, as a hosted checkout link
 * is; the message and metadata are never shown here.
 */
@Controller('v1/hosted-checkouts')
export class HostedCheckoutController {
  constructor(
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
    @Inject(CheckoutService)
    private readonly checkout: Pick<CheckoutService, 'quote' | 'createIntent'>,
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(API_CONFIG) private readonly config: ApiConfig,
  ) {}

  private async open(): Promise<void> {
    if (!(await featureOn(this.database.db, 'developer_api')))
      throw new NotFoundException();
  }

  @Get(':id')
  @RateLimit('hosted_checkouts')
  async view(
    @Param('id') id: string,
  ): Promise<ApiDataResponse<HostedCheckoutView>> {
    await this.open();
    const record = await findApiCheckout(this.database.db, id);
    if (!record) throw new NotFoundException();
    return { data: viewOf(record, await this.appFeeOf(record)) };
  }

  /** App fees (step 9): what the page shows, priced as Pay's quote prices it (or that quote's). */
  private async appFeeOf(
    record: ApiCheckoutRecord,
  ): Promise<{ appName: string; feeMinor: bigint } | null> {
    if (record.grantUuid === null) return null;
    const db = this.database.db;
    return hostedAppFeeOf(db, record, {
      feesOn: await featureOn(db, 'developer_app_fees'),
      now: new Date(),
    });
  }

  /**
   * The supporter's Pay. The first press makes a quote and claims the checkout with it; every later
   * press (or a race's loser) uses the claimed quote, and the intent's idempotency key comes from the
   * checkout and that quote, so presses converge on one tip and one partner checkout. When today's
   * service refuses the intent and none exists for the quote, the claim is given back: an expired
   * quote is replaced once at once, anything else is answered as the tip page answers it.
   */
  @Post(':id/pay')
  @RateLimit('intents')
  async pay(
    @Param('id') id: string,
    @Req() request: Pick<Request, 'ip'>,
    @Body() body: unknown,
  ): Promise<ApiDataResponse<HostedCheckoutPayment>> {
    await this.open();
    if (!API_CHECKOUT_ID.test(id)) throw new NotFoundException();
    // Review I-2: the fee the page showed. An older page sends no body: only a payment with no
    // app fee goes ahead then.
    const parsed = hostedCheckoutPaySchema.safeParse(
      body && typeof body === 'object' ? body : {},
    );
    if (!parsed.success) throw new CodedHttpException(400, 'VALIDATION_FAILED');
    const shownFeeMinor = parsed.data.appFeeMinor ?? '0';
    // One press at a time per checkout (review of #526): a press may give its claim back only while
    // no other press can be writing an intent for the same quote, or one checkout could make two
    // tips. Every press, replays included, runs under this lock.
    const token = await this.lock(id);
    try {
      return await this.payLocked(id, request.ip, shownFeeMinor);
    } finally {
      await this.redis.eval(RELEASE, 1, this.lockKey(id), token).catch(() => 0);
    }
  }

  private lockKey(id: string): string {
    return `${this.config.QUEUE_PREFIX}:hosted-checkout-pay:${id}`;
  }

  /**
   * Waits up to PAY_LOCK_WAIT_MS for the checkout's Pay lock. Busy for longer: PAYMENT_IN_PROGRESS
   * (press again). Redis unreachable: refused, never run unlocked.
   */
  private async lock(id: string): Promise<string> {
    const token = randomUUID();
    const deadline = Date.now() + PAY_LOCK_WAIT_MS;
    for (;;) {
      let taken: string | null;
      try {
        taken = await this.redis.set(
          this.lockKey(id),
          token,
          'PX',
          PAY_LOCK_MS,
          'NX',
        );
      } catch {
        throw new CodedHttpException(503, 'DEPENDENCY_UNAVAILABLE');
      }
      if (taken === 'OK') return token;
      if (Date.now() >= deadline)
        throw new CodedHttpException(409, 'PAYMENT_IN_PROGRESS');
      await new Promise((resolve) => setTimeout(resolve, PAY_LOCK_POLL_MS));
    }
  }

  private async payLocked(
    id: string,
    ip: string | undefined,
    shownFeeMinor: string,
  ): Promise<ApiDataResponse<HostedCheckoutPayment>> {
    const db = this.database.db;
    let record = await findApiCheckout(db, id);
    if (!record) throw new NotFoundException();
    // A revoked key's checkouts, and a paused key's (card testing, spec "Abuse and security"), take
    // no new Pay. A checkout already paying keeps its one tip.
    // An OAuth grant's checkout (step 8): none once the grant is revoked or its app stopped, while
    // the `oauth_apps` switch is off (fix round 1, I-2), or while the app is paused on this account
    // for card testing (I-4).
    if (
      record.status === 'pending' &&
      (record.keyUuid !== null
        ? (await apiCheckoutKeyRevoked(db, record.keyUuid)) ||
          (await cardTestingPause(db, record.keyUuid, new Date()))
        : record.grantUuid === null ||
          !(await featureOn(db, 'oauth_apps')) ||
          (await apiCheckoutGrantStopped(db, record.grantUuid)) ||
          (await appCardTestingPause(db, record.grantUuid, new Date())))
    )
      throw new CodedHttpException(409, 'TIPPING_NOT_OPEN');
    for (let attempt = 0; ; attempt++) {
      if (record.status === 'pending') {
        // App fees (step 9): an app's checkout is quoted with its app, so the fee is fixed on the
        // quote. The page sent the fee it showed (review I-2).
        const feesOn =
          record.grantUuid !== null &&
          (await featureOn(db, 'developer_app_fees'));
        const quote = await this.checkout.quote(
          {
            handle: record.handle,
            amountMinor: record.amountMinor.toString(),
            currency: 'NGN',
          },
          record.grantUuid !== null && record.appUuid !== null
            ? {
                app: {
                  appId: record.appUuid,
                  grantId: record.grantUuid,
                  asked: record.appFeeAsked,
                  feesOn,
                },
              }
            : {},
        );
        // The supporter pays exactly what the page showed, or nothing (review of #526): the tip,
        // plus the app's fee the page showed and sent (review I-2). A fee that changed since (the
        // app's setting raised within what was allowed, the cap moved, the switch turned off, a
        // recipient decided) is refused; the page then reads again and shows the fee as it is.
        const shown = record.amountMinor.toString();
        const fee = quote.appFee?.feeMinor ?? '0';
        if (
          quote.tipMinor !== shown ||
          quote.payerTotalMinor !==
            (record.amountMinor + BigInt(fee)).toString()
        )
          throw new CodedHttpException(409, 'TIP_NOT_PAYABLE');
        if (fee !== shownFeeMinor)
          throw new CodedHttpException(409, 'APP_FEE_CHANGED');
        record =
          (await claimApiCheckout(db, id, quote.quoteId, new Date())).record ??
          null;
        if (!record) throw new NotFoundException();
      }
      if (record.status !== 'paying' || !record.quoteId)
        throw new CodedHttpException(409, 'TIP_NOT_PAYABLE');
      const quoteId = record.quoteId;
      try {
        const intent = await this.checkout.createIntent(
          {
            quoteId,
            // A developer's checkout is made for the page itself: no business member, no campaign,
            // no tip link tag.
            businessMemberId: undefined,
            campaign: undefined,
            tag: undefined,
            ...(record.message ? { message: record.message } : {}),
            ...(record.supporterName
              ? { payerDisplayLabel: record.supporterName }
              : {}),
          },
          apiCheckoutIntentKey(record),
          ip,
        );
        return { data: intent };
      } catch (error) {
        // An intent for the claimed quote is the checkout's tip, whatever this answer was. Under the
        // lock no other press can be writing one, so "none" here stays true.
        if (!(await releaseApiCheckoutClaim(db, id, quoteId))) throw error;
        const retry =
          attempt === 0 &&
          error instanceof OperationError &&
          error.code === 'QUOTE_EXPIRED';
        if (!retry) throw error;
        record = await findApiCheckout(db, id);
        if (!record) throw new NotFoundException();
      }
    }
  }
}
