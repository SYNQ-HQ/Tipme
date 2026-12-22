import {
  WEBHOOK_TEST_EVENT_TYPE,
  type ApiKeyMode,
  type PublicApiCheckout,
  type PublicApiEvent,
  type PublicApiEventType,
  type PublicApiPayout,
  type PublicApiTip,
} from '@tipme/contracts';
import type { Database, Tx } from '../client.js';
import { apiCheckoutsByIds, type ApiCheckoutRecord } from './api-checkouts.js';
import {
  apiPayoutsByIds,
  apiTipsByIds,
  type ApiPayoutRecord,
  type ApiTipRecord,
} from './api-reads.js';
import {
  testCheckoutsByPublicIds,
  testTipsByPublicIds,
  type TestCheckoutRecord,
  type TestTipRecord,
} from './developer-test.js';

/*
 * The public objects (spec 2026-12-16-public-api-design, "First public routes"; step 4) and the one
 * event view. The read routes, `GET /v1/events` and the webhook fan-out all render through here, so
 * a webhook body is byte for byte the event `GET /v1/events/{id}` shows (owner, 18 Dec 2026). Money as
 * minor-unit strings, ids prefixed, no UUID, email, phone, ledger line or bank detail. Messages only
 * when asked for (keys with `tips.messages:read`); a webhook body never asks.
 */

export function publicLiveTip(
  tip: ApiTipRecord,
  messages: boolean,
): PublicApiTip {
  return {
    object: 'tip',
    id: tip.publicId,
    mode: 'live',
    status: tip.status,
    page: tip.handle,
    amount: tip.amountMinor.toString(),
    fee: tip.feeMinor.toString(),
    business_share: tip.shareMinor.toString(),
    net: tip.netMinor.toString(),
    // Step 9: only on a tip made through an app's checkout, as on its checkout read.
    ...(tip.checkoutPublicId && !tip.keyPublicId
      ? {
          app_fee:
            tip.appFeeMinor && tip.appFeeMinor > 0n
              ? { amount: tip.appFeeMinor.toString(), currency: 'NGN' as const }
              : null,
        }
      : {}),
    currency: 'NGN',
    supporter_name: tip.supporterName,
    ...(messages ? { message: tip.message } : {}),
    source: tip.checkoutPublicId
      ? tip.keyPublicId
        ? 'api_key'
        : 'app'
      : 'tipme',
    tag: tip.tag,
    key: tip.keyPublicId,
    checkout: tip.checkoutPublicId,
    created_at: tip.createdAt.toISOString(),
    paid_at: tip.paidAt.toISOString(),
  };
}

export function publicTestTip(
  tip: TestTipRecord,
  messages: boolean,
): PublicApiTip {
  return {
    object: 'tip',
    id: tip.publicId,
    mode: 'test',
    status: 'paid',
    page: tip.handle,
    amount: tip.amountMinor.toString(),
    fee: tip.feeMinor.toString(),
    business_share: '0',
    net: tip.netMinor.toString(),
    // Step 9 (F5, round 4): an app's test tip carries its fee as test money, as live does.
    ...(tip.keyPublicId
      ? {}
      : {
          app_fee:
            tip.appFeeMinor && tip.appFeeMinor > 0n
              ? { amount: tip.appFeeMinor.toString(), currency: 'NGN' as const }
              : null,
        }),
    currency: 'NGN',
    supporter_name: tip.supporterName,
    ...(messages ? { message: tip.message } : {}),
    source: tip.keyPublicId ? 'api_key' : 'app',
    // A test checkout's tip never came through a tip link.
    tag: null,
    key: tip.keyPublicId,
    checkout: tip.checkoutPublicId,
    created_at: tip.createdAt.toISOString(),
    paid_at: tip.createdAt.toISOString(),
  };
}

