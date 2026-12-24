import { randomBytes, randomInt } from 'node:crypto';
import type { Redis } from 'ioredis';
import { browserPaymentKey, browserSecretKey, paymentKey } from './keys.js';

// The pretend partner's side of its browser script (own checkout): what the real partner's servers
// keep for an embedded payment. Only the payment's secret reaches it. Dev and tests only.

/** What the script reads: as the partner's checkout object names it. */
export interface MockBrowserPayment {
  status: 'open' | 'succeeded';
  /** 18 decimals, as the partner writes it. */
  amount: string;
  currency: string;
  paymentMethods: string[];
  email: string | null;
  instructions: MockTransferInstructions | null;
}

export interface MockTransferInstructions {
  type: 'bank_transfer';
  bank: string;
  accountNumber: string;
  accountName: string;
  amount: string;
  currency: string;
  /** UTC, written without a zone, as the partner writes it. */
  expiresAt: string;
}

/** What a pretend card does: the script reads it from the number, which never leaves the browser. */
export const MOCK_CARDS = ['ok', 'declined', 'pin', 'otp'] as const;
export type MockCard = (typeof MOCK_CARDS)[number];

export interface MockBrowserPayments {
  /** The payment a secret pays; null for an unknown one. */
  read(
    secret: string,
  ): Promise<{ reference: string; payment: MockBrowserPayment } | null>;
  /** Saves the payer's email once; false when one is saved already. */
  saveEmail(reference: string, email: string): Promise<boolean>;
  /** The account to send to: the same one until it is cancelled. */
  startTransfer(
    reference: string,
    payment: MockBrowserPayment,
  ): Promise<MockTransferInstructions>;
  cancelTransfer(reference: string): Promise<void>;
}

/** The Redis rule since 21 Nov 2026: every key expires. Longer than a payment stays open. */
const TTL_SECONDS = 2 * 3600;

const decimals = (minor: string): string => {
  const padded = minor.padStart(3, '0');
  return `${padded.slice(0, -2)}.${padded.slice(-2)}${'0'.repeat(16)}`;
};

export const newMockSecret = (): string =>
  `mock_secret_pretend_${randomBytes(16).toString('hex')}`;

export function createMockBrowserPayments(
  redis: Redis,
  prefix: string,
): MockBrowserPayments & {
  remember(secret: string, reference: string): Promise<void>;
} {
  const extra = (reference: string) => browserPaymentKey(prefix, reference);
  const put = async (reference: string, field: string, value: string) => {
    const fresh = await redis.hsetnx(extra(reference), field, value);
    await redis.expire(extra(reference), TTL_SECONDS);
    return fresh === 1;
  };
  return {
    async remember(secret, reference) {
      await redis.set(
        browserSecretKey(prefix, secret),
        reference,
        'EX',
        TTL_SECONDS,
      );
    },
    async read(secret) {
      const reference = await redis.get(browserSecretKey(prefix, secret));
      if (!reference) return null;
      const [stored, own] = await Promise.all([
        redis.hgetall(paymentKey(prefix, reference)),
        redis.hgetall(extra(reference)),
      ]);
      if (!stored['amountMinor'] || !stored['currency']) return null;
      const instructions = own['instructions'];
      return {
        reference,
        payment: {
          status: stored['status'] === 'succeeded' ? 'succeeded' : 'open',
          amount: decimals(stored['amountMinor']),
          currency: stored['currency'],
          paymentMethods: (stored['methods'] ?? 'card').split(','),
          email: own['email'] ?? null,
          instructions: instructions
            ? (JSON.parse(instructions) as MockTransferInstructions)
            : null,
        },
      };
    },
    saveEmail: (reference, email) => put(reference, 'email', email),
    async startTransfer(reference, payment) {
      const stored = await redis.hget(
        paymentKey(prefix, reference),
        'expiresAt',
      );
      const made: MockTransferInstructions = {
        type: 'bank_transfer',
        bank: 'Pretend Bank',
        accountNumber: `00${randomInt(10_000_000, 99_999_999)}`,
        accountName: 'PRETEND PAYMENTS',
        amount: payment.amount,
        currency: payment.currency,
        expiresAt: (
          stored ?? new Date(Date.now() + 30 * 60_000).toISOString()
        ).replace(/Z$/, ''),
      };
      if (await put(reference, 'instructions', JSON.stringify(made)))
        return made;
      const kept = await redis.hget(extra(reference), 'instructions');
      return kept ? (JSON.parse(kept) as MockTransferInstructions) : made;
    },
    async cancelTransfer(reference) {
      await redis.hdel(extra(reference), 'instructions');
    },
  };
}
