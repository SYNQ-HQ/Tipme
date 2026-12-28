import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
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

/** The store has a payment of theirs, or may: never a second one meanwhile. */
export const isOwed = (said: Buying['said']) =>
  said === 'checking' || said === 'waiting';

type Outcome = 'done' | 'waiting' | 'ended' | 'elsewhere' | 'unknown' | 'later';
const OUTCOMES: Record<string, Outcome> = {
  STORE_PURCHASE_PENDING: 'waiting',
  STORE_PURCHASE_ENDED: 'ended',
  STORE_PURCHASE_OTHER_ACCOUNT: 'elsewhere',
};
const NOTHING = `We didn’t find a subscription to restore from ${STORE}.`;
const ELSEWHERE = `${THE_STORE} says this subscription already pays for another TipMe page. Sign in to that page to use it, or cancel it in ${STORE} first.`;

const UNKNOWN = `We couldn’t find this payment at ${STORE}. If you were charged, write to support@usetipme.xyz and we’ll look into it with you.`;

/** One question to our server for each purchase, however often the store tells it. */
const asking = new Map<string, Promise<Outcome>>();
/** Another page's, or one the store doesn't know: there is no use asking again by ourselves. */
const hopeless = new Set<string>();
/** Our server has it already, so someone on Pro isn't asked about at every return to the app. */
const recorded = new Set<string>();
/** How often the store has said it doesn't know a purchase: a new one can take it a moment. */
const unknown = new Map<string, number>();
const UNKNOWN_TRIES = 5;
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
  let outcome = result.ok ? 'done' : (OUTCOMES[result.code] ?? 'later');
  if (!result.ok && result.code === 'STORE_PURCHASE_NOT_FOUND') {
    const tries = (unknown.get(what.id) ?? 0) + 1;
    unknown.set(what.id, tries);
    if (tries >= UNKNOWN_TRIES) outcome = 'unknown';
  }
  if (outcome === 'elsewhere' || outcome === 'unknown') hopeless.add(what.id);
  if (outcome === 'done') recorded.add(what.id);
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

/**
 * `asked`: the person is waiting for it. By itself, only news and what is still owed are said. `news`:
 * they weren't on Pro, or were waiting for this, so its being on is worth saying.
 */
async function settle(found: readonly Bought[], asked: boolean, news = true) {
  if (asked) set({ busy: 'checking' });
  const outcomes = await Promise.all(found.map(ask));
  const is = (one: Outcome) => outcomes.includes(one);
  const waited = asked || isOwed(now.said);
  if (is('done')) {
    if (news || waited) set({ busy: null, said: 'done' });
    planChanged();
  } else if (is('later') && waited) set({ busy: null, said: 'checking' });
  else if (is('waiting')) set({ busy: null, said: 'waiting' });
  else if (is('unknown') && waited)
    set({ busy: null, said: { problem: UNKNOWN } });
  else if (asked)
    set({
      busy: null,
      said: { problem: is('elsewhere') ? ELSEWHERE : NOTHING },
    });
  else if (waited) set({ said: null });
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

/**
 * What the store holds and our server may not know of: a payment it couldn't answer, a new phone. On
 * every return to the app, whatever the plan: a month bought while an older one runs out counts too.
 */
export async function sweep(free: boolean): Promise<void> {
  if (now.busy) return;
  // A store that couldn't answer has said nothing, so nothing changes.
  const found = await shop()
    .held(false)
    .catch(() => null);
  if (!found || now.busy) return;
  const fresh = found.filter(
    ({ id }) =>
      !hopeless.has(id) && (free || isOwed(now.said) || !recorded.has(id)),
  );
  if (fresh.length > 0) return settle(fresh, false, free);
  // It holds nothing for them. Apple keeps one that waits for approval to itself: only they can say.
  if (now.said === 'checking' || (now.said === 'waiting' && holdsWaiting))
    set({ said: null });
}
const holdsWaiting = PHONE_STORE === 'google';

/** The purchase that was waiting was declined, or never paid. */
export const startAgain = () => set(IDLE);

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
    hopeless.clear();
    recorded.clear();
    unknown.clear();
    set(IDLE);
  };
}

/** A card payment they started and can still finish: until it lapses, the store would be a second one. */
export const startedByCard = ({ pro }: Plan): string | null => {
  const open = pro?.openPurchase;
  return open?.status === 'PENDING' &&
    open.expiresAt !== null &&
    Date.parse(open.expiresAt) > Date.now()
    ? open.expiresAt
    : null;
};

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
    startedByCard(plan) !== null ||
    (pro.openPurchase !== null && pro.openPurchase.status !== 'PENDING');
  return free && !taken ? { account: pro.storeSales.account } : null;
}

/** The store's price: undefined while it is read, null when it can't be had. `read` asks again. */
export function useStorePrice(on: boolean): {
  price: StorePrice | null | undefined;
  read: () => Promise<void>;
} {
  const [price, setPrice] = useState<StorePrice | null>();
  const read = useCallback(async () => {
    const found = await shop()
      .price()
      .catch(() => null);
    setPrice((last) => found ?? last ?? null);
  }, []);
  useEffect(() => {
    if (!on) return;
    const again = () => void read();
    again();
    window.addEventListener('online', again);
    return () => window.removeEventListener('online', again);
  }, [on, read]);
  return { price: on ? price : null, read };
}

/** A store that couldn't take a payment, in words for this phone. */
export function retryWords(pro: Pick<MyPro, 'store'>): string {
  return pro.store?.name === PHONE_STORE
    ? 'It may still try again. Check how you pay there, and Pro comes back by itself.'
    : 'It may still try again. Put it right there, or cancel it there before you get Pro here, so you never pay twice.';
}