export function publicPayout(payout: ApiPayoutRecord): PublicApiPayout {
  return {
    object: 'payout',
    id: payout.publicId,
    mode: 'live',
    status: payout.status,
    amount: payout.amountMinor.toString(),
    fee: payout.feeMinor.toString(),
    currency: 'NGN',
    created_at: payout.createdAt.toISOString(),
    paid_at: payout.paidAt?.toISOString() ?? null,
  };
}

export function publicLiveCheckout(
  record: ApiCheckoutRecord,
  webOrigin: string,
): PublicApiCheckout {
  return {
    object: 'checkout',
    id: record.publicId,
    mode: 'live',
    status: record.status,
    page: record.handle,
    amount: record.amountMinor.toString(),
    currency: 'NGN',
    supporter_name: record.supporterName,
    message: record.message,
    return_url: record.returnUrl,
    metadata: record.metadata,
    url: `${new URL(webOrigin).origin}/checkout/${record.publicId}`,
    expires_at: record.expiresAt.toISOString(),
    created_at: record.createdAt.toISOString(),
    tip: record.tipPublicId,
    // App fees (step 9): only on an app's checkout, so a key's reads and events are unchanged. The
    // fee fixed on the quote once the supporter pressed Pay; null before, and when none applies.
    ...(record.grantUuid
      ? {
          app_fee:
            record.quoteAppFeeMinor !== null && record.quoteAppFeeMinor > 0n
              ? {
                  amount: record.quoteAppFeeMinor.toString(),
                  currency: 'NGN' as const,
                }
              : null,
        }
      : {}),
  };
}

export function publicTestCheckout(
  record: TestCheckoutRecord,
  webOrigin: string,
): PublicApiCheckout {
  return {
    object: 'checkout',
    id: record.publicId,
    mode: 'test',
    status: record.status,
    page: record.handle,
    amount: record.amountMinor.toString(),
    currency: 'NGN',
    supporter_name: record.supporterName,
    message: record.message,
    return_url: record.returnUrl,
    metadata: record.metadata,
    url: `${new URL(webOrigin).origin}/test-checkout/${record.publicId}`,
    expires_at: record.expiresAt.toISOString(),
    created_at: record.createdAt.toISOString(),
    tip: record.tipPublicId,
    // Step 9 (F5, round 4): only on an app's checkout. Test money, fixed when it was made.
    ...(record.grantUuid
      ? {
          app_fee:
            record.appFeeMinor && record.appFeeMinor > 0n
              ? {
                  amount: record.appFeeMinor.toString(),
                  currency: 'NGN' as const,
                }
              : null,
        }
      : {}),
  };
}

/** A checkout inside an event: its message only for keys that may read messages. */
export const eventCheckout = (
  checkout: PublicApiCheckout,
  messages: boolean,
): PublicApiCheckout => (messages ? checkout : { ...checkout, message: null });

/** The event envelope, its keys in this one order (what a webhook signs is these bytes). */
export function publicEvent(
  event: { publicId: string; type: PublicApiEventType; createdAt: Date },
  mode: ApiKeyMode,
  object: PublicApiEvent['data']['object'],
): PublicApiEvent {
  return {
    object: 'event',
    id: event.publicId,
    mode,
    type: event.type,
    created_at: event.createdAt.toISOString(),
    data: { object },
  };
}

/** "Send a test event" (step 6a): the same envelope, with no object. Test mode only. */
export function webhookPingEvent(event: { publicId: string; createdAt: Date }) {
  return {
    object: 'event' as const,
    id: event.publicId,
    mode: 'test' as const,
    type: WEBHOOK_TEST_EVENT_TYPE,
    created_at: event.createdAt.toISOString(),
    data: { object: null },
  };
}

export interface EventViewOptions {
  /** Whether messages are shown (a key with `tips.messages:read`); never for a webhook body. */
  withMessages: boolean;
  /** Where hosted checkouts live (a checkout's `url`). */
  webOrigin: string;
}

