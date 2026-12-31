import { createPrivateKey } from 'node:crypto';
import { z } from 'zod';
import {
  askStore,
  signJwt,
  StoreUnavailableError,
  type StoreReader,
  type StoreSubscription,
} from './store.js';

/**
 * The App Store Server API ("Get All Subscription Statuses"). The answer comes over TLS from Apple's
 * own address, so its signed parts are read, not checked again.
 */
const PRODUCTION = 'https://api.storekit.apple.com';
const SANDBOX = 'https://api.storekit-sandbox.apple.com';

/** Not found, for good: no such account, purchase or original purchase. The even ones say "try again". */
const NOT_FOUND: ReadonlySet<number> = new Set([4040001, 4040005, 4040010]);

const statusSchema = z.object({
  environment: z.enum(['Production', 'Sandbox']),
  bundleId: z.string(),
  data: z.array(
    z.object({
      lastTransactions: z.array(
        z.object({
          status: z.number().int(),
          signedTransactionInfo: z.string(),
          signedRenewalInfo: z.string(),
        }),
      ),
    }),
  ),
});
const time = z
  .number()
  .int()
  .positive()
  .max(8_640_000_000_000_000)
  .transform((value) => new Date(value));
const transactionSchema = z.object({
  transactionId: z.string().min(1),
  originalTransactionId: z.string().min(1),
  productId: z.string(),
  bundleId: z.string(),
  purchaseDate: time,
  expiresDate: time,
  revocationDate: z.number().optional(),
  appAccountToken: z.string().optional(),
  inAppOwnershipType: z.string().optional(),
  price: z.number().int().nonnegative().optional(),
  currency: z
    .string()
    .regex(/^[A-Z]{3}$/)
    .optional(),
});
const renewalSchema = z.object({
  autoRenewStatus: z.number().int().optional(),
  gracePeriodExpiresDate: time.optional(),
});

const payloadOf = (jws: string): unknown => {
  try {
    return JSON.parse(
      Buffer.from(jws.split('.')[1] ?? '', 'base64url').toString('utf8'),
    );
  } catch {
    return null;
  }
};

export function createAppleStore(options: {
  issuerId: string;
  keyId: string;
  /** The .p8 file's contents. */
  privateKey: string;
  bundleId: string;
  productId: string;
  fetchImpl?: typeof fetch;
  now?: () => Date;
}): StoreReader {
  const { bundleId, productId } = options;
  const key = createPrivateKey(options.privateKey);
  const fetchImpl = options.fetchImpl ?? fetch;
  const now = options.now ?? (() => new Date());

  const ask = (origin: string, purchase: string) => {
    const iat = Math.floor(now().getTime() / 1000);
    const token = signJwt(
      { alg: 'ES256', kid: options.keyId, typ: 'JWT' },
      {
        iss: options.issuerId,
        iat,
        exp: iat + 300,
        aud: 'appstoreconnect-v1',
        bid: bundleId,
      },
      key,
    );
    return askStore(
      'apple',
      fetchImpl,
      `${origin}/inApps/v1/subscriptions/${purchase}`,
      { headers: { authorization: `Bearer ${token}` } },
    );
  };

  const parsed = <T>(schema: z.ZodType<T>, value: unknown): T => {
    const result = schema.safeParse(value);
    if (!result.success)
      throw new StoreUnavailableError('apple', 'unexpected answer');
    return result.data;
  };

  const subscriptionIn = (body: unknown): StoreSubscription | null => {
    const answer = parsed(statusSchema, body);
    if (answer.bundleId !== bundleId) return null;
    for (const item of answer.data.flatMap((group) => group.lastTransactions)) {
      const txn = parsed(
        transactionSchema,
        payloadOf(item.signedTransactionInfo),
      );
      if (
        txn.bundleId !== bundleId ||
        txn.productId !== productId ||
        // Pro is one page's: Family Sharing is off for it, and never counts.
        txn.inAppOwnershipType === 'FAMILY_SHARED'
      )
        continue;
      const renewal = parsed(renewalSchema, payloadOf(item.signedRenewalInfo));
      const state =
        txn.revocationDate !== undefined
          ? 'REVOKED'
          : (
              {
                1: 'ACTIVE',
                2: 'ENDED',
                3: 'RETRY',
                4: 'GRACE',
                5: 'REVOKED',
              } as const
            )[item.status];
      if (!state) throw new StoreUnavailableError('apple', 'unknown status');
      return {
        store: 'apple',
        reference: txn.originalTransactionId,
        productId: txn.productId,
        sandbox: answer.environment === 'Sandbox',
        account: txn.appAccountToken?.toLowerCase() ?? null,
        state,
        startedAt: txn.purchaseDate,
        paidUntil: txn.expiresDate,
        coveredUntil:
          state === 'GRACE' && renewal.gracePeriodExpiresDate
            ? renewal.gracePeriodExpiresDate
            : txn.expiresDate,
        renews: renewal.autoRenewStatus === 1,
        payment: {
          reference: txn.transactionId,
          priceMilli: txn.price === undefined ? null : BigInt(txn.price),
          currency: txn.currency ?? null,
        },
        replaces: null,
      };
    }
    return null;
  };

  return {
    store: 'apple',
    async read(purchase, { sandbox }) {
      if (!/^\d{1,64}$/.test(purchase)) return null;
      // The real store first: an app reviewer's purchase in the released app is a test one.
      let refused = false;
      for (const origin of sandbox ? [PRODUCTION, SANDBOX] : [PRODUCTION]) {
        const { status, body } = await ask(origin, purchase);
        if (status === 200) return subscriptionIn(body);
        // Until the app's first release the real store refuses its key, while the test store takes it.
        if (status === 401 && sandbox && origin === PRODUCTION) {
          refused = true;
          continue;
        }
        const code = z.object({ errorCode: z.number() }).safeParse(body);
        if (
          status !== 404 ||
          !code.success ||
          !NOT_FOUND.has(code.data.errorCode)
        )
          throw new StoreUnavailableError('apple', `status ${status}`);
      }
      if (refused) throw new StoreUnavailableError('apple', 'status 401');
      return null;
    },
    // The phone closes Apple's transaction itself, once TipMe has recorded it.
    confirm: () => Promise.resolve(),
  };
}
