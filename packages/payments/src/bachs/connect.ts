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
 * The retry's own key: the docs don't say whether a refusal is kept against its key, and a refusal
 * created nothing. Kept within the partner's 255 characters.
 */
export function newConnectKey(key: string): string {
  return `${key.slice(0, 252)}.c2`;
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
): Promise<T> {
  try {
    return await oldCall();
  } catch (error) {
    if (!isRefusal(error)) throw error;
    onNote('The partner refused the old Connect format; sent the new one', {
      operation,
    });
    return newCall();
  }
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
