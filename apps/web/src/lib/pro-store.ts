// Pro bought in the phone app (ADR-0019), in words: the store takes the money, and only the store can
// change or stop it. Pure, so unit tested. Relative imports only: node --test reads this file.
import type { MyPro, MyProStore, StoreName } from '@tipme/contracts';
import { dateOf } from './lagos-time.ts';

export const STORE_CALLED: Record<StoreName, string> = {
  apple: 'the App Store',
  google: 'Google Play',
};

/**
 * `phone`: the store of the phone these words are on. Each store asks an app not to name the other, so
 * there the other one is only "the app store on your other phone".
 */
const nameOf = (store: MyProStore, phone?: StoreName) =>
  phone && phone !== store.name
    ? 'the app store on your other phone'
    : STORE_CALLED[store.name];
const first = (words: string) => words[0]!.toUpperCase() + words.slice(1);

/** Whether a store sold the month running now. */
export const paidInStore = (
  current: { paidBy?: string } | null | undefined,
): boolean =>
  current?.paidBy === 'app_store' || current?.paidBy === 'google_play';

/** Who renews it, when, and where to change it. */
export function storeWords(store: MyProStore, phone?: StoreName): string {
  const name = nameOf(store, phone);
  if (store.paymentFailed)
    return `${first(name)} couldn’t take your last payment and is trying again. Check how you pay there to keep Pro.`;
  return store.renews
    ? `It renews on ${dateOf(store.paidUntil)} through ${name}. Change or cancel it there.`
    : `It won’t renew. Your page goes back to Free after ${dateOf(store.paidUntil)}, and nothing is deleted.`;
}

/** Pro stopped because a payment failed, and the store may still take it: said before paying again. */
export const storeRetrying = (
  pro: Pick<MyPro, 'current' | 'store'>,
): string | null =>
  pro.store?.paymentFailed && !paidInStore(pro.current)
    ? `${first(nameOf(pro.store))} couldn’t take your payment for Pro and may try again. Cancel it there before you pay here, so you never pay twice.`
    : null;

/** Closing the account can't cancel a subscription: only its owner can, with the store. */
export const closingKeepsCharging = (
  store: MyProStore | null | undefined,
  phone?: StoreName,
): string | null =>
  store?.renews
    ? `Your Pro is paid through ${nameOf(store, phone)}. Closing your account doesn’t stop it, so cancel it there first.`
    : null;
