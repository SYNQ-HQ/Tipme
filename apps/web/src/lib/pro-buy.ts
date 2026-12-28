'use client';
import type {
  MyPro,
  ProAutoRenew,
  ProPurchase,
  PublicProPrice,
} from '@tipme/contracts';
import { proPrice } from './api-client';
import { naira } from './money';
import { paidInStore } from './pro-store';
import { newUuid } from './random-id';
import { apiFetch } from './session-client';

/**
 * Paid Pro in the browser (ADR-0015). The server owns the price, every status and the plan; this
 * only asks, and sends the person to our payment partner's checkout. A return from the checkout
 * proves nothing: Settings reads the purchase back until the partner's confirmation is recorded.
 */

export const ASK_FOR_PRO = 'mailto:support@usetipme.xyz?subject=TipMe%20Pro';

/** Personal Pro, while the saved card was refused for this month (`MyPro.autoRenew.refused`). */
export const RENEWAL_REFUSED =
  'Your saved card was refused, so Pro won’t renew by itself this month. Pay yourself to keep it.';

/** Where Pro is managed and where the checkout returns. */
export const PLAN_HREF = '/dashboard/settings#plan';

export type PriceState =
  | { kind: 'loading' }
  | { kind: 'none' }
  | { kind: 'error' }
  | { kind: 'price'; price: PublicProPrice };

export async function readPrice(): Promise<PriceState> {
  const result = await proPrice();
  if (result.ok) return { kind: 'price', price: result.data };
  if (result.status === 404) return { kind: 'none' };
  return { kind: 'error' };
}

export const readMyPro = () => apiFetch<MyPro>('/v1/me/pro');

export const readPurchase = (purchaseId: string) =>
  apiFetch<ProPurchase>(
    `/v1/me/pro/purchases/${encodeURIComponent(purchaseId)}`,
  );

/**
 * The purchase this tab sent to the checkout, so its page can follow it on the way back. Only an id:
 * no amount, no status. Storage can be blocked; then the page shows the open purchase instead.
 */
export function purchaseMemory(key: string) {
  return {
    remember(purchaseId: string): void {
      try {
        window.sessionStorage.setItem(key, purchaseId);
      } catch {
        // Blocked storage: nothing to follow on return, which is safe.
      }
    },
    returning(): string | null {
      try {
        return window.sessionStorage.getItem(key);
      } catch {
        return null;
      }
    },
    forget(): void {
      try {
        window.sessionStorage.removeItem(key);
      } catch {
        // Nothing stored.
      }
    },
  };
}

export const {
  remember: rememberPurchase,
  returning: returningPurchase,
  forget: forgetPurchase,
} = purchaseMemory('tipme:pro-purchase');

export type StartResult =
  { ok: true } | { ok: false; message: string; priceChanged?: boolean };

const REFUSALS: Record<string, string> = {
  PRO_ALREADY_RENEWED:
    'Your next month is already paid. You can pay for another once it starts.',
  PRO_PAID_IN_STORE:
    'Your Pro is already paid through your phone’s app store. Nothing was taken.',
  // Only when it can't be continued from here: gone meanwhile, or it renews and this person hasn't said yes.
  PRO_PURCHASE_OPEN:
    'A payment is already open. Check it on this page before you pay.',
  PRO_PAYMENT_IN_REVIEW:
    'We’re still checking your last payment, so you can’t start a new one yet. We’ll email you when it’s sorted.',
  BUSINESS_NOT_VERIFIED:
    'Only a business TipMe has verified can buy this, and yours isn’t right now. Nothing was taken.',
  PRO_CHECKOUT_UNAVAILABLE:
    'Our payment partner can’t take this payment right now. Please try again in a few minutes.',
  NETWORK: 'We couldn’t reach TipMe. Check your connection and try again.',
  PRO_AUTO_RENEW_NEEDS_EMAIL:
    'To renew automatically, add an email address to your account first. Or untick it and pay as usual.',
};

const INSTEAD = 'You can pay by card or bank transfer instead.';

/** Refusals of a payment from the balance (PRO_PAY_FROM_BALANCE). Nothing was taken in any. */
const BALANCE_REFUSALS: Record<string, (amountMinor: string) => string> = {
  INSUFFICIENT_BALANCE: (amount) =>
    `Your balance is less than ${naira(amount)}. ${INSTEAD}`,
  BALANCE_BELOW_ZERO: () =>
    `Your balance is below zero, so it can’t pay for Pro. ${INSTEAD}`,
  WITHDRAWALS_PAUSED: () => `Your balance can’t be used right now. ${INSTEAD}`,
  PRO_BALANCE_REFUSED: () =>
    `Our payment partner couldn’t take this from your balance. Nothing was taken. ${INSTEAD}`,
};

