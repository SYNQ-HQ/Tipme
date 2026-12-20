import {
  PUBLIC_API_EVENT_TYPES,
  type PublicApiEventType,
  type PublicApiScope,
} from '@tipme/contracts';
import { PublicApiException } from './errors.js';

/*
 * What the read routes share (spec "First public routes"; step 4). The public objects themselves are
 * rendered by @tipme/database (api-event-views.ts), which the webhook fan-out uses too. Messages only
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
    // Sent only to the app whose connection ended (step 8); never in the events tables.
    type === 'app.authorization.revoked'
      ? false
      : type.startsWith('tip.')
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
