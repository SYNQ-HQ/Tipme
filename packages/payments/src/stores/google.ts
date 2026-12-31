import { z } from 'zod';
import { googleAccess } from './google-access.js';
import {
  askStore,
  StoreUnavailableError,
  type StoreReader,
  type StoreSubscription,
} from './store.js';

/** The Google Play Developer API (`purchases.subscriptionsv2`). */
const API =
  'https://androidpublisher.googleapis.com/androidpublisher/v3/applications';

const time = z.iso
  .datetime({ offset: true })
  .transform((value) => new Date(value));
const accountIds = z
  .object({ obfuscatedExternalAccountId: z.string().optional() })
  .optional();
const subscriptionSchema = z.object({
  subscriptionState: z.string(),
  // Google leaves it out while a purchase waits to be paid.
  startTime: time.optional(),
  linkedPurchaseToken: z.string().optional(),
  testPurchase: z.object({}).optional(),
  externalAccountIdentifiers: accountIds,
  // Signed up again from Google Play, not the app: whose it was before. Gone once it is confirmed.
  outOfAppPurchaseContext: z
    .object({
      expiredExternalAccountIdentifiers: accountIds,
      expiredPurchaseToken: z.string().optional(),
    })
    .optional(),
  lineItems: z.array(
    z.object({
      productId: z.string(),
      expiryTime: time.optional(),
      latestSuccessfulOrderId: z.string().optional(),
      autoRenewingPlan: z
        .object({
          autoRenewEnabled: z.boolean().optional(),
          recurringPrice: z
            .object({
              currencyCode: z.string().regex(/^[A-Z]{3}$/),
              units: z
                .string()
                .regex(/^\d{1,15}$/)
                .default('0'),
              nanos: z.number().int().min(0).max(999_999_999).default(0),
            })
            .optional(),
        })
        .optional(),
    }),
  ),
});

const STATES = {
  SUBSCRIPTION_STATE_ACTIVE: 'ACTIVE',
  SUBSCRIPTION_STATE_IN_GRACE_PERIOD: 'GRACE',
  SUBSCRIPTION_STATE_ON_HOLD: 'RETRY',
  SUBSCRIPTION_STATE_PAUSED: 'RETRY',
  SUBSCRIPTION_STATE_EXPIRED: 'ENDED',
  SUBSCRIPTION_STATE_PENDING: 'PENDING',
  SUBSCRIPTION_STATE_PENDING_PURCHASE_CANCELED: 'ENDED',
} as const;

export function createGoogleStore(options: {
  clientEmail: string;
  privateKey: string;
  packageName: string;
  productId: string;
  fetchImpl?: typeof fetch;
  now?: () => Date;
}): StoreReader {
  const { packageName, productId } = options;
  const fetchImpl = options.fetchImpl ?? fetch;
  const now = options.now ?? (() => new Date());
  const accessToken = googleAccess({
    clientEmail: options.clientEmail,
    privateKey: options.privateKey,
    scope: 'https://www.googleapis.com/auth/androidpublisher',
    fetchImpl,
    now,
  });

  const ask = async (path: string, init: RequestInit = {}) =>
    askStore('google', fetchImpl, `${API}/${packageName}/purchases/${path}`, {
      ...init,
      headers: {
        ...(init.body ? { 'content-type': 'application/json' } : {}),
        authorization: `Bearer ${await accessToken()}`,
      },
    });

  return {
    store: 'google',
    async read(purchase, { sandbox }): Promise<StoreSubscription | null> {
      if (!/^[\w.-]{10,1000}$/.test(purchase)) return null;
      const { status, body } = await ask(`subscriptionsv2/tokens/${purchase}`);
      // Made up, never ours, or over for so long that Google has dropped it.
      if (status === 400 || status === 404 || status === 410) return null;
      const answer = subscriptionSchema.safeParse(body);
      if (status !== 200 || !answer.success)
        throw new StoreUnavailableError('google', `status ${status}`);
      const sub = answer.data;
      if (sub.testPurchase && !sandbox) return null;
      const line = sub.lineItems.find((item) => item.productId === productId);
      if (!line) return null;
      const paidUntil = line.expiryTime ?? now();
      const state =
        sub.subscriptionState === 'SUBSCRIPTION_STATE_CANCELED'
          ? // It won't renew, but what was paid for still counts.
            paidUntil > now()
            ? 'ACTIVE'
            : 'ENDED'
          : STATES[sub.subscriptionState as keyof typeof STATES];
      if (!state) throw new StoreUnavailableError('google', 'unknown state');
      const price = line.autoRenewingPlan?.recurringPrice;
      const before = sub.outOfAppPurchaseContext;
      return {
        store: 'google',
        reference: purchase,
        productId,
        sandbox: sub.testPurchase !== undefined,
        account:
          sub.externalAccountIdentifiers?.obfuscatedExternalAccountId ??
          before?.expiredExternalAccountIdentifiers
            ?.obfuscatedExternalAccountId ??
          null,
        state,
        startedAt: sub.startTime ?? now(),
        paidUntil,
        coveredUntil: paidUntil,
        renews: line.autoRenewingPlan?.autoRenewEnabled === true,
        payment: line.latestSuccessfulOrderId
          ? {
              reference: line.latestSuccessfulOrderId,
              priceMilli: price
                ? BigInt(price.units) * 1000n +
                  BigInt(Math.floor(price.nanos / 1_000_000))
                : null,
              currency: price?.currencyCode ?? null,
            }
          : null,
        replaces:
          sub.linkedPurchaseToken ?? before?.expiredPurchaseToken ?? null,
      };
    },
    async confirm(reference) {
      const { status } = await ask(
        `subscriptions/${productId}/tokens/${reference}:acknowledge`,
        { method: 'POST', body: '{}' },
      );
      if (status !== 200 && status !== 204)
        throw new StoreUnavailableError('google', `confirm status ${status}`);
    },
  };
}