const priceChanged = (name: string) => ({
  ok: false as const,
  priceChanged: true,
  message: `The price of ${name} has changed. Check the new price and try again.`,
});

const refusalOf = (code: string, name: string) =>
  code === 'PRO_BILLING_OFF'
    ? `Buying ${name} isn’t open yet.`
    : (REFUSALS[code] ?? 'Something went wrong on our side. Please try again.');

/** Whose month is bought: the person's own Pro, or a business's Business Pro (lib/business/pro-api.ts). */
export interface ProSubject {
  /** As the messages name it. */
  name: string;
  purchasesPath: string;
  /** The purchase already open, to continue it. */
  readOpen: () => Promise<ProPurchase | null>;
  remember: (purchaseId: string) => void;
}

const MY_PRO: ProSubject = {
  name: 'Pro',
  purchasesPath: '/v1/me/pro/purchases',
  readOpen: async () => {
    const mine = await readMyPro();
    return mine.ok ? mine.data.openPurchase : null;
  },
  remember: rememberPurchase,
};

/**
 * Opens a purchase at the price the person saw and goes to the checkout. A purchase already open
 * (another tab, a back button) is continued rather than doubled.
 */
export async function startPurchase(
  expectedAmountMinor: string,
  { autoRenew = false }: { autoRenew?: boolean } = {},
  subject: ProSubject = MY_PRO,
): Promise<StartResult> {
  const result = await apiFetch<ProPurchase>(subject.purchasesPath, {
    method: 'POST',
    // autoRenew only when ticked (PRO_AUTO_RENEW): the server refuses it with the flag off.
    body: autoRenew
      ? { expectedAmountMinor, autoRenew }
      : { expectedAmountMinor },
    headers: { 'idempotency-key': newUuid() },
  });
  if (result.ok) return go(result.data, subject);
  if (result.code === 'PRO_PURCHASE_OPEN') {
    const open = await subject.readOpen();
    if (open) return go(open, subject);
  }
  if (result.code === 'PRO_PRICE_CHANGED') return priceChanged(subject.name);
  // The switch went off, or another owner's card renews the business: paying without it still works.
  if (autoRenew && result.code === 'VALIDATION_FAILED')
    return {
      ok: false,
      message:
        'Auto-renew can’t be turned on with this payment right now. Untick it and pay as usual.',
    };
  return { ok: false, message: refusalOf(result.code, subject.name) };
}

function go(purchase: ProPurchase, subject: ProSubject): StartResult {
  if (!purchase.checkoutUrl)
    return {
      ok: false,
      message: 'This payment can’t be continued. Please start again.',
    };
  subject.remember(purchase.purchaseId);
  window.location.assign(purchase.checkoutUrl);
  return { ok: true };
}

/** An unfinished Pro payment's way back to the checkout: only for one still pending. */
export function unfinishedCheckout(
  purchase: ProPurchase | null | undefined,
): string | null {
  return purchase?.status === 'PENDING' ? (purchase.checkoutUrl ?? null) : null;
}

export type BalanceResult =
  | {
      ok: true;
      /** No id when it was found paid by reading the plan again, after a lost answer. */
      purchase: { status: ProPurchase['status']; purchaseId: string | null };
    }
  | {
      ok: false;
      message: string;
      priceChanged?: boolean;
      /** What became of it isn't known: it may have been paid. */
      unsure?: true;
      /** The withdrawal PIN's own refusal (ADR-0017), for the step that asks for it. */
      pin?: { code: string; triesLeft?: number };
    };

/** When the last month paid for ends; '' with none. A month bought always ends later. */
const paidUntil = (pro: Pick<MyPro, 'current' | 'next'>): string =>
  pro.next?.endsAt ?? pro.current?.endsAt ?? '';

/**
 * The payment from the balance under way. One key until the server says what became of it, kept
 * outside the sheet, so paying again after a lost answer is the same payment and never a second month.
 * `until`: what was paid for before it.
 */
let balanceTry: { key: string; until: string; unsure: boolean } | null = null;

/**
 * Refusals the server gives only after looking for a payment under this key (buyProFromBalance): none
 * was made, or it moved nothing. Any other refusal (signed out, too many tries, switched off) may come
 * before that look, so it says nothing about an earlier try.
 */
