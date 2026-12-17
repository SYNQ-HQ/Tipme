import {
  PUBLIC_API_EVENT_TYPES,
  type PublicApiCheckout,
  type PublicApiEvent,
  type PublicApiEventType,
  type PublicApiPayout,
  type PublicApiScope,
  type PublicApiTip,
} from '@tipme/contracts';
import type {
  ApiPayoutRecord,
  ApiTipRecord,
  TestTipRecord,
} from '@tipme/database';
import { PublicApiException } from './errors.js';

/*
 * The public objects the read routes answer with (spec "First public routes"; step 4): money as
 * minor-unit strings, ids prefixed, no UUID, email, phone, ledger line or bank detail. Messages only
 * for keys with `tips.messages:read`.
 */

export const withMessages = (scopes: readonly PublicApiScope[]): boolean =>
  scopes.includes('tips.messages:read');

/**
 * The events a key may read: each needs the scope that reads its object (`tip.*` tips:read,
 * `payout.*` payouts:read, `checkout.*` checkouts:write), so `events:read` never widens a key.
 */
export function readableEventTypes(
  scopes: readonly PublicApiScope[],
): PublicApiEventType[] {
  return PUBLIC_API_EVENT_TYPES.filter((type) =>
    type.startsWith('tip.')
      ? scopes.includes('tips:read')
      : type.startsWith('payout.')
        ? scopes.includes('payouts:read')
        : scopes.includes('checkouts:write'),
  );
}

/** A cursor that names nothing of this account's in this mode. */
export const badCursor = () =>
  new PublicApiException('VALIDATION_FAILED', { fields: ['cursor'] });

/** Events are kept and shown for 30 days (spec "First public routes"). */
export const EVENT_WINDOW_MS = 30 * 86_400_000;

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
    currency: 'NGN',
    supporter_name: tip.supporterName,
    ...(messages ? { message: tip.message } : {}),
    source: tip.checkoutPublicId ? 'api_key' : 'tipme',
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
    currency: 'NGN',
    supporter_name: tip.supporterName,
    ...(messages ? { message: tip.message } : {}),
    source: 'api_key',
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

/** A checkout inside an event: its message only for keys that may read messages. */
export const eventCheckout = (
  checkout: PublicApiCheckout,
  messages: boolean,
): PublicApiCheckout => (messages ? checkout : { ...checkout, message: null });

export function publicEvent(
  event: {
    publicId: string;
    type: PublicApiEventType;
    createdAt: Date;
  },
  mode: 'live' | 'test',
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
