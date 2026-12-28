import { useEffect, useState, useSyncExternalStore } from 'react';
import type { MyPro, StorePurchaseResult } from '@tipme/contracts';
import { STORE_CALLED } from '@/lib/pro-store';
import { apiFetch } from '@/lib/session-client';
import { demoOn } from '~/demo/mode';
import { demoShop } from '~/demo/shop';
import type { Plan } from '~/settings/plan-notices';
import {
  codeOf,
  PHONE_STORE,
  shop as phoneShop,
  type Bought,
  type Shop,
  type StorePrice,
} from './shop';

/**
 * Buying Pro in the app (ADR-0019): the phone's own store sells it, and nothing else does. What the phone
 * says was bought is only passed on. Our server asks the store, and until it says yes nothing here is
 * called done and the store is not told it was delivered, so it goes on offering it to us.
 */

/** "the App Store" or "Google Play", and the same to begin a sentence. */
export const STORE = STORE_CALLED[PHONE_STORE];
export const THE_STORE = STORE[0]!.toUpperCase() + STORE.slice(1);
export const MANAGE = `Manage in ${STORE}`;

export const shop = (): Shop => (demoOn() ? demoShop : phoneShop);

interface Buying {
  busy: 'buying' | 'restoring' | 'checking' | null;
  /**
   * What came of it. `done`: our server says it is paid. `checking`: the store has it and our server
   * couldn't answer yet. `waiting`: the store itself is waiting. Else words for the person.
   */
  said: 'done' | 'checking' | 'waiting' | { problem: string } | null;
}
const IDLE: Buying = { busy: null, said: null };
let now = IDLE;
const listeners = new Set<() => void>();
const set = (next: Partial<Buying>) => {
  now = { ...now, ...next };
  listeners.forEach((listener) => listener());
};
export const useBuying = (): Buying =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    () => now,
  );

type Outcome = 'done' | 'waiting' | 'ended' | 'elsewhere' | 'later';
const OUTCOMES: Record<string, Outcome> = {
  STORE_PURCHASE_PENDING: 'waiting',
  STORE_PURCHASE_ENDED: 'ended',
  STORE_PURCHASE_OTHER_ACCOUNT: 'elsewhere',
};
const NOTHING = `We didn’t find a subscription to restore from ${STORE}.`;
const ELSEWHERE = `${THE_STORE} says this subscription already pays for another TipMe page. Sign in to that page to use it, or cancel it in ${STORE} first.`;

/** One question to our server for each purchase, however often the store tells it. */
const asking = new Map<string, Promise<Outcome>>();
/** Another page's, so there is no use asking again by ourselves. */
const elsewhere = new Set<string>();
function ask(what: Bought): Promise<Outcome> {
  if (what.waiting) return Promise.resolve('waiting');
  const already = asking.get(what.id);
  if (already) return already;
  const answer = askServer(what).finally(() => asking.delete(what.id));
  asking.set(what.id, answer);
  return answer;
}
async function askServer(what: Bought): Promise<Outcome> {
  const result = await apiFetch<StorePurchaseResult>(
    '/v1/me/pro/store-purchases',
    { method: 'POST', body: { store: PHONE_STORE, purchase: what.id } },
  );
  const outcome = result.ok ? 'done' : (OUTCOMES[result.code] ?? 'later');
  if (outcome === 'elsewhere') elsewhere.add(what.id);
  if (outcome === 'done' || outcome === 'ended')
    // Not told now, the store offers it again and our server gives the same answer.
    await shop()
      .finish(what)
      .catch(() => undefined);
  return outcome;
}

/** The plan again, wherever it is on screen: the same signal as coming back to a page. */
const planChanged = () =>
  window.dispatchEvent(
    Object.assign(new Event('pageshow'), { persisted: true }),
  );

/** `asked`: the person is waiting for it. By itself, only good news and what is still owed are said. */
async function settle(found: readonly Bought[], asked: boolean) {
  if (asked) set({ busy: 'checking' });
  const outcomes = await Promise.all(found.map(ask));
  const is = (one: Outcome) => outcomes.includes(one);
  if (is('done')) {
    set({ busy: null, said: 'done' });
    planChanged();
  } else if (is('later') && (asked || now.said === 'checking'))
    set({ busy: null, said: 'checking' });
  else if (is('waiting')) set({ busy: null, said: 'waiting' });
  else if (asked)
    set({
      busy: null,
      said: { problem: is('elsewhere') ? ELSEWHERE : NOTHING },
    });
  else if (now.said === 'checking') set({ said: null });
}

