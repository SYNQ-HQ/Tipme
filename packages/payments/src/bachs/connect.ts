import { createHash } from 'node:crypto';
import { BachsApiError } from './errors.js';

/**
 * The partner's new Connect: from 17 Dec 2026, 22:59 UTC every platform is on it, and a platform
 * can be switched earlier on request (https://docs.bachs.io/connect/migrate/overview.md).
 * Owner, 11 Dec 2026: send the old format first and, only on a documented refusal, the same
 * request in the new format; no saved "switched" flag. Remove the old format once the partner
 * confirms the switch.
 */

/** A refused old-format call: it created nothing (https://docs.bachs.io/connect/migrate/changes.md). */
const OLD_FORMAT_REFUSALS = new Set([
  'configuration_not_used',
  'capability_renamed',
]);

function refusedWith(error: unknown, codes: ReadonlySet<string>): boolean {
  return (
    error instanceof BachsApiError &&
    error.statusCode === 400 &&
    codes.has(error.providerCode?.toLowerCase() ?? '')
  );
}

export function isOldFormatRefusal(error: unknown): boolean {
  return refusedWith(error, OLD_FORMAT_REFUSALS);
}

const SELLER_LINK_REFUSALS = new Set(['onboarding_link_is_for_sellers']);

/** An onboarding link asked for an account that only receives money (a payout-only account). */
export function isSellerLinkRefusal(error: unknown): boolean {
  return refusedWith(error, SELLER_LINK_REFUSALS);
}

/**
 * A fresh key for the new format, used only after the partner replayed a refusal for the original
 * key: a key holding a refusal created nothing. Within the partner's 255 characters, and distinct
 * for long keys (a hash of the whole key instead of a cut).
 */
export function newConnectKey(key: string): string {
  if (key.length <= 252) return `${key}.c2`;
  const digest = createHash('sha256').update(key).digest('hex').slice(0, 12);
  return `${key.slice(0, 240)}.c2${digest}`;
}

export type ConnectNote = (
  message: string,
  fields: Record<string, string>,
) => void;

/** The same warning the payouts code writes when no note hook is given. */
function warnNote(message: string, fields: Record<string, string>): void {
  process.emitWarning(message, {
    code: 'TIPME_PAYMENTS_NOTE',
    detail: JSON.stringify(fields),
  });
}

/**
 * Runs the old-format call; on a refusal named by `isRefusal`, notes it and runs the new-format
 * call once. Any other error, and the new call's own error, reach the caller unchanged.
 */
export async function withNewConnectFallback<T>(
  operation: string,
  oldCall: () => Promise<T>,
  newCall: () => Promise<T>,
  onNote: ConnectNote = warnNote,
  isRefusal: (error: unknown) => boolean = isOldFormatRefusal,
  message = 'The partner refused the old Connect format; sent the new one',
): Promise<T> {
  try {
    return await oldCall();
  } catch (error) {
    if (!isRefusal(error)) throw error;
    onNote(message, { operation });
    return newCall();
  }
}

/**
 * A keyed write (account create, payout setup): the old format under `key`, then on refusal the
 * new format under the SAME key. If an earlier unanswered call already did the write, the partner
 * replays it or reports a conflict (an unknown outcome), never a second account. Only if the
 * partner replays the refusal itself (the key holds a refusal, so nothing was created under it) is
 * the new format sent under a fresh key. Keep this when the old format is removed: a write that
 * went out under the fresh key must be asked again under it.
 */
export function keyedWithNewConnect<T>(
  operation: string,
  key: string,
  send: (key: string, format: 'old' | 'new') => Promise<T>,
  onNote: ConnectNote = warnNote,
): Promise<T> {
  return withNewConnectFallback(
    operation,
    () => send(key, 'old'),
    async () => {
      try {
        return await send(key, 'new');
      } catch (error) {
        if (!isOldFormatRefusal(error)) throw error;
        onNote(
          'The partner kept the refusal against this key; sent a fresh key',
          {
            operation,
          },
        );
        return send(newConnectKey(key), 'new');
      }
    },
    onNote,
  );
}

/** New-Connect name first, then the old one (https://docs.bachs.io/connect/capabilities.md). */
export const CAPABILITY_NAMES = {
  ngnCard: ['ngn_card_payments', 'ngn_card_collection'],
  bankTransfer: ['ngn_bank_transfer_payments', 'bank_transfer'],
  payouts: ['payouts'],
  transfers: ['platform_transfers', 'transfers'],
} as const;

/** The status under the first name the account carries, or undefined. */
export function capabilityStatusOf(
  capabilities: Record<string, unknown> | undefined | null,
  names: readonly string[],
): string | undefined {
  for (const name of names) {
    const capability = capabilities?.[name];
    if (
      typeof capability === 'object' &&
      capability !== null &&
      'status' in capability &&
      typeof capability.status === 'string'
    )
      return capability.status;
  }
  return undefined;
}

/** What a receive-only account asks for in the new Connect: the old recipient persona's two. */
export const NEW_PAYOUT_CAPABILITIES = {
  payouts: { requested: true },
  platform_transfers: { requested: true },
} as const;

/** A direct account: NGN card and bank transfer payments, plus the payout pair. */
export const NEW_DIRECT_CAPABILITIES = {
  ngn_card_payments: { requested: true },
  ngn_bank_transfer_payments: { requested: true },
  ...NEW_PAYOUT_CAPABILITIES,
} as const;
