'use client';
import {
  createContext,
  Fragment,
  useContext,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { withAmount } from '@/components/dashboard/collect-status';
import { formatNaira } from '@/lib/demo-amount';
import { HIDE_BALANCE_KEY } from '@/lib/poster-home';

/**
 * What a hidden amount shows in place of its digits (G2 #5, owner 18 Dec 2026: "the blur is very
 * light, almost useless"): a fixed stand-in, blurred, so the real figure is never in the page,
 * however light the blur, and its width says nothing about the amount.
 */
export const HIDDEN_DIGITS = '00,000';

/**
 * Hide balance's choice (Home's eye), kept in this browser under HIDE_BALANCE_KEY ('1' when hidden).
 * Fix round 1 (owner 19 Dec 2026: "yes, hide every amount when hidden"): every poster screen that
 * shows the person's own money reads it, so one tap hides them all.
 */
const hideListeners = new Set<() => void>();
/** The stored choice, read once and shared by every amount on the page (null: not read yet). */
let hiddenNow: boolean | null = null;
/** Another tab changed it: read it again and tell every amount. One window listener for all. */
function onStorage() {
  hiddenNow = null;
  hideListeners.forEach((listener) => listener());
}
/** Subscribes an amount to the choice (useSyncExternalStore); exported for tests. */
export function subscribeHidden(listener: () => void) {
  if (hideListeners.size === 0) window.addEventListener('storage', onStorage);
  hideListeners.add(listener);
  return () => {
    hideListeners.delete(listener);
    if (hideListeners.size === 0) {
      window.removeEventListener('storage', onStorage);
      // Nothing hears other tabs now, so the next amount reads the stored choice again.
      hiddenNow = null;
    }
  };
}
/** The stored choice; exported for tests. */
export function readHidden(): boolean {
  if (hiddenNow !== null) return hiddenNow;
  try {
    hiddenNow = localStorage.getItem(HIDE_BALANCE_KEY) === '1';
  } catch {
    hiddenNow = false;
  }
  return hiddenNow;
}
export function writeAmountsHidden(hidden: boolean) {
  hiddenNow = hidden;
  try {
    if (hidden) localStorage.setItem(HIDE_BALANCE_KEY, '1');
    else localStorage.removeItem(HIDE_BALANCE_KEY);
  } catch {
    // Storage refused (private mode): the choice lasts until the page is left.
  }
  hideListeners.forEach((listener) => listener());
}

/**
 * Whether a share card starts with the total on it (re-review I-B): what the person switched on
 * this visit (`picked`), else off while amounts are hidden, else the card's own default.
 */
export function totalOnCard(
  picked: boolean | null,
  hidden: boolean,
  otherwise: boolean,
): boolean {
  return picked ?? (hidden ? false : otherwise);
}

/** Overrides the stored choice below it (tests and previews); null reads the store. */
export const AmountsHiddenContext = createContext<boolean | null>(null);

/** Whether amounts are hidden. Before hydration (and on the server) they show: no data yet. */
export function useAmountsHidden(): boolean {
  const forced = useContext(AmountsHiddenContext);
  const stored = useSyncExternalStore(subscribeHidden, readHidden, () => false);
  return forced ?? stored;
}

/** Every amount in a sentence: ₦1,900, −₦250.50, NGN 2,000.00, and dollars: $11.16, USD 20. */
export const AMOUNT = /[−-]?(?:₦|NGN\s?|(?:US)?\$|USD\s?)\d[\d,]*(?:\.\d+)?/g;
/** The sign a hidden amount keeps: the currency is no secret, the figure is. */
export const signOf = (amount: string): '₦' | '$' =>
  /\$|USD/.test(amount) ? '$' : '₦';

/** A label (aria-label, title) with every amount said as hidden. */
export function maskAmounts(text: string): string {
  return text.replace(AMOUNT, 'amount hidden');
}

/**
 * A hidden amount at the size of the text around it: "Amount hidden" for screen readers, and the
 * blurred stand-in (₦ and HIDDEN_DIGITS) for the eye. The wrapper blurs it (`dp-hide`), unless an
 * element with `dp-hidden` around it already does (the giant number and the lines under it).
 */
export function HiddenAmount({
  className,
  sign = '₦',
}: { className?: string; sign?: '₦' | '$' } = {}) {
  return (
    <span className={className ? `dp-hide ${className}` : 'dp-hide'}>
      <span className="dp-sr sr-only">Amount hidden</span>
      <span className="dp-amt money" aria-hidden="true">
        {sign}
        {HIDDEN_DIGITS}
      </span>
    </span>
  );
}

/**
 * An amount of naira (minor units) as text, or the hidden stand-in while amounts are hidden. Use it
 * wherever a poster screen shows the person's own money.
 */
export function Amount({
  minor,
  className,
}: {
  minor: string | number | bigint;
  className?: string;
}) {
  const hidden = useAmountsHidden();
  if (hidden) return <HiddenAmount className={className} />;
  // The `.money` face (Inter, tabular figures), as the Money component gives every amount.
  return (
    <span className={className ? `money ${className}` : 'money'}>
      {formatNaira(minor)}
    </span>
  );
}

/** Text that may name amounts (a sentence from a words helper): each one hidden while hidden. */
export function AmountText({ text }: { text: string }) {
  const hidden = useAmountsHidden();
  return <>{hidden ? hideAmountsIn(text) : text}</>;
}

/**
 * A giant figure's digits while hidden (Giving's big totals, whose ₦ is drawn apart): the stand-in's
 * digits, blurred at their own size, and "Amount hidden" for screen readers.
 */
export function HiddenDigits() {
  return (
    <span className="dp-hidden">
      <span className="dp-sr sr-only">Amount hidden</span>
      <span className="dp-amt" aria-hidden="true">
        {HIDDEN_DIGITS}
      </span>
    </span>
  );
}

/** Content that may be a sentence with amounts: a string is hidden as AmountText; else as it is. */
export function Hideable({ children }: { children: ReactNode }) {
  return typeof children === 'string' ? (
    <AmountText text={children} />
  ) : (
    children
  );
}

/** `text` with every amount replaced by the hidden stand-in. */
export function hideAmountsIn(text: string): ReactNode {
  const parts = text.split(AMOUNT);
  if (parts.length === 1) return text;
  const amounts = text.match(AMOUNT) ?? [];
  return parts.map((part, i) => (
    <Fragment key={i}>
      {i > 0 && <HiddenAmount sign={signOf(amounts[i - 1] ?? '')} />}
      {part}
    </Fragment>
  ));
}

/**
 * `sentence` with `minor` put in (collect-status's withAmount), or the hidden stand-in in its place
 * while hidden.
 */
export function withHideableAmount(
  sentence: (amount: string) => string,
  minor: string,
  hidden: boolean,
): ReactNode {
  if (!hidden) return withAmount(sentence, minor);
  const mark = '\u0000';
  const [before = '', after = ''] = sentence(mark).split(mark);
  return (
    <>
      {before}
      <HiddenAmount />
      {after}
    </>
  );
}

/**
 * A line under the balance that names an amount (the ready line, the kept line): with Hide balance
 * on, its amount is the blurred stand-in and screen readers hear it is hidden, as the total's does
 * (fix round 1, M4; G2 #5). With no amount (`minor` null) it is `text` as it is.
 */
export function HideableAmountLine({
  testId,
  hidden,
  minor,
  text,
  sentence,
}: {
  testId: string;
  hidden: boolean;
  minor: string | null;
  text: string | null;
  sentence: (amount: string) => string;
}) {
  if (minor === null)
    return (
      <p className="dp-pend" data-testid={testId}>
        {text}
      </p>
    );
  return (
    <p
      className={hidden ? 'dp-pend dp-hidden' : 'dp-pend'}
      data-testid={testId}
    >
      {withHideableAmount(sentence, minor, hidden)}
    </p>
  );
}