function refused(code: string) {
  if (code === 'already-owned') return void restore(true);
  if (code === 'deferred-payment' || code === 'pending')
    return set({ busy: null, said: 'waiting' });
  // They closed the store's sheet, or it is already open.
  if (code === 'user-cancelled' || code === 'purchase-in-progress')
    return set({ busy: null });
  const problem = /^(iap-not-available|billing-unavailable)$/.test(code)
    ? `This phone can’t buy from ${STORE} right now. Check that you’re signed in to it.`
    : /^(network|service|remote)-/.test(code)
      ? `We couldn’t reach ${STORE}. Check your connection and try again.`
      : `${THE_STORE} couldn’t finish this. Please try again.`;
  set({ busy: null, said: { problem } });
}

/** Opens the store's own sheet. Two taps are one purchase. */
export async function getPro(account: string): Promise<void> {
  if (now.busy) return;
  set({ busy: 'buying', said: null });
  try {
    const found = await shop().buy(account);
    // The store may have told us first, by the listener below.
    if (now.busy !== 'buying') return;
    if (found.length > 0) await settle(found, true);
    else set({ busy: null });
  } catch (error) {
    if (now.busy === 'buying') refused(codeOf(error));
  }
}

/** "Restore a purchase": Pro bought before, on another phone or before the app was put back. */
export async function restore(already = false): Promise<void> {
  if (now.busy && !already) return;
  set({ busy: 'restoring', said: null });
  try {
    await settle(await shop().held(true), true);
  } catch (error) {
    refused(codeOf(error) === 'already-owned' ? 'unknown' : codeOf(error));
  }
}

/** What the store holds and our server may not know of: a payment it couldn't answer, a new phone. */
export async function sweep(free: boolean): Promise<void> {
  if (now.busy || !(free || now.said === 'checking')) return;
  const found = await shop()
    .held(false)
    .catch(() => []);
  const fresh = found.filter((one) => !elsewhere.has(one.id));
  if (fresh.length > 0) await settle(fresh, false);
}

/** Hears the store for as long as this person is signed in, and forgets what was said after. */
export function listen(): () => void {
  const stop = shop().listen({
    bought: (what) => void settle([what], now.busy === 'buying'),
    refused: (code) => {
      if (now.busy === 'buying') refused(code);
    },
  });
  return () => {
    stop();
    elsewhere.clear();
    set(IDLE);
  };
}

/** The page to buy Pro for, when this phone's store may sell it now; else null. */
export function sells(plan: Plan): { account: string } | null {
  const { pro, grace } = plan;
  if (!pro?.storeSales?.products[PHONE_STORE]) return null;
  const free = pro.plan === 'free' || grace;
  // Already paid, being taken from a card or a balance, or still being tried by a store.
  const taken =
    pro.source === 'staff' ||
    pro.next !== null ||
    plan.inStore !== null ||
    Boolean(plan.retrying) ||
    (plan.renewOn && !pro.autoRenew.refused) ||
    (pro.openPurchase !== null && pro.openPurchase.status !== 'PENDING');
  return free && !taken ? { account: pro.storeSales.account } : null;
}

/** The store's price: undefined while it is read, null when it can't be had. */
export function useStorePrice(on: boolean): StorePrice | null | undefined {
  const [price, setPrice] = useState<StorePrice | null>();
  useEffect(() => {
    if (!on) return;
    let current = true;
    const read = () =>
      void shop()
        .price()
        .catch(() => null)
        .then((found) => {
          if (current) setPrice((last) => found ?? last ?? null);
        });
    read();
    window.addEventListener('online', read);
    return () => {
      current = false;
      window.removeEventListener('online', read);
    };
  }, [on]);
  return on ? price : null;
}

/** A store that couldn't take a payment, in words for this phone. */
export function retryWords(pro: Pick<MyPro, 'store'>): string {
  return pro.store?.name === PHONE_STORE
    ? 'It may still try again. Check how you pay there, and Pro comes back by itself.'
    : 'It may still try again. Put it right there, or cancel it there before you get Pro here, so you never pay twice.';
}