/** A live event and its internal links to its object. */
export interface LiveEventRef {
  publicId: string;
  type: string;
  tipId: string | null;
  payoutId: string | null;
  checkoutId: string | null;
  createdAt: Date;
}

/** A test event; its object is found by its public id. */
export interface TestEventRef {
  publicId: string;
  type: string;
  objectId: string;
  createdAt: Date;
}

/**
 * One account's live events, each with its object as it stands now, in the order given; null where
 * the object is gone (the caller leaves such an event out).
 */
export async function renderLiveEvents(
  db: Database | Tx,
  userId: string,
  events: readonly LiveEventRef[],
  { withMessages, webOrigin }: EventViewOptions,
): Promise<(PublicApiEvent | null)[]> {
  const ids = (pick: (e: LiveEventRef) => string | null) =>
    events.flatMap((event) => {
      const id = pick(event);
      return id ? [id] : [];
    });
  // One after another, never Promise.all: the fan-out passes a single transaction client, and pg
  // refuses (from pg@9; a deprecation warning before) a query started while another is running.
  const tips = await apiTipsByIds(
    db,
    userId,
    ids((e) => e.tipId),
    { withMessage: withMessages },
  );
  const payouts = await apiPayoutsByIds(
    db,
    userId,
    ids((e) => e.payoutId),
  );
  const checkouts = await apiCheckoutsByIds(
    db,
    userId,
    ids((e) => e.checkoutId),
  );
  const tipOf = new Map(tips.map((tip) => [tip.uuid, tip]));
  const payoutOf = new Map(payouts.map((payout) => [payout.uuid, payout]));
  const checkoutOf = new Map(checkouts.map((c) => [c.uuid, c]));
  return events.map((event) => {
    const tip = event.tipId ? tipOf.get(event.tipId) : undefined;
    const payout = event.payoutId ? payoutOf.get(event.payoutId) : undefined;
    const checkout = event.checkoutId
      ? checkoutOf.get(event.checkoutId)
      : undefined;
    const object = tip
      ? publicLiveTip(tip, withMessages)
      : payout
        ? publicPayout(payout)
        : checkout
          ? eventCheckout(publicLiveCheckout(checkout, webOrigin), withMessages)
          : null;
    // A type a later step records goes out under its own name: the envelope never checks it.
    const type = event.type as PublicApiEventType;
    return object ? publicEvent({ ...event, type }, 'live', object) : null;
  });
}

/**
 * One account's test events, each with its object as it stands now, in the order given; null where
 * the object is gone (test checkouts and tips are kept 30 days).
 */
export async function renderTestEvents(
  db: Database | Tx,
  userId: string,
  events: readonly TestEventRef[],
  { withMessages, webOrigin }: EventViewOptions,
): Promise<(PublicApiEvent | null)[]> {
  const objectIds = (prefix: string) =>
    events.filter((e) => e.type.startsWith(prefix)).map((e) => e.objectId);
  // One after another on a single transaction client (see renderLiveEvents).
  const tips = await testTipsByPublicIds(db, userId, objectIds('tip.'), {
    withMessage: withMessages,
  });
  const checkouts = await testCheckoutsByPublicIds(
    db,
    userId,
    objectIds('checkout.'),
  );
  const tipOf = new Map(tips.map((tip) => [tip.publicId, tip]));
  const checkoutOf = new Map(checkouts.map((c) => [c.publicId, c]));
  return events.map((event) => {
    const tip = event.type.startsWith('tip.')
      ? tipOf.get(event.objectId)
      : undefined;
    const checkout = event.type.startsWith('checkout.')
      ? checkoutOf.get(event.objectId)
      : undefined;
    const object = tip
      ? publicTestTip(tip, withMessages)
      : checkout
        ? eventCheckout(publicTestCheckout(checkout, webOrigin), withMessages)
        : null;
    const type = event.type as PublicApiEventType;
    return object ? publicEvent({ ...event, type }, 'test', object) : null;
  });
}