const SETTLES_TRY: ReadonlySet<string> = new Set([
  ...Object.keys(BALANCE_REFUSALS),
  'PAYOUT_PROVIDER_UNAVAILABLE',
  'PAYOUT_SETUP_NEEDED',
  'PRO_ALREADY_RENEWED',
  'PRO_CHECKOUT_UNAVAILABLE',
  'PRO_PAYMENT_IN_REVIEW',
  'PRO_PRICE_CHANGED',
  'PRO_PRICE_NOT_SET',
  'PRO_PURCHASE_OPEN',
]);

/**
 * Pays one month from the TipMe balance (PRO_PAY_FROM_BALANCE). No checkout: the answer is usually
 * PAID at once; UNKNOWN or COLLECTING means the partner hasn't answered, and Settings reads it back.
 * `before` is the plan on screen, to tell a month bought since. `pin` is the withdrawal PIN, asked for
 * while the `withdrawal_pin` switch is on; its refusals record nothing, so the key stays usable.
 */
export async function payFromBalance(
  expectedAmountMinor: string,
  before: Pick<MyPro, 'current' | 'next'>,
  pin?: string,
): Promise<BalanceResult> {
  const until = paidUntil(before);
  // The plan has shown an earlier try's month since: this is another payment.
  if (balanceTry && until > balanceTry.until) balanceTry = null;
  const attempt = (balanceTry ??= { key: newUuid(), until, unsure: false });
  const result = await apiFetch<ProPurchase>('/v1/me/pro/purchases', {
    method: 'POST',
    body: {
      expectedAmountMinor,
      method: 'balance',
      ...(pin === undefined ? {} : { pin }),
    },
    headers: { 'idempotency-key': attempt.key },
  });
  if (result.ok) {
    balanceTry = null;
    return { ok: true, purchase: result.data };
  }
  if (SETTLES_TRY.has(result.code)) balanceTry = null;
  if (result.code === 'PRO_PRICE_CHANGED') return priceChanged(MY_PRO.name);
  if (result.code.startsWith('WITHDRAWAL_PIN_'))
    return {
      ok: false,
      message: result.message ?? 'Enter your withdrawal PIN.',
      pin: {
        code: result.code,
        ...(result.triesLeft === undefined
          ? {}
          : { triesLeft: result.triesLeft }),
      },
    };
  if (balanceTry) {
    // A conflict: this key's payment was recorded, at the price before this one.
    const recorded = result.code === 'IDEMPOTENCY_CONFLICT';
    if (result.status === 0 || result.status >= 500 || recorded)
      attempt.unsure = true;
    if (attempt.unsure) return whatBecameOf(attempt, recorded);
  }
  const refusal = BALANCE_REFUSALS[result.code];
  return {
    ok: false,
    message: refusal
      ? refusal(expectedAmountMinor)
      : refusalOf(result.code, MY_PRO.name),
  };
}

/** After a lost answer: the plan says if the month was bought or is being paid; else nobody knows yet. */
async function whatBecameOf(
  attempt: { until: string },
  recorded: boolean,
): Promise<BalanceResult> {
  const mine = await readMyPro();
  if (mine.ok) {
    const open = mine.data.openPurchase;
    const paid = paidUntil(mine.data) > attempt.until;
    // PENDING is a card checkout, never this.
    const paying = open !== null && open.status !== 'PENDING';
    if (paid || paying || recorded) balanceTry = null;
    if (paid)
      return { ok: true, purchase: { status: 'PAID', purchaseId: null } };
    if (paying) return { ok: true, purchase: open };
    if (recorded)
      return {
        ok: false,
        priceChanged: true,
        message:
          'The price has changed since your last try, and that try didn’t buy a month. Check the new price and try again.',
      };
  }
  return {
    ok: false,
    unsure: true,
    message:
      'We couldn’t confirm this payment. It may have gone through, so check your plan and your balance before you pay again.',
  };
}

/** "Turn off auto-renew": always allowed, whatever the flag; forgets the saved card. */
export const turnOffAutoRenew = () =>
  apiFetch<ProAutoRenew>('/v1/me/pro/auto-renew/off', { method: 'POST' });

/**
 * Grace: the paid month has ended and the three days to pay have not. Never for a month the phone's
 * store sold: there is nothing to pay here (lib/pro-store.ts says what the store is doing).
 */
export function inGrace(current: MyPro['current'], now = Date.now()): boolean {
  if (!current || paidInStore(current)) return false;
  return (
    Date.parse(current.endsAt) <= now && now < Date.parse(current.graceEndsAt)
  );
}
