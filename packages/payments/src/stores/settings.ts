import { PRO_STORE_APP_ID, PRO_STORE_PRODUCTS } from '@tipme/contracts';
import { z } from 'zod';
import { createAppleStore } from './apple.js';
import { createGoogleStore } from './google.js';
import type { StoreReader } from './store.js';

/**
 * The keys TipMe's server reads the App Store and Google Play with (docs/runbooks/store-pro.md), shared
 * by the API and the worker. All optional: a store with no key sells nothing. The two files are pasted
 * as base64, so each is one line.
 */
export const storeSettingsShape = {
  APPLE_STORE_ISSUER_ID: z.string().optional(),
  APPLE_STORE_KEY_ID: z.string().optional(),
  // The .p8 file.
  APPLE_STORE_PRIVATE_KEY: z.string().optional(),
  // The service account's JSON file.
  GOOGLE_PLAY_SERVICE_ACCOUNT: z.string().optional(),
};
/**
 * The API's only: pages whose test purchases count in production, for the stores' own reviewers (they
 * buy with test accounts in the released app). Everywhere else every page's do.
 */
export const storeTestHandlesShape = {
  STORE_TEST_HANDLES: z
    .string()
    .default('')
    .transform((value) =>
      value
        .split(',')
        .map((handle) => handle.trim().toLowerCase().replace(/^@/, ''))
        .filter(Boolean),
    ),
};
export type StoreSettings = {
  [K in keyof typeof storeSettingsShape]?: string | undefined;
};
export type StoreReaders = Record<'apple' | 'google', StoreReader | null>;

const decoded = (value: string) =>
  Buffer.from(value, 'base64').toString('utf8');

/** Throws naming the setting that is missing or unusable, never its value. */
export function storeReaders(
  settings: StoreSettings,
  options: { fetchImpl?: typeof fetch } = {},
): StoreReaders {
  const {
    APPLE_STORE_ISSUER_ID: issuerId,
    APPLE_STORE_KEY_ID: keyId,
    APPLE_STORE_PRIVATE_KEY: appleKey,
    GOOGLE_PLAY_SERVICE_ACCOUNT: account,
  } = settings;
  let apple: StoreReader | null = null;
  if (issuerId || keyId || appleKey) {
    for (const [name, value] of [
      ['APPLE_STORE_ISSUER_ID', issuerId],
      ['APPLE_STORE_KEY_ID', keyId],
      ['APPLE_STORE_PRIVATE_KEY', appleKey],
    ] as const)
      if (!value)
        throw new Error(`${name} is needed with the other App Store settings`);
    try {
      apple = createAppleStore({
        issuerId: issuerId!,
        keyId: keyId!,
        privateKey: decoded(appleKey!),
        bundleId: PRO_STORE_APP_ID,
        productId: PRO_STORE_PRODUCTS.apple,
        ...options,
      });
    } catch {
      throw new Error('APPLE_STORE_PRIVATE_KEY is not a base64 .p8 key');
    }
  }
  let google: StoreReader | null = null;
  if (account)
    try {
      const file = z
        .object({ client_email: z.string().min(1), private_key: z.string() })
        .parse(JSON.parse(decoded(account)));
      google = createGoogleStore({
        clientEmail: file.client_email,
        privateKey: file.private_key,
        packageName: PRO_STORE_APP_ID,
        productId: PRO_STORE_PRODUCTS.google,
        ...options,
      });
    } catch {
      throw new Error(
        'GOOGLE_PLAY_SERVICE_ACCOUNT is not a base64 service account file',
      );
    }
  return { apple, google };
}
