'use client';

import { useLayoutEffect, useRef, type CSSProperties } from 'react';
import { formatNaira } from '@/lib/demo-amount';
import { giantMoneyEm } from '@/lib/giant-money-fit';
import { HIDDEN_DIGITS } from './hidden-amount';

/** MOTION.md §1: giant numbers count up in 900 ms, cubic ease-out. */
const COUNT_MS = 900;

/** `formatNaira` split so the ₦ sign can be styled apart from the digits. */
function nairaParts(minor: bigint): { minus: string; digits: string } {
  const text = formatNaira(minor);
  const at = text.indexOf('₦');
  return { minus: text.slice(0, at), digits: text.slice(at + 1) };
}

/**
 * A giant amount of naira: the ₦ sign and the grouped digits, tabular and on one line.
 * `minor` is minor units as the API's decimal string. With `countUp`, the digits count up to the
 * value when it first shows and whenever it rises; never down, never for a value that hasn't
 * changed, and never with reduced motion (the final value shows at once). The rendered text is
 * always the final value, so a server render, no JavaScript or a cancelled count shows the truth.
 * A long amount shrinks to fit its row (--dp-fit, its width in em), so no digit is ever cut off.
 * `hidden` shows a blurred stand-in (HIDDEN_DIGITS) instead of the digits, so the real amount is
 * never in the page, and tells screen readers it is hidden (G2 #5). While `minor` is null (still
 * loading) only the ₦ sign shows; the digits count up from 0 once the value arrives.
 */
export function GiantMoney({
  minor,
  hidden = false,
  countUp = false,
}: {
  minor: string | null;
  hidden?: boolean;
  countUp?: boolean;
}) {
  const loading = minor === null;
  const target = loading ? null : BigInt(minor);
  const { minus, digits } =
    target === null ? { minus: '', digits: '' } : nairaParts(target);
  const digitsRef = useRef<HTMLSpanElement>(null);
  /** The value last shown in full; null before the first one. */
  const shownRef = useRef<bigint | null>(null);

  // A layout effect, so the count's first frame replaces the final value before it is painted.
  // The count writes the text node's value only, so React's node stays in place. React rewrites
  // the text only when the value changes, so the final value is put back here whenever no count
  // runs (a count cut short by a change of countUp would otherwise leave a midway number).
  useLayoutEffect(() => {
    if (target === null) return;
    const from = shownRef.current ?? BigInt(0);
    shownRef.current = target;
    // Hidden, the digits' span isn't there: nothing counts, and nothing writes the amount.
    const node = digitsRef.current?.firstChild;
    if (!node) return;
    const final = nairaParts(target).digits;
    if (
      !countUp ||
      target <= from ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      node.nodeValue = final;
      return;
    }

    const start = Number(from);
    const span = Number(target - from);
    const t0 = performance.now();
    let frame = 0;
    const step = (now: number) => {
      const k = Math.min(1, (now - t0) / COUNT_MS);
      if (k >= 1) {
        node.nodeValue = final;
        return;
      }
      const eased = 1 - Math.pow(1 - k, 3);
      // Whole naira while counting, so the kobo don't flicker, rounded down so the count never
      // passes the value and never dips under where it started.
      const value = Math.max(
        start,
        Math.floor((start + span * eased) / 100) * 100,
      );
      node.nodeValue = nairaParts(BigInt(value)).digits;
      frame = requestAnimationFrame(step);
    };
    step(t0);
    return () => cancelAnimationFrame(frame);
  }, [target, countUp, hidden]);

  return (
    <div
      className={`dp-giant dp-num${hidden ? ' dp-hidden' : ''}`}
      style={
        {
          '--dp-fit': giantMoneyEm(
            target === null
              ? '₦'
              : hidden
                ? `₦${HIDDEN_DIGITS}`
                : formatNaira(target),
          ),
        } as CSSProperties
      }
      aria-busy={loading || undefined}
    >
      {loading ? <span className="dp-sr">Loading your balance</span> : null}
      {hidden ? <span className="dp-sr">Amount hidden</span> : null}
      {hidden && !loading ? (
        // A different span from the shown one, so a count never writes into it.
        <span key="hidden" className="dp-amt" aria-hidden="true">
          <span className="dp-cur">₦</span>
          {HIDDEN_DIGITS}
        </span>
      ) : (
        <span
          key="shown"
          className="dp-amt"
          aria-hidden={hidden || loading || undefined}
        >
          {minus}
          <span className="dp-cur">₦</span>
          <span ref={digitsRef}>{digits}</span>
        </span>
      )}
    </div>
  );
}
