import { sign, type KeyObject } from 'node:crypto';
import type { StoreName, StoreSubscriptionState } from '@tipme/contracts';

/**
 * A subscription as its store describes it now (ADR-0019). Only ever built from the store's own answer
 * to TipMe's server; nothing in it comes from a phone.
 */
export interface StoreSubscription {
  store: StoreName;
  /** The subscription itself: Apple's first transaction id, or Google's purchase token. */
  reference: string;
  productId: string;
  /** A tester's or an app reviewer's purchase: no money moved. */
  sandbox: boolean;
  /** The page the app named when it asked to buy; null when it named none. */
  account: string | null;
  /** PENDING: Google is still waiting to be paid (cash, for one). Nothing is on yet. */
  state: StoreSubscriptionState | 'PENDING';
  startedAt: Date;
  paidUntil: Date;
  /** `paidUntil`, or the end of the store's own grace. */
  coveredUntil: Date;
  renews: boolean;
  /** The latest charge. The price is in thousandths, as Apple gives it, in the buyer's currency. */
  payment: {
    reference: string;
    priceMilli: bigint | null;
    currency: string | null;
  } | null;
  /** An older subscription this one took over from (Google makes a new token on signing up again). */
  replaces: string | null;
}

export interface StoreReader {
  store: StoreName;
  /**
   * What the store says about a purchase: null when it isn't a purchase of TipMe Pro in this app.
   * `sandbox`: whether test purchases count. Throws StoreUnavailableError when the store gave no
   * usable answer, which says nothing about the purchase.
   */
  read(
    purchase: string,
    options: { sandbox: boolean },
  ): Promise<StoreSubscription | null>;
  /** Tells the store it was delivered. Google refunds one nobody confirms in three days. */
  confirm(reference: string): Promise<void>;
}

/** The store didn't answer, or not usefully. The message never holds a purchase or a key. */
export class StoreUnavailableError extends Error {
  constructor(
    readonly store: StoreName,
    reason: string,
  ) {
    super(`${store} store unavailable: ${reason}`);
    this.name = 'StoreUnavailableError';
  }
}

const base64url = (value: object) =>
  Buffer.from(JSON.stringify(value)).toString('base64url');

export function signJwt(
  header: { alg: 'ES256' | 'RS256' } & Record<string, string>,
  claims: Record<string, string | number>,
  key: KeyObject,
): string {
  const body = `${base64url(header)}.${base64url(claims)}`;
  const signature = sign('sha256', Buffer.from(body), {
    key,
    ...(header.alg === 'ES256' ? { dsaEncoding: 'ieee-p1363' as const } : {}),
  });
  return `${body}.${signature.toString('base64url')}`;
}

const TIMEOUT_MS = 10_000;

/** One question to a store: its status and its JSON (null when it sent none). */
export async function askStore(
  store: StoreName,
  fetchImpl: typeof fetch,
  url: string,
  init: RequestInit,
): Promise<{ status: number; body: unknown }> {
  try {
    const response = await fetchImpl(url, {
      ...init,
      redirect: 'error',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const text = await response.text();
    let body: unknown = null;
    if (text !== '')
      try {
        body = JSON.parse(text);
      } catch {
        // Not JSON: the callers' own checks refuse it.
      }
    return { status: response.status, body };
  } catch {
    throw new StoreUnavailableError(store, 'no answer');
  }
}
